# ShortGSI

Static file index for the ShortGSI dataset.

## Cloudflare Workers deployment

This repository deploys the Worker named `shortgsi` from GitHub branch `main`. Workers Builds uses `npm run deploy`.

## Hugging Face directory metadata

Directory listings are cached centrally in the existing D1 database for 3 minutes. If Hugging Face returns HTTP 429 or a server error, ShortGSI can serve the last saved listing for up to 30 minutes while showing a stale-data notice. Browser-facing site and API responses remain `no-store`; this is an internal Worker cache only.

The Worker also deduplicates concurrent requests for the same listing within an isolate. To further increase Hugging Face API quota, optionally add a Worker secret named `HF_TOKEN` with a Hugging Face read token. The Worker automatically uses it for dataset API requests. Never put the token in frontend JavaScript or commit it to the repository.

Hugging Face applies distinct rate-limit buckets to Hub API and file resolver requests. Refer to its [rate-limit documentation](https://huggingface.co/docs/hub/en/rate-limits).

## Download counters

Download counts are stored in Cloudflare D1 using binding `DB`. The Worker automatically creates the `download_counts` table, its index, and the `hf_directory_cache` table the first time they are needed.

A successful download start increments the file's counter. Follow-up byte-range resume/chunk requests are not counted again. Directory totals are the sum of their descendant files. Counts represent download starts, not proof that every byte reached the client.

The schema is also versioned in `migrations/0001_create_download_counts.sql`.

## Cache policy

The root `_headers` file asks browsers and intermediary caches not to store site responses.
