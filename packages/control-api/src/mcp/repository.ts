import { z } from 'zod';
import { FRAMEWORKS } from '../config/framework-config';
import { db } from '../db';
import { githubInstallations } from '../db/schema';
import { auth } from '../lib/auth';
import { detectFramework, inspectGoProject } from '../services/framework-detector';
import { GitHubService } from '../services/github-service';
import { isSafeBranchName } from '../services/project-branch';
import { ToolError } from './access';

export const source = {
  repository: z
    .string()
    .max(150)
    .regex(/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/)
    .describe('GitHub owner/repo'),
  branch: z.string().refine(isSafeBranchName).optional(),
  root: z
    .string()
    .max(200)
    .regex(/^(?:\.\/?|[\w.-]+(?:\/[\w.-]+)*)$/)
    .refine((v) => !v.split('/').includes('..'))
    .default('./'),
  framework: z
    .enum(['auto', 'nextjs', 'vite', 'bun', 'express', 'hono', 'elysia', 'go'])
    .default('auto'),
  autoDeploy: z.boolean().default(true),
};

async function github<T>(token: string, path: string): Promise<T> {
  const result = await fetch('https://api.github.com' + path, {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok)
    throw new ToolError(
      'GitHub could not access the repository, branch or folder. Check the GitHub App installation and sign-in.',
    );
  return (await result.json()) as T;
}

export async function resolveSource(owner: string, input: z.output<z.ZodObject<typeof source>>) {
  // Check user rights independently from the installation. An app can belong to many accounts.
  const { accessToken } = await auth.api.getAccessToken({
    body: { providerId: 'github', userId: owner },
  });
  const path = '/repos/' + input.repository;
  const repo = await github<{
    id: number;
    full_name: string;
    default_branch: string;
    permissions?: { push: boolean };
  }>(accessToken, path);
  if (!repo.permissions?.push) throw new ToolError('Repository write access required.');
  const install = await github<{
    id: number;
    account: { login: string; id: number; type: string };
  }>(GitHubService.generateAppJWT(), path + '/installation');
  const installationId = String(install.id);
  const token = await GitHubService.getInstallationToken(installationId);
  const branch = input.branch ?? repo.default_branch;
  if (!isSafeBranchName(branch)) throw new ToolError('Invalid branch.');
  const root = input.root === '.' ? './' : input.root;
  const contents = path + '/contents/' + (root === './' ? '' : root + '/');
  const ref = '?ref=' + encodeURIComponent(branch);
  const files = await github<{ name: string }[]>(token, contents + ref);
  if (!Array.isArray(files)) throw new ToolError('Choose a directory as the project root.');
  const names = files.map((f) => f.name);
  let framework = input.framework === 'auto' ? null : input.framework;
  if (!framework) {
    const pkg = names.includes('package.json')
      ? await github<{ content: string }>(token, contents + 'package.json' + ref)
      : null;
    framework = detectFramework(
      names,
      pkg ? JSON.parse(Buffer.from(pkg.content, 'base64').toString()) : null,
    ).framework;
  }
  if (!framework) throw new ToolError('Could not detect framework. Specify framework and root.');
  let buildCommand = FRAMEWORKS[framework].defaultBuildCommand;
  if (framework === 'go' && names.includes('cmd') && !names.includes('main.go')) {
    const dirs = await github<{ type: string; name: string }[]>(token, contents + 'cmd' + ref);
    const commands = dirs
      .filter((entry) => entry.type === 'dir' && /^[a-zA-Z0-9_-]+$/.test(entry.name))
      .map((entry) => entry.name);
    buildCommand = inspectGoProject(names, commands, null).buildCommand;
  }
  await db
    .insert(githubInstallations)
    .values({
      github_installation_id: installationId,
      account_login: install.account.login,
      account_id: String(install.account.id),
      account_type: install.account.type,
    })
    .onConflictDoNothing();
  return {
    github_url: 'https://github.com/' + repo.full_name,
    github_repo_id: String(repo.id),
    github_repo_full_name: repo.full_name,
    github_branch: branch,
    github_installation_id: installationId,
    root_directory: root,
    app_type: framework,
    build_command: buildCommand,
    auto_deploy: input.autoDeploy,
  };
}
