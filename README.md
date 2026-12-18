# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Pages deployment

This repository is prepared for Cloudflare Pages with Git integration.

Create a Pages project in the Cloudflare dashboard and connect the GitHub repository `ShortGSI/ShortGSI.github.io`:

- Production branch: `main`
- Framework preset: `None`
- Build command: leave blank (or use `exit 0`)
- Build output directory: `.` (repository root; contains `index.html`)

Cloudflare Pages will deploy automatically on pushes to `main`. The root `_headers` file sets `Cache-Control: no-store` for site assets, so browsers and intermediary caches should not retain stale HTML, JavaScript, or CSS between deployments.

The current GitHub Pages workflow is left in place during migration. Disable GitHub Pages after the Cloudflare Pages deployment has been confirmed.
