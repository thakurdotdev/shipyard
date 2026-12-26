import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { projects } from '../db/schema';
import { begin, finish, reviewInput, ToolError, type Grant, type Scope } from './access';

type Project = typeof projects.$inferSelect;
type Context = { grant: Grant; project?: Project };
type Options = { global?: boolean; review?: boolean; readOnly?: boolean; allProjects?: boolean };
function define<S extends z.ZodRawShape>(
  name: string,
  description: string,
  scopes: Scope[],
  fields: S,
  options: Options,
  run: (args: z.output<z.ZodObject<S>>, context: Context) => Promise<unknown>,
) {
  const schema = z.strictObject(fields);
  const definition = {
    name,
    description,
    inputSchema: z.toJSONSchema(schema, { io: 'input', target: 'draft-7' }),
    annotations: { readOnlyHint: !!options.readOnly, destructiveHint: !options.readOnly },
  };
  function allowed(grant: Grant) {
    return (
      (!options.allProjects || grant.projectIds === null) &&
      scopes.every((scope) => grant.scopes.includes(scope))
    );
  }
  async function invoke(grant: Grant, raw: unknown) {
    if (!allowed(grant)) throw new ToolError('Permission denied.');
    const parsed = schema.safeParse(raw);
    if (!parsed.success)
      throw new ToolError(
        'Invalid arguments. Check ' +
          parsed.error.issues.map((e) => e.path.join('.') || 'tool schema').join(', '),
      );
    const args = parsed.data;
    const id = options.global ? null : z.uuid().parse(Reflect.get(args, 'projectId'));
    if (id && grant.projectIds && !grant.projectIds.includes(id))
      throw new ToolError('Project unavailable.');
    const project = id
      ? await db.query.projects.findFirst({
          where: and(eq(projects.id, id), eq(projects.owner_id, grant.owner)),
        })
      : undefined;
    if (id && !project) throw new ToolError('Project unavailable.');
    const event = await begin(
      grant,
      name,
      id,
      options.review && grant.review ? reviewInput(grant, name, args) : undefined,
    );
    try {
      const result = await run(args, { grant, project });
      await finish(event, 'ok');
      return result;
    } catch (error) {
      await finish(event, 'failed');
      throw error;
    }
  }
  return { definition, allowed, invoke };
}

// Default to project-level authorization. Only explicitly global tools may omit projectId.
export function tool<S extends z.ZodRawShape & { projectId: z.ZodUUID }>(
  name: string,
  description: string,
  scopes: Scope[],
  fields: S,
  options: Pick<Options, 'readOnly' | 'review'>,
  run: (args: z.output<z.ZodObject<S>>, context: Required<Context>) => Promise<unknown>,
) {
  return define(name, description, scopes, fields, options, (args, { grant, project }) => {
    if (!project) throw new ToolError('Project unavailable.');
    return run(args, { grant, project });
  });
}

export function globalTool<S extends z.ZodRawShape>(
  name: string,
  description: string,
  scopes: Scope[],
  fields: S,
  options: Pick<Options, 'readOnly' | 'allProjects'>,
  run: (args: z.output<z.ZodObject<S>>, context: Pick<Context, 'grant'>) => Promise<unknown>,
) {
  return define(name, description, scopes, fields, { ...options, global: true }, run);
}
