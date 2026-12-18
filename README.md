# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Workers deployment

This repository deploys the Worker named `shortgsi`, matching the existing `shortgsi.shortrifter.workers.dev` address. GitHub `main` is the source branch.

In Workers Builds, leave the build command blank and set the deploy command to:

```sh
npm run deploy
```

Workers Builds automatically deploys on pushes to `main`.

## Download counters

Download counts are stored in Cloudflare D1 using the binding name `DB` and database `shortgsi-downloads`.

The D1 binding is configured in `wrangler.jsonc`. The Worker automatically creates the `download_counts` table and index on the first statistics request, so a missing migration cannot leave the counter endpoint broken. The schema definition is also versioned in `migrations/0001_create_download_counts.sql` for future database management.

The site counts one successful download start per file. Follow-up byte-range resume/chunk requests are not counted again. A directory's total is the sum of its descendant files' counts. The browser can sort the listing by Downloads.

The counter reports download starts, not proof that every byte reached the client.

## Cache policy

The root `_headers` file asks browsers and intermediary caches not to store site responses.
