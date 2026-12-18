# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Workers deployment

This repository is deployed as a Cloudflare Worker with Static Assets. GitHub `main` is the source branch.

## Download counters (D1 setup required)

ShortGSI records successful download starts per file and shows folder totals (the sum of downloads for files anywhere below that folder). The counter does not claim to verify that the client received every byte. Initial byte-range requests are counted; follow-up range chunks are not.

To enable persistent counters:

1. In Cloudflare Dashboard, open **Storage & databases → D1 SQL Database** and create a database named `shortgsi-downloads`.
2. Copy the database UUID.
3. Add the D1 binding shown in the comments in `wrangler.jsonc`, using binding name `DB` and the UUID you copied.
4. Apply the schema from `migrations/0001_create_download_counts.sql` to that D1 database. You can use the D1 Console in the dashboard, or run `npx wrangler d1 execute shortgsi-downloads --remote --file=migrations/0001_create_download_counts.sql` after authenticating Wrangler to the same Cloudflare account.
5. Commit the updated `wrangler.jsonc`. Workers Builds will redeploy the Worker with the D1 binding.

Until the D1 database is bound and the migration is applied, the site continues to work but displays `—` in the Downloads column and does not record counts.

## Cache policy

The root `_headers` file asks browsers and intermediary caches not to store site responses.
