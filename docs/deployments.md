# Deployments and rollback

ShipYard watches the GitHub branch you select. A push queues a build. A successful build starts activation, which prepares the domain and checks that the new version can serve traffic.

## Import a project

1. Give the ShipYard GitHub App access to the repository.
2. Select the repository and branch in the dashboard. For a monorepo, select the application folder and include shared dependencies in your watched paths.
3. Confirm the framework and build command. Add environment variables before the first build. Keep server credentials out of browser bundles.
4. Start the deployment and follow the build log. If you use a pre-deploy command, make sure it can safely run again on reactivation.

## Confirm the release

Compare the live build with the expected commit. Open the public URL and check an application-specific path such as a product page or a health endpoint. A successful build alone does not confirm that DNS, TLS and application startup succeeded.

For [MCP deployments](mcp.md), check `get_deployment_status` until the live build matches the requested build ID. Then run `verify_domain` and `check_health`.

## Diagnose a failure

| Symptom               | First check                                                                  |
| --------------------- | ---------------------------------------------------------------------------- |
| No build after a push | Check branch, auto-deploy, watched paths and GitHub App access.              |
| Build failed          | Find the first failed command. Reproduce it from the selected app directory. |
| App failed to start   | Check runtime logs, the start command and the assigned port.                 |
| Domain pending        | Check [DNS and certificate provisioning](domains.md).                        |

## Roll back

In the project's deployment history, select a retained successful build and activate it. Check the live build ID and public URL again. A rollback can rerun pre-deploy commands and uses current environment settings. It cannot undo database changes. Plan backward-compatible migrations before deploying a schema change.
