# ShipYard documentation

ShipYard builds applications from GitHub and serves them on your Linux server. You can deploy from a branch push, the dashboard or an agent connected through the Model Context Protocol (MCP).

## Start here

1. [Install ShipYard](installation.md) on Debian or Ubuntu and connect the GitHub App.
2. [Configure domains and HTTPS](domains.md) for the dashboard and your applications.
3. [Deploy and verify a build](deployments.md). Learn how to restore the previous version if a release fails.

## Choose a framework

| Guide                       | What runs in production                              |
| --------------------------- | ---------------------------------------------------- |
| [Next.js](deploy/nextjs.md) | A server process or a static export served by Nginx  |
| [Vite](deploy/vite.md)      | Static files with SPA or file-based routing          |
| [Bun](deploy/bun.md)        | A supervised JavaScript or TypeScript service        |
| [Go](deploy/go.md)          | A compiled executable listening on the assigned port |

ShipYard also supports Express, Hono and Elysia. For a monorepo, choose the directory containing the app before building.

## Manage access

- [Connect a coding agent](mcp.md) with scoped tokens, per-project permissions and optional approvals.
- [Secure your installation](security.md) by isolating app processes and protecting private sites.

## Compare deployment options

- [ShipYard vs Coolify](compare/coolify.md) for single-server and multi-server workflows.
- [ShipYard vs Dokploy](compare/dokploy.md) for application builds and Docker Compose stacks.
- [ShipYard vs Vercel](compare/vercel.md) for self-hosting and managed preview deployments.
