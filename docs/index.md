# Introduction

ShipYard is an open-source deployment platform for your own Linux server. Connect GitHub, push your code, and serve your apps over HTTPS.

## Quick start

- [Install ShipYard](installation.md) Set up your Debian or Ubuntu server and connect GitHub.
- [Deploy an app](deployments.md) Publish your first build, check logs, and roll back a release.
- [Domains and HTTPS](domains.md) Connect a custom domain and configure automatic HTTPS.
- [Connect an agent](mcp.md) Deploy from Codex, Claude Code, or Cursor with MCP.

## Framework guides

- [Next.js](deploy/nextjs.md) Server or static export
- [Vite](deploy/vite.md) Static site or SPA
- [Bun](deploy/bun.md) JavaScript or TypeScript
- [Go](deploy/go.md) Compiled service

ShipYard also supports Express, Hono, and Elysia. For a monorepo, select the application folder before building.

## Server management

- [Configuration](configuration.md) Manage platform settings, integrations, and build limits.
- [Security](security.md) Isolate apps, protect private sites, and restrict origin traffic.

## Comparisons

- [ShipYard vs Coolify](compare/coolify.md) Single-server and multi-server deployments
- [ShipYard vs Dokploy](compare/dokploy.md) Application builds and Docker Compose
- [ShipYard vs Vercel](compare/vercel.md) Self-hosting and managed previews
