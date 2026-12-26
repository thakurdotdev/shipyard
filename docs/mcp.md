# ShipYard MCP

Connect a coding agent to your own ShipYard server with the Model Context Protocol (MCP).
Your agent can publish a GitHub repository, follow a build, check the live site and roll back
a deployment using the permissions you grant.

## Connect an agent

Use your **own dashboard domain** in place of `deploy.example.com`. The Control API serves
Streamable HTTP at `https://deploy.example.com/api/mcp` through the existing dashboard proxy.
If MCP access is missing from Settings, update ShipYard and run the database migrations.

1. Open **Settings → MCP access** in ShipYard. Give each agent its own name and expiration.
2. Select projects and permissions. For an existing app, start with **Deploy and debug**.
   For new apps select **All current and future projects**, **read**, **projects** and **deploy**.
   Add **logs** for diagnostics and **domains** to choose a hostname.
3. Generate the token. Save it immediately in a secret manager. The dashboard only shows it once.
4. Set `SHIPYARD_MCP_TOKEN` in the environment of the MCP client and copy its configuration
   from the dashboard. Keep secrets out of chat, Git and shared configuration files.
5. Ask the agent to list projects. If the list is empty, check the project selection and
   the account that issued the token.

## Client configuration

Choose the example for your client. Replace the example URL and keep the token reference
as written. Restart the client after setting the environment variable.

### Codex

Add this server to your Codex configuration.

```toml
[mcp_servers.shipyard]
url = "https://deploy.example.com/api/mcp"
bearer_token_env_var = "SHIPYARD_MCP_TOKEN"
```

### Claude Code

Add the `shipyard` entry to your MCP configuration. If you already have other servers,
merge the entry into the existing `mcpServers` object.

```json
{
  "mcpServers": {
    "shipyard": {
      "type": "http",
      "url": "https://deploy.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${SHIPYARD_MCP_TOKEN}" }
    }
  }
}
```

### Cursor

Use this entry in your Cursor MCP configuration.

```json
{
  "mcpServers": {
    "shipyard": {
      "url": "https://deploy.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${env:SHIPYARD_MCP_TOKEN}" }
    }
  }
}
```

### Local stdio bridge

For a stdio client, run Node 20 or newer with the absolute path to
[`packages/mcp/stdio.mjs`](../packages/mcp/stdio.mjs). Pass both `SHIPYARD_MCP_TOKEN` and
`SHIPYARD_MCP_URL` through the client's environment. The bridge has no external dependencies
and only allows HTTP on loopback. It refuses redirects. You can also install it locally with
`npm install -g ./packages/mcp` and run `shipyard-mcp`.

## Publish and verify

Start with a read-only request to confirm that the agent can see the intended project.

> List my ShipYard projects and show the live build for each. Don't make any changes.

For an existing project, try a deployment with a clear stopping point.

> Deploy the configured branch of my store project. Wait until the new build is live,
> check HTTPS health and report the URL. If it fails, summarize the logs and wait for me.

Ask the agent to publish a GitHub repository already accessible to the ShipYard GitHub App.
The issuing account needs GitHub push permission. A publish call can use these arguments.

```json
{
  "repository": "example/store",
  "branch": "main",
  "root": "apps/web",
  "framework": "auto",
  "domain": "shop.example.com",
  "autoDeploy": true
}
```

Only `repository` is required. The defaults are the repository's default branch, the repository
root, automatic framework detection and deployment on push. Production generates a subdomain
when none is supplied. Custom DNS and TLS use the existing ShipYard provisioning pipeline.

- Use `create_project` followed by `set_env` and `deploy` if the first build needs configuration.
  Set `autoDeploy` to false to prevent a push from building before configuration is complete.
- `publish_project` creates a project and queues its first build. Check `list_projects` before
  retrying a timed-out publish. Use `deploy` for an existing project.
- Poll `get_deployment_status` with the returned project and build IDs. Wait for the live build ID
  to match. Check `verify_domain` for provisioning and `check_health` for an immediate HTTPS probe.
