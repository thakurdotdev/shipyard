# Configuration

The installer writes the platform configuration to `/opt/shipyard/.env`. Use **Settings** in the dashboard for integrations and deployment preferences. Set application environment variables on the individual project.

## Platform settings

| Variable       | Purpose                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`   | Dashboard URL, such as `https://deploy.example.com`. App hostnames use its parent domain by default. |
| `SECRET`       | Used to sign sessions and encrypt stored values. Keep it stable and back it up securely.             |
| `DATABASE_URL` | Connection string for PostgreSQL.                                                                    |
| `REDIS_URL`    | Redis connection for the build queue.                                                                |

For a different app domain, set `BASE_DOMAIN`. If public IP detection fails, set `SERVER_HOST` to the address used for DNS. See [Domains and HTTPS](domains.md).

## Integrations

Connect the GitHub App during [installation](installation.md). In **Settings**, configure Cloudflare for DNS automation or Resend for uptime emails. To give a coding agent access, [create a scoped MCP token](mcp.md).

## Deployment settings

Values saved in **Settings → Deployments** override the corresponding environment variables.

| Setting                              | Default or behavior                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `USE_DOCKER`                         | Disabled by default. Applications run as pm0 processes unless Docker is enabled. |
| `BUILD_CONCURRENCY`                  | One build at a time. Choose from 1 to 4 based on server capacity.                |
| `PORT_RANGE_START`, `PORT_RANGE_END` | The default range for app processes is 5000–6000.                                |
| `CERTBOT_EMAIL`                      | Used when Certbot first registers an account.                                    |

Review [app isolation](security.md) before running untrusted builds. See the [environment template](../.env.example) for additional service and network overrides.
