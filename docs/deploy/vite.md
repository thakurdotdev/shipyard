# Deploy Vite on ShipYard

ShipYard serves Vite output directly through Nginx. Your production site does not need a running development server.

## Build the app

Choose **Vite** and select the directory containing the app's package.json. Set the build command to `npm run build` if the build script runs Vite. Reproduce the output locally from that directory.

```sh
npm run build
test -f dist/index.html
```

The deployment requires `dist/index.html`. If you changed the output directory, restore it to `dist` or copy the finished site there as part of your build.

## Choose URL behavior

For a single-page app, leave the defaults in place. Unknown browser routes load the app shell so a client router can render them. Missing assets return 404.

For a documentation or marketing site with separate HTML files, include both `public/shipyard-pages.txt` and `public/404.html` in the Vite project. Put the word `pages` in the marker file. Make sure the build copies both files to the root of `dist`. This opts the site into file-based routing on a ShipYard engine that supports the marker.

## Verify the deployment

Refresh a nested route and check its HTTP status. For a file-based site, a path such as `/docs/` should serve `dist/docs/index.html`, while a nonexistent route returns HTTP 404. If the homepage appears instead, check the marker and [update ShipYard](../installation.md).