- Inspect `get_build_logs` on failure. A coding agent with separate repository access can fix
  and push the change. Check for an automatic build before starting another.
- Use `list_builds` and `rollback` to reactivate a retained successful build. Activation can
  rerun pre-deploy commands. It does not reverse database migrations.

## Permissions

| Scope              | Tools                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| read               | list_projects, get_project, list_builds, get_deployment_status, verify_domain, get_health, check_health |
| logs               | get_build_logs, get_runtime_logs                                                                        |
| projects + deploy  | create_project, publish_project, connect_repository                                                     |
| deploy             | deploy, redeploy, cancel_build, rollback                                                                |
| env                | list_env_keys, set_env, delete_env                                                                      |
| domains + deploy   | add_domain, remove_domain, choosing a domain at creation                                                |
| processes          | stop_app                                                                                                |
| processes + deploy | start_app, restart_app                                                                                  |
| system             | get_server_stats                                                                                        |

Every project is checked against the issuing account. A selected-project token cannot create
projects or read host statistics. Selecting all projects includes future projects owned by that
account. Granting all scopes gives access to these tools only. Dashboard administration,
token issuance, arbitrary process targets and shell access are outside the MCP interface.

`cancel_build` only removes queued jobs. Runtime logs require pm0. Starting or restarting
reactivates the deployment. ShipYard has one primary domain per project. Removing it switches
to a generated subdomain. Domain switches can reactivate an app and run its pre-deploy command.
An existing Nginx site conflict requires dashboard intervention.

## Reviews and security

With review enabled, cancelling a build, reactivating or rolling back, changing an existing
repository or domain, controlling a process and writing or deleting a variable require approval.
Open **Reviews and recent activity**, refresh and check the token ID, project and arguments.
Approve once or deny. An approval is valid for the identical call from that token within
ten minutes of the original request. The agent must repeat the call. Approval alone executes
nothing. Uncheck review when creating a token for unattended operation.

Deploying and publishing run directly with the relevant permissions.
Treat these as privileged actions. Repository code and changed environment variables can affect
execution and expose project secrets. Use [app isolation](security.md) and grant write access
only to trusted clients. Environment tools never return values. Logs are untrusted and may
contain sensitive data despite masking current environment values and ShipYard token patterns.

Token secrets contain 32 random bytes. ShipYard stores SHA-256 digests, checks expiry and
revocation per request and limits each token to 120 new activity records per minute. Tool
requests are limited to 128 KiB. Activity records store the tool, token ID, project when
known, time and outcome. Review requests include their non-secret arguments. Variable writes bind approval to a keyed fingerprint of the value. Logs and
environment values are excluded. Revocation prevents new calls. Already queued or running
work continues. Rotate by creating a replacement, switching the client, then revoking the old token.

## Troubleshooting

| Symptom                                     | What to check                                                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| No projects or missing tools                | Check the issuing account, project selection and scopes. Reconnect after replacing a token.                            |
| HTTP 401                                    | Check that the client inherited `SHIPYARD_MCP_TOKEN` and that the token is still valid.                                |
| HTTP 403                                    | Check the request origin and configure `PUBLIC_URL` with HTTPS. Plain HTTP is only supported for loopback development. |
| HTTP 405 in a browser                       | The endpoint expects an MCP POST request. Opening the URL sends GET.                                                   |
| Review required                             | Approve the request in Settings and have the agent repeat it with the same arguments within ten minutes.               |
| Build succeeded but the old version is live | Check the activation attempt and deployment logs. Verify DNS and certificate provisioning.                             |

If you run your own reverse proxy, forward the Authorization and MCP protocol headers
and allow JSON POST requests at `/api/mcp`.

## Integration tests

Use a disposable migrated PostgreSQL database, an isolated Redis instance with no deploy
workers, and a test SECRET. Run the integration suite separately from other suites that
override environment variables.

```sh
SHIPYARD_MCP_INTEGRATION=1 bun test packages/control-api/src/mcp
```

The tests exercise the SDK client over HTTP and stdio, dashboard sessions, token boundaries,
single-use approvals and BullMQ. GitHub responses are simulated. No live app is published.
