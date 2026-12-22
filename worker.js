const DATASET_API_BASE = "https://huggingface.co/api/datasets/ItsErstic/ShortGSI/tree/main";
const DATASET_RAW_BASE = "https://huggingface.co/datasets/ItsErstic/ShortGSI/resolve/main/";
const README_API = "https://api.github.com/repos/ShortRifter/ShortGSI/contents/README.md?ref=main";
const CACHE_CONTROL = "no-store, no-cache, max-age=0, must-revalidate, proxy-revalidate";

function errorResponse(message, status = 502) {
  return new Response(JSON.stringify({error: message}), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff"
    }
  });
}

const HF_DIRECTORY_CACHE_TTL_SECONDS = 180;
const HF_DIRECTORY_STALE_TTL_SECONDS = 1800;
const hfDirectoryInflight = new Map();

function rewriteDatasetPagination(linkHeader, requestOrigin) {
  return linkHeader
    ? linkHeader.replaceAll(
        "https://huggingface.co/api/datasets/ItsErstic/ShortGSI/tree/main",
        requestOrigin + "/api/hf"
      )
    : null;
}

function cachedDatasetResponse(record, requestOrigin, stale = false) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
    "X-ShortGSI-Cache": stale ? "STALE" : "HIT"
  });
  const link = rewriteDatasetPagination(record.link_header, requestOrigin);
  if (link) headers.set("Link", link);
  if (stale) headers.set("X-ShortGSI-Stale", "1");
  return new Response(record.response_body, {status:200, headers});
}

async function fetchDatasetDirectory(request, target, requestOrigin, env) {
  if (request.method !== "GET") {
    return proxy(request, target, requestOrigin, true);
  }

  const cacheKey = target.toString();
  const now = Math.floor(Date.now() / 1000);
  let cachedRecord = null;

  if (env.DB) {
    try {
      await ensureCounterSchema(env.DB);
      cachedRecord = await env.DB.prepare(
        "SELECT response_body, link_header, cached_at, expires_at, stale_until FROM hf_directory_cache WHERE cache_key = ?1"
      ).bind(cacheKey).first();
    } catch (_) {
      cachedRecord = null;
    }
  }

  if (cachedRecord && Number(cachedRecord.expires_at) > now) {
    return cachedDatasetResponse(cachedRecord, requestOrigin, false);
  }

  const existingRequest = hfDirectoryInflight.get(cacheKey);
  if (existingRequest) {
    const sharedResponse = await existingRequest;
    return sharedResponse.clone();
  }

  const fetchPromise = (async () => {
    let upstream;
    try {
      const headers = new Headers({
        "Accept": request.headers.get("Accept") || "application/json",
        "User-Agent": "ShortGSI-Worker/1.0"
      });
      if (env.HF_TOKEN) headers.set("Authorization", "Bearer " + env.HF_TOKEN);
      upstream = await fetch(target.toString(), {
        method: "GET",
        headers,
        redirect: "follow"
      });
    } catch (error) {
      if (cachedRecord && Number(cachedRecord.stale_until) > now) {
        return cachedDatasetResponse(cachedRecord, requestOrigin, true);
      }
      return errorResponse("Unable to reach Hugging Face: " + String(error));
    }

    if (upstream.ok) {
      const body = await upstream.text();
      const linkHeader = upstream.headers.get("Link");
      if (env.DB) {
        try {
          const expiresAt = now + HF_DIRECTORY_CACHE_TTL_SECONDS;
          const staleUntil = now + HF_DIRECTORY_STALE_TTL_SECONDS;
          await env.DB.prepare(
            "INSERT INTO hf_directory_cache (cache_key, response_body, link_header, cached_at, expires_at, stale_until) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(cache_key) DO UPDATE SET response_body = excluded.response_body, link_header = excluded.link_header, cached_at = excluded.cached_at, expires_at = excluded.expires_at, stale_until = excluded.stale_until"
          ).bind(cacheKey, body, linkHeader, now, expiresAt, staleUntil).run();
        } catch (_) {
          // A cache write failure must not prevent a valid live listing from loading.
        }
      }
      const headers = new Headers({
        "Content-Type": upstream.headers.get("Content-Type") || "application/json; charset=utf-8",
        "Cache-Control": CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
        "X-ShortGSI-Cache": "MISS"
      });
      const rewrittenLink = rewriteDatasetPagination(linkHeader, requestOrigin);
      if (rewrittenLink) headers.set("Link", rewrittenLink);
      return new Response(body, {status:upstream.status, headers});
    }

    if ((upstream.status === 429 || upstream.status >= 500) &&
        cachedRecord && Number(cachedRecord.stale_until) > now) {
      return cachedDatasetResponse(cachedRecord, requestOrigin, true);
    }

    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.set("Cache-Control", CACHE_CONTROL);
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    });
  })();

  hfDirectoryInflight.set(cacheKey, fetchPromise);
  try {
    const result = await fetchPromise;
    return result.clone();
  } finally {
    hfDirectoryInflight.delete(cacheKey);
  }
}

