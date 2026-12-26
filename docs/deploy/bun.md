# Deploy a Bun app

ShipYard starts a Bun project with `bun run --bun start`. The service must listen on the port assigned at deployment.

## Configure the service

For a small HTTP service, create `server.ts` in the selected project folder.

```ts
Bun.serve({
  hostname: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
  fetch() {
    return new Response('Ready');
  },
});
```

Add a start script and a build check to package.json. This example runs the TypeScript source directly at startup.

```json
{
  "scripts": {
    "build": "bun build server.ts --target=bun --outdir=dist",
    "start": "bun server.ts"
  }
}
```

## Deploy and check

Select **Bun**, set the build command to `bun run build` and deploy. Visit the project URL and look for **Ready**. If the process starts but the health check fails, confirm the service uses the assigned port and loopback host. Inspect the [deployment logs](../deployments.md) for startup errors.
