# ShipYard vs Dokploy

Choose ShipYard when the unit you deploy is a GitHub app with a build command. Consider Dokploy when you want to deploy a group of containers defined in Docker Compose.

## Compare the workflow

| Decision        | ShipYard                                                 | Dokploy                                                          |
| --------------- | -------------------------------------------------------- | ---------------------------------------------------------------- |
| Deployment unit | A project with a branch and app directory                | An application or a Compose service                              |
| Runtime         | Supervised process, static Nginx site or optional Docker | Container-based application and Compose deployment               |
| Example project | A Bun API deployed on each main-branch push              | A web app, worker and cache deployed from one Compose definition |

## Moving an existing stack

List every service, persistent volume, secret and private network your app needs. A ShipYard build command for the web process alone will not recreate the other services in a Compose file. If you keep the stack together, review the [Dokploy documentation](https://docs.dokploy.com/docs/core). If the services are already managed separately, start with a [single ShipYard deployment](../deployments.md).