async function proxy(request, target, requestOrigin, rewriteLinks = false) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return errorResponse("Method not allowed.", 405);
  }

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers: {
        "Accept": request.headers.get("Accept") || "application/json",
        "User-Agent": "ShortGSI-Worker/1.0"
      },
      redirect: "follow"
    });
  } catch (error) {
    return errorResponse("Unable to reach the upstream file service: " + String(error));
  }

  const headers = new Headers(upstream.headers);
  headers.set("Cache-Control", CACHE_CONTROL);
  headers.set("X-Content-Type-Options", "nosniff");

  if (rewriteLinks) {
    const link = headers.get("Link");
    if (link) {
      headers.set(
        "Link",
        link.replaceAll(
          "https://huggingface.co/api/datasets/ItsErstic/ShortGSI/tree/main",
          requestOrigin + "/api/hf"
        )
      );
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers
  });
}


function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function validDatasetPath(path) {
  if (typeof path !== "string" || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  if (!path) return true;
  return path.split("/").every(part => part && part !== "." && part !== "..");
}

let counterSchemaPromise = null;

async function ensureCounterSchema(db) {
  if (!counterSchemaPromise) {
    counterSchemaPromise = (async () => {
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS download_counts (file_path TEXT PRIMARY KEY NOT NULL, download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
      ).run();
      await db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_download_counts_updated_at ON download_counts(updated_at)"
      ).run();
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS hf_directory_cache (cache_key TEXT PRIMARY KEY NOT NULL, response_body TEXT NOT NULL, link_header TEXT, cached_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, stale_until INTEGER NOT NULL)"
      ).run();
      await db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_hf_directory_cache_expiry ON hf_directory_cache(expires_at)"
      ).run();
    })();
  }

  try {
    await counterSchemaPromise;
  } catch (error) {
    counterSchemaPromise = null;
    throw error;
  }
}

async function getDownloadStats(request, env) {
  if (request.method !== "GET") return errorResponse("Method not allowed.", 405);
  if (!env.DB) return jsonResponse({enabled:false, files:[]});
  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "";
  if (!validDatasetPath(path)) return errorResponse("Invalid directory path.", 400);

  try {
    await ensureCounterSchema(env.DB);
    const result = await env.DB.prepare(
      "SELECT file_path, download_count FROM download_counts WHERE (?1 = '' OR file_path = ?1 OR substr(file_path, 1, length(?1) + 1) = ?1 || '/')"
    ).bind(path).all();
    return jsonResponse({enabled:true, files:result.results || []});
  } catch (error) {
    return errorResponse("Could not read download statistics: " + String(error), 500);
  }
}

async function streamDownload(request, env, encodedPath, source = "dataset") {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return errorResponse("Method not allowed.", 405);
  }

  let path;
  try {
    path = encodedPath.split("/").map(part => decodeURIComponent(part)).join("/");
  } catch (_) {
    return errorResponse("Invalid download path.", 400);
  }
  if (!validDatasetPath(path) || !path) return errorResponse("Invalid download path.", 400);

  const base = source === "github" ? "https://raw.githubusercontent.com/ShortRifter/ShortGSI/main/" : DATASET_RAW_BASE;
  const target = new URL(base + encodedPath);
  const requestUrl = new URL(request.url);
  target.search = requestUrl.search;

  const headers = new Headers({
    "Accept": request.headers.get("Accept") || "*/*",
    "User-Agent": "ShortGSI-Worker/1.0"
  });
  for (const header of ["Range","If-Range"]) {
    const value = request.headers.get(header);
    if (value) headers.set(header,value);
  }

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers,
      redirect: "follow"
    });
  } catch (error) {
    return errorResponse("Unable to reach the download host: " + String(error));
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.set("Cache-Control", CACHE_CONTROL);
  responseHeaders.set("X-Content-Type-Options", "nosniff");

  // Count one successful download start. Subsequent byte-range resume/chunk
  // requests are not counted again unless they begin at byte zero.
  const range = request.headers.get("Range");
  const isInitialRange = !range || /^bytes=0-/.test(range);
  if (request.method === "GET" && (upstream.status === 200 || upstream.status === 206) && isInitialRange && env.DB) {
    try {
      await ensureCounterSchema(env.DB);
      await env.DB.prepare(
        "INSERT INTO download_counts (file_path, download_count, updated_at) VALUES (?1, 1, CURRENT_TIMESTAMP) ON CONFLICT(file_path) DO UPDATE SET download_count = download_count + 1, updated_at = CURRENT_TIMESTAMP"
      ).bind(path).run();
      responseHeaders.set("X-Download-Counter", "recorded");
    } catch (_) {
      responseHeaders.set("X-Download-Counter", "unavailable");
    }
  } else if (!env.DB) {
    responseHeaders.set("X-Download-Counter", "not-configured");
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders
  });
}

