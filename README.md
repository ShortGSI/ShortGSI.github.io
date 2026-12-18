# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Workers deployment

This repository deploys the Worker named `shortgsi`, matching the existing `shortgsi.shortrifter.workers.dev` address. GitHub `main` is the source branch.

In Workers Builds, leave the build command blank and set the deploy command to:

```sh
npx --yes wrangler@latest d1 migrations apply shortgsi-downloads --remote && npx --yes wrangler@latest deploy
```

The first command applies any unapplied database migrations. The second deploys the Worker and its static assets. Keep the Cloudflare GitHub integration connected to this repository and production branch `main`.

## Download counters

Download counts are stored in Cloudflare D1 using the binding name `DB` and database `shortgsi-downloads`.

The D1 binding is configured in `wrangler.jsonc` with the database ID supplied for this project. The schema is in `migrations/0001_create_download_counts.sql`. The deployment command above applies the migration before every deploy; already-applied migrations are skipped.

The site counts a successful download start per file. Follow-up byte-range resume/chunk requests are not counted again. A directory's total is the sum of its descendant files' counts. The browser can sort the listing by Downloads.

The counter reports download starts, not proof that every byte reached the client.

## Cache policy

The root `_headers` file asks browsers and intermediary caches not to store site responses.
