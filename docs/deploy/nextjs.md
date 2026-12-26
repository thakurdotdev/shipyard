# Deploy Next.js on ShipYard

Use a Next.js server for request-time rendering and server routes. Choose a static export when every page can be generated at build time. Both modes work without Docker.

## Run a Next.js server

Select **Next.js** and the folder containing the application's package.json. A typical project has these scripts.

```json
{
  "scripts": {
    "build": "next build",
    "start": "next start"
  }
}
```

Use `npm run build` or the equivalent for your package manager. ShipYard passes the port and loopback hostname to the start script. Nginx proxies incoming requests to that process.

## Serve a static export

For a static site, set the export option in your existing Next.js configuration. For example, in `next.config.mjs` use the following configuration.

```js
export default { output: 'export' };
```

After the build, ShipYard checks for `out/index.html` and `out/_next/`. Nginx serves the exported pages directly. A server start script is unnecessary for this mode.

## Check the result

Open a nested page directly and refresh it. On an export, a missing path should return HTTP 404. For server mode, check a route that needs runtime data. If the wrong mode starts, verify the selected folder and build output in the [deployment logs](../deployments.md).
