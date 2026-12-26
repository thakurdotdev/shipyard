# ShipYard vs Coolify

Choose ShipYard for a GitHub application on one Linux server when you want direct process hosting or static Nginx hosting. Consider Coolify if you need to deploy to several servers or manage Docker-based services alongside applications.

## Compare deployment models

| Decision              | ShipYard                                               | Coolify                                             |
| --------------------- | ------------------------------------------------------ | --------------------------------------------------- |
| Where to run apps     | The server where you installed ShipYard                | Local or connected remote servers                   |
| Application packaging | Framework builds, static files or optional Docker mode | Docker-based deployments with several build options |
| Source workflow       | GitHub App and branch pushes                           | Git integrations, Docker images and Compose         |

## Which fits your project?

For a [Vite site](../deploy/vite.md) and a [Go API](../deploy/go.md) on one VPS, ShipYard can serve the site and supervise the executable directly. For a fleet with multiple deployment targets, review Coolify's remote server and service management options.

Check the [Coolify documentation](https://coolify.io/docs/) for supported targets and builds. See [ShipYard installation](../installation.md) for the server requirements.
