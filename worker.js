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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/hf" || url.pathname.startsWith("/api/hf/")) {
      const suffix = url.pathname.slice("/api/hf".length);
      const target = new URL(DATASET_API_BASE + suffix);
      target.search = url.search;
      return proxy(request, target, url.origin, true);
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
