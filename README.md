# ShortGSI

Static file index for the ShortGSI dataset, deployed as the Cloudflare Worker `shortgsi`.

## File tree loading

Each browser page refresh makes one browser request to `/api/file-tree` for the complete recursive tree. The Worker follows any upstream pagination internally. The browser builds its folder tree and directory listings locally from that one snapshot. Folder navigation and expanding/collapsing the sidebar do not issue additional Hugging Face tree requests.

The Worker caches the complete tree centrally in D1 for 3 minutes and can serve the last saved tree for up to 30 minutes if Hugging Face returns HTTP 429 or a server error. Browser-facing responses remain `no-store`; the cache exists only inside the Worker/D1 layer.

Hugging Face pagination is followed by the Worker behind the single browser request. The Worker optionally uses a secret named `HF_TOKEN`; add a Hugging Face read token as a Cloudflare Worker secret to improve API quota. Never put the token in frontend JavaScript or commit it.

## Download counters

Download counts are stored in Cloudflare D1 using binding `DB`. The Worker automatically creates the `download_counts` table, its index, and the `hf_directory_cache` table the first time they are needed.

A successful download start increments the file's counter. Follow-up byte-range resume/chunk requests are not counted again. Directory totals are the sum of their descendant files. Counts represent download starts, not proof that every byte reached the client.

## Deployment

Workers Builds uses `npm run deploy` on pushes to `main`.


## SourceForge upload launcher

Open \`/upload/\` on the ShortGSI site to browse the SourceForge File Release System from its project root, select a destination folder, enter a direct HTTP(S) download URL, choose whether to extract the archive, and dispatch the existing GitHub Actions mirror workflow.

The launcher uses a fine-grained GitHub personal access token with **Actions: read and write** permission, limited to \`ShortRifter/ShortGSI\`. The token is entered into the page for the dispatch request only; it is not saved in browser storage or sent to the ShortGSI Worker. The page sends it directly to the GitHub API and clears the field after the request.


The uploader now supports a reviewed bulk action plan: create folders, queue direct-URL file uploads (with optional archive extraction), delete selected files or empty folders, and move selected files/folders. Actions are shown in order before a single GitHub Actions dispatch. Folder deletion is non-recursive; empty a folder first. A failed batch may have completed earlier steps, so review the preview carefully.
