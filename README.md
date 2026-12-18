# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Workers deployment

This repository is prepared for Cloudflare Workers Static Assets with Workers Builds.

1. Open Cloudflare Dashboard → **Workers & Pages** → **Create application**.
2. Choose **GitHub**, connect the GitHub account or organization, and select `ShortGSI/ShortGSI.github.io`.
3. Configure the Worker with the production branch `main`.
4. Leave the build command blank for this plain HTML site. Keep the deploy command as `npx wrangler deploy`.
5. Select **Save and Deploy**. The Worker will be available on its assigned `workers.dev` hostname.
6. Future pushes to `main` will trigger deployments through Workers Builds.

The root `wrangler.jsonc` serves the repository root as static assets and uses the custom `404.html` fallback. The root `_headers` file instructs Workers Static Assets not to store browser/intermediary copies of site responses.

The GitHub Pages workflow is intentionally retained as a fallback during migration. Disable GitHub Pages only after the Worker deployment is live and verified.