const HF_FULL_TREE_TTL_SECONDS = 180;
const HF_FULL_TREE_STALE_SECONDS = 1800;
let fullTreeInflight = null;

async function fetchFullDatasetTree(request, env) {
  if (request.method !== "GET") return errorResponse("Method not allowed.", 405);

  const target = new URL(DATASET_API_BASE);
  target.search = "?recursive=true&expand=false&limit=1000";
  const cacheKey = "FULL_TREE:" + target.toString();
  const now = Math.floor(Date.now() / 1000);
  let cached = null;

  if (env.DB) {
    try {
      await ensureCounterSchema(env.DB);
      cached = await env.DB.prepare(
        "SELECT response_body, cached_at, expires_at, stale_until FROM hf_directory_cache WHERE cache_key = ?1"
      ).bind(cacheKey).first();
    } catch (_) {}
  }

  if (cached && Number(cached.expires_at) > now) {
    return new Response(cached.response_body, {
      status:200,
      headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":CACHE_CONTROL,
        "X-Content-Type-Options":"nosniff",
        "X-ShortGSI-Cache":"HIT"
      }
    });
  }

  if (fullTreeInflight) return (await fullTreeInflight).clone();

  fullTreeInflight = (async () => {
    const allEntries = [];
    let nextUrl = target.toString();
    let pageCount = 0;

    try {
      while (nextUrl) {
        const headers = new Headers({
          "Accept":"application/json",
          "User-Agent":"ShortGSI-Worker/1.0"
        });
        if (env.HF_TOKEN) headers.set("Authorization","Bearer " + env.HF_TOKEN);

        const upstream = await fetch(nextUrl, {headers, redirect:"follow"});
        if (!upstream.ok) {
          if ((upstream.status === 429 || upstream.status >= 500) &&
              cached && Number(cached.stale_until) > now) {
            return new Response(cached.response_body, {
              status:200,
              headers:{
                "Content-Type":"application/json; charset=utf-8",
                "Cache-Control":CACHE_CONTROL,
                "X-Content-Type-Options":"nosniff",
                "X-ShortGSI-Cache":"STALE",
                "X-ShortGSI-Stale":"1"
              }
            });
          }
          const responseHeaders = new Headers(upstream.headers);
          responseHeaders.set("Cache-Control",CACHE_CONTROL);
          responseHeaders.set("X-Content-Type-Options","nosniff");
          return new Response(upstream.body, {
            status:upstream.status,
            statusText:upstream.statusText,
            headers:responseHeaders
          });
        }

        const page = await upstream.json();
        if (!Array.isArray(page)) return errorResponse("Hugging Face returned an unexpected file tree.");
        allEntries.push(...page);

        const link = upstream.headers.get("Link") || "";
        const match = link.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
        nextUrl = match ? match[1] : null;
        if (nextUrl) {
          const parsed = new URL(nextUrl);
          if (parsed.origin !== "https://huggingface.co" ||
              !parsed.pathname.startsWith("/api/datasets/ItsErstic/ShortGSI/tree/main")) {
            return errorResponse("Hugging Face returned an unexpected pagination link.");
          }
        }

        pageCount += 1;
        if (pageCount > 100) return errorResponse("The dataset tree exceeds the supported pagination limit.", 502);
      }

      const body = JSON.stringify(allEntries);
      if (env.DB) {
        try {
          await env.DB.prepare(
            "INSERT INTO hf_directory_cache (cache_key, response_body, link_header, cached_at, expires_at, stale_until) VALUES (?1, ?2, NULL, ?3, ?4, ?5) ON CONFLICT(cache_key) DO UPDATE SET response_body = excluded.response_body, link_header = NULL, cached_at = excluded.cached_at, expires_at = excluded.expires_at, stale_until = excluded.stale_until"
          ).bind(cacheKey, body, now, now + HF_FULL_TREE_TTL_SECONDS, now + HF_FULL_TREE_STALE_SECONDS).run();
        } catch (_) {}
      }

      return new Response(body, {
        status:200,
        headers:{
          "Content-Type":"application/json; charset=utf-8",
          "Cache-Control":CACHE_CONTROL,
          "X-Content-Type-Options":"nosniff",
          "X-ShortGSI-Cache":"MISS"
        }
      });
    } catch (error) {
      if (cached && Number(cached.stale_until) > now) {
        return new Response(cached.response_body, {
          status:200,
          headers:{
            "Content-Type":"application/json; charset=utf-8",
            "Cache-Control":CACHE_CONTROL,
            "X-Content-Type-Options":"nosniff",
            "X-ShortGSI-Cache":"STALE",
            "X-ShortGSI-Stale":"1"
          }
        });
      }
      return errorResponse("Unable to load the full Hugging Face file tree: " + String(error));
    }
  })();

  try {
    return (await fullTreeInflight).clone();
  } finally {
    fullTreeInflight = null;
  }
}


