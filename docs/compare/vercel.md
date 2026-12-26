# ShipYard vs Vercel

Choose ShipYard if you want to run your application on a server you administer. Consider Vercel if you prefer managed hosting with preview and production environments.

## Compare responsibilities

| Decision          | ShipYard                                                                 | Vercel                                                      |
| ----------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Server operations | You manage the Linux host, capacity and backups                          | Vercel manages the hosting infrastructure                   |
| Git workflow      | Deploy a selected branch to a project domain                             | Production branch and preview deployments                   |
| Testing a release | Use a separate ShipYard project with its own branch, domain and settings | Use a preview deployment with preview environment variables |

## Moving a Next.js site

Check whether the app needs request-time rendering or can be exported. Inventory environment variables, storage, scheduled jobs and provider-specific integrations. Deploy a [Next.js test project](../deploy/nextjs.md) on a temporary domain and verify the important routes before moving production DNS.

See [Vercel deployment environments](https://vercel.com/docs/deployments/environments) and [ShipYard domain setup](../domains.md) to plan the switch.