const SOURCEFORGE_FILES_BASE = "https://sourceforge.net/projects/shortgsi/files/";
const SOURCEFORGE_CACHE_TTL_MS = 10000;
const sourceForgeDirectoryCache = new Map();

function validSourceForgePath(path) {
  if (typeof path !== "string" || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  if (!path) return true;
  const allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_ +.,=+#~@!()-[]";
  return path.split("/").every(part =>
    part && part !== "." && part !== ".." && part.length <= 255 &&
    Array.from(part).every(character => allowed.includes(character)) &&
    !part.startsWith(".") && !part.startsWith(" ") && !part.endsWith(" ")
  );
}

function encodeSourceForgePath(path) {
  return path.split("/").filter(Boolean).map(part => encodeURIComponent(part)).join("/");
}

function decodeSourceForgeHtml(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function sourceForgeImmediateChild(candidatePath, currentPath) {
  const parts = String(candidatePath || "").split("/").filter(Boolean);
  const current = currentPath ? currentPath.split("/").filter(Boolean) : [];
  if (!parts.length) return null;

  const startsWithCurrent = current.every((part, index) => parts[index] === part);
  const remainder = startsWithCurrent ? parts.slice(current.length) : (parts.length === 1 ? parts : []);
  if (remainder.length !== 1) return null;
  return remainder[0];
}

function parseSourceForgeJson(payload, currentPath) {
  const candidates = [
    Array.isArray(payload) ? payload : null,
    payload && payload.files,
    payload && payload.items,
    payload && payload.entries,
    payload && payload.data && payload.data.files,
    payload && payload.data && payload.data.items,
    payload && payload.directory && payload.directory.files
  ];
  const records = candidates.find(Array.isArray);
  if (!records) return null;

  const byPath = new Map();
  for (const item of records) {
    if (!item || typeof item !== "object") continue;
    const raw = item.path || item.full_path || item.relative_path || item.name || item.title;
    const child = sourceForgeImmediateChild(raw, currentPath);
    if (!child) continue;

    const type = String(item.type || item.kind || item.mode || "").toLowerCase();
    const isDirectory = item.is_dir === true || item.isdir === true ||
      item.isDirectory === true || item.directory === true ||
      /dir|folder/.test(type) || String(raw || "").endsWith("/");
    const fullPath = currentPath ? currentPath + "/" + child : child;
    byPath.set(fullPath, {
      name: child,
      path: fullPath,
      type: isDirectory ? "directory" : "file",
      size: Number(item.size) || 0
    });
  }
  return Array.from(byPath.values()).sort((a, b) =>
    (a.type === b.type ? 0 : a.type === "directory" ? -1 : 1) ||
    a.name.localeCompare(b.name, undefined, {numeric:true, sensitivity:"base"})
  );
}

function parseSourceForgeHtml(html, currentPath) {
  const prefix = "/projects/shortgsi/files/";
  const byPath = new Map();
  const anchorPattern = /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorPattern.exec(html)) !== null) {
    const rawHref = (match[1] || match[2] || "").replace(/&amp;/g, "&");
    const anchorText = decodeSourceForgeHtml(match[3] || "");

    // Only the actual file-list table is authoritative. Page chrome, the
    // "Download Latest Version" widget, and JS template placeholders are not
    // entries in the selected directory.
    if (!rawHref || /[{}]/.test(rawHref) || /[{}]/.test(anchorText)) continue;
    if (/download latest version/i.test(anchorText)) continue;

    const rowStart = html.lastIndexOf("<tr", match.index);
    const previousRowEnd = html.lastIndexOf("</tr>", match.index);
    const rowEnd = html.indexOf("</tr>", match.index);
    if (rowStart < 0 || rowStart < previousRowEnd || rowEnd < match.index) continue;

    const row = html.slice(rowStart, rowEnd + 5);
    if (!/<td\b/i.test(row)) continue;
    const rowText = decodeSourceForgeHtml(row);
    if (/download latest version/i.test(rowText) || /\{\{[^}]+\}\}/.test(rowText)) continue;

    let target;
    try {
      target = new URL(rawHref, SOURCEFORGE_FILES_BASE);
    } catch (_) {
      continue;
    }
    if (target.hostname !== "sourceforge.net" || !target.pathname.startsWith(prefix)) continue;

    let encodedPath = target.pathname.slice(prefix.length);
    const isDownloadLink = /\/download\/?$/.test(encodedPath);
    if (isDownloadLink) encodedPath = encodedPath.replace(/\/download\/?$/, "");

    // Do not mistake generic project-level paths, actions, or links for
    // immediate children of the directory currently being browsed.
    if (!encodedPath || /[{}]/.test(encodedPath)) continue;

    let candidatePath;
    try {
      candidatePath = encodedPath.split("/").filter(Boolean).map(decodeURIComponent).join("/");
    } catch (_) {
      continue;
    }

    const child = sourceForgeImmediateChild(candidatePath, currentPath);
    if (!child || /[{}]/.test(child) || /download latest version/i.test(child)) continue;

    // In SourceForge's legacy table, folders link to a trailing-slash path;
    // files link to their /download endpoint or a non-slash file path.
    const isDirectory = !isDownloadLink && target.pathname.endsWith("/");
    const fullPath = currentPath ? currentPath + "/" + child : child;
    const name = anchorText || child;
    if (!name || /^(parent folder|download|info)$/i.test(name)) continue;

    const existing = byPath.get(fullPath);
    const entry = {
      name: child,
      path: fullPath,
      type: isDirectory ? "directory" : "file",
      size: 0
    };

    // Prefer the directory link if multiple table links point to one entry.
    if (!existing || (isDirectory && existing.type !== "directory")) {
      byPath.set(fullPath, entry);
    }
  }

  return Array.from(byPath.values()).sort((a, b) =>
    (a.type === b.type ? 0 : a.type === "directory" ? -1 : 1) ||
    a.name.localeCompare(b.name, undefined, {numeric:true, sensitivity:"base"})
  );
}
async function readSourceForgeFile(request) {
  if (request.method !== "GET") return errorResponse("Method not allowed.", 405);

  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "";
  if (!path || !validSourceForgePath(path)) {
    return errorResponse("Invalid SourceForge file path.", 400);
  }

  const encodedPath = encodeSourceForgePath(path);
  const downloadUrl = SOURCEFORGE_FILES_BASE + encodedPath + "/download";
  let upstream;
  try {
    upstream = await fetch(downloadUrl, {
      method:"GET",
      headers:{
        "Accept":"text/plain,text/html,application/json,application/octet-stream,*/*",
        "User-Agent":"Mozilla/5.0 (compatible; ShortGSI-FileEditor/1.0)",
        "Referer":"https://sourceforge.net/projects/shortgsi/"
      },
      redirect:"follow"
    });
  } catch (error) {
    return errorResponse("Unable to download the SourceForge file: " + String(error));
  }

  if (!upstream.ok) {
    return errorResponse(
      upstream.status === 404
        ? "SourceForge could not find this file."
        : "SourceForge returned HTTP " + upstream.status + " while reading the file.",
      upstream.status === 404 ? 404 : 502
    );
  }

  const maxBytes = 24 * 1024;
  const lengthHeader = Number(upstream.headers.get("Content-Length") || 0);
  if (lengthHeader > maxBytes) {
    return errorResponse("This file is larger than the 24 KiB text-editor limit.", 413);
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength > maxBytes) {
    return errorResponse("This file is larger than the 24 KiB text-editor limit.", 413);
  }

  let content;
  try {
    content = new TextDecoder("utf-8", {fatal:true}).decode(bytes);
  } catch (_) {
    return errorResponse("This file is not valid UTF-8 text and cannot be opened in the text editor.", 415);
  }
  if (content.includes("\0")) {
    return errorResponse("This file appears to be binary and cannot be opened in the text editor.", 415);
  }

  return jsonResponse({
    path,
    content,
    bytes:bytes.byteLength,
    sourceUrl:upstream.url || downloadUrl
  });
}

async function listSourceForgeFolders(request) {
  if (request.method !== "GET") return errorResponse("Method not allowed.", 405);

  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "";
  if (!validSourceForgePath(path)) return errorResponse("Invalid SourceForge folder path.", 400);

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const cached = sourceForgeDirectoryCache.get(path);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return jsonResponse({path, entries:cached.entries, cached:true});
  }

  const encodedPath = encodeSourceForgePath(path);
  // SourceForge's public File Release System browser is an HTML page.
  // Do not append the guessed "?format=json" parameter: it returns HTTP 404
  // on the live ShortGSI project even though the normal folder page exists.
  const upstreamUrl = SOURCEFORGE_FILES_BASE + (encodedPath ? encodedPath + "/" : "");

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method:"GET",
      headers:{
        "Accept":"text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.7",
        "User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Referer":"https://sourceforge.net/projects/shortgsi/"
      },
      redirect:"follow"
    });
  } catch (error) {
    return errorResponse("Unable to reach SourceForge: " + String(error));
  }

  if (!upstream.ok) {
    const status = upstream.status;
    const detail = status === 404
      ? (path ? "The SourceForge folder was not found: " + path : "SourceForge could not return the ShortGSI project file listing.")
      : "SourceForge returned HTTP " + status + " while listing " + (path || "the project root") + ".";
    return errorResponse(detail, status === 404 ? 404 : 502);
  }

  const body = await upstream.text();
  let entries = null;

  // Accept JSON if SourceForge changes the response format in the future,
  // but use the normal HTML file-browser page as the primary source.
  const contentType = upstream.headers.get("Content-Type") || "";
  if (contentType.includes("json") || /^[\s]*[\[{]/.test(body)) {
    try {
      entries = parseSourceForgeJson(JSON.parse(body), path);
    } catch (_) {
      entries = null;
    }
  }
  if (entries === null) entries = parseSourceForgeHtml(body, path);

  if (!entries.length) {
    const looksLikeSourceForgePage = /sourceforge\.net|ShortGSI Files|files_name_h|<html/i.test(body);
    if (!looksLikeSourceForgePage) {
      return errorResponse("SourceForge returned an unexpected response instead of its file browser.");
    }
  }

  sourceForgeDirectoryCache.set(path, {
    entries,
    expiresAt:Date.now() + SOURCEFORGE_CACHE_TTL_MS
  });

  return jsonResponse({path, entries, cached:false});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/sourceforge/folders") {
      return listSourceForgeFolders(request);
    }

    if (url.pathname === "/api/sourceforge/file") {
      return readSourceForgeFile(request);
    }

    if (url.pathname === "/api/file-tree") {
      return fetchFullDatasetTree(request, env);
    }

    if (url.pathname === "/api/download-stats") {
      return getDownloadStats(request, env);
    }

    if (url.pathname.startsWith("/download/")) {
      return streamDownload(request, env, url.pathname.slice("/download/".length));
    }

    if (url.pathname === "/download-github-readme") {
      return streamDownload(request, env, "README.md", "github");
    }

    if (url.pathname === "/api/hf" || url.pathname.startsWith("/api/hf/")) {
      const suffix = url.pathname.slice("/api/hf".length);
      const target = new URL(DATASET_API_BASE + suffix);
      target.search = url.search;
      return fetchDatasetDirectory(request, target, url.origin, env);
    }

    if (url.pathname.startsWith("/api/hf-raw/")) {
      const suffix = url.pathname.slice("/api/hf-raw/".length);
      if (!suffix || suffix.split("/").some(part => part === "." || part === "..")) {
        return errorResponse("Invalid dataset file path.", 400);
      }
      const target = new URL(DATASET_RAW_BASE + suffix);
      target.search = url.search;
      return proxy(request, target, url.origin);
    }

    if (url.pathname === "/api/github-readme") {
      return proxy(request, new URL(README_API), url.origin);
    }

    return env.ASSETS.fetch(request);
  }
};
