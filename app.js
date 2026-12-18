"use strict";

(() => {
  const OWNER = "ItsErstic";
  const REPO = "ShortGSI";
  const REVISION = "main";
  const API_ROOT = "/api/hf";
  const HF_ROOT = "https://huggingface.co/datasets/" + OWNER + "/" + REPO;

  const state = {
    path: "",
    entries: [],
    allEntries: [],
    directoryMap: new Map(),
    treePromise: null,
    requestId: 0,
    sort: "name",
    direction: 1,
    expanded: new Set([""]),
    noteCache: new Map(),
    downloadStats: null,
    metadataStale: false,
    repositoryReadme: undefined,
    treeRoot: {name:"ShortGSI", path:"", children:[], loaded:false}
  };

  const el = {
    tree: document.getElementById("tree"),
    breadcrumbs: document.getElementById("breadcrumbs"),
    currentLocation: document.getElementById("current-location"),
    search: document.getElementById("search"),
    count: document.getElementById("entry-count"),
    status: document.getElementById("status-text"),
    list: document.getElementById("file-list"),
    tableHead: document.getElementById("table-head")
  };

  function encodePath(path) {
    return path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  }

  function folderHref(path) {
    return path ? "/" + encodePath(path) + "/" : "/";
  }

  function pathFromLocation() {
    const legacy = new URLSearchParams(location.search).get("path");
    if (legacy !== null) return legacy;
    return location.pathname.split("/").filter(Boolean).map(part => {
      try { return decodeURIComponent(part); }
      catch (_) { return part; }
    }).join("/");
  }

  function fileUrl(path, entry) {
    if (entry && entry.download_url && entry.download_url.includes("raw.githubusercontent.com/ShortRifter/ShortGSI/")) {
      return "/download-github-readme?download=true";
    }
    return "/download/" + encodePath(path) + "?download=true";
  }

  async function getRepositoryReadme() {
    if (state.repositoryReadme !== undefined) return state.repositoryReadme;
    const url = "/api/github-readme";
    try {
      const response = await fetch(url, {
        headers: {Accept:"application/vnd.github+json"},
        cache: "no-store"
      });
      if (!response.ok) {
        state.repositoryReadme = null;
        return null;
      }
      const data = await response.json();
      state.repositoryReadme = data && data.type === "file" ? {
        name: "README.md",
        path: "README.md",
        type: "file",
        size: Number(data.size) || 0,
        download_url: data.download_url || "https://raw.githubusercontent.com/ShortRifter/ShortGSI/main/README.md"
      } : null;
    } catch (error) {
      state.repositoryReadme = null;
    }
    return state.repositoryReadme;
  }

  function rawUrl(path) {
    return "/api/hf-raw/" + encodePath(path);
  }

  function entryName(entry) {
    const value = entry.path || entry.name || "";
    return value.split("/").filter(Boolean).pop() || value;
  }

  function entryPath(entry) {
    const name = entryName(entry);
    return entry.path || (state.path ? state.path + "/" + name : name);
  }

  function isFolder(entry) {
    return ["directory", "folder", "dir", "tree"].includes(String(entry.type || "").toLowerCase());
  }

  function formatSize(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return bytes + " B";
    const units = ["KB", "MB", "GB", "TB"];
    let size = bytes / 1024, index = 0;
    while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
    return size.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2) + " " + units[index];
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const pad = number => String(number).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth()+1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function dateValue(entry) {
    return entry.lastCommit?.date || entry.last_commit?.date || entry.mtime || entry.uploadedAt || "";
  }

  function nextPageFromLink(header) {
    if (!header) return null;
    const match = header.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
    return match ? match[1] : null;
  }

  async function getPage(url) {
    const response = await fetch(url, {headers:{Accept:"application/json"}, cache:"no-store"});
    if (!response.ok) {
      if (response.status === 404) throw new Error("This directory does not exist.");
      if (response.status === 429) throw new Error("Hugging Face is rate-limiting requests. Try again shortly.");
      throw new Error("Hugging Face returned HTTP " + response.status + ".");
    }
    if (response.headers.get("X-ShortGSI-Stale") === "1") state.metadataStale = true;
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("Unexpected response from the file index.");
    return {entries:data, next:nextPageFromLink(response.headers.get("Link"))};
  }

  async function getAllEntries(url) {
    const entries = [];
    let next = url;
    let pageCount = 0;
    while (next) {
      const result = await getPage(next);
      entries.push(...result.entries);
      next = result.next;
      pageCount += 1;
      if (pageCount > 100) throw new Error("This directory has too many pages to display.");
    }
    return entries;
  }

  function makeSvg(kind) {
    const span = document.createElement("span");
    span.className = "entry-icon " + kind;
    if (kind === "folder") {
      span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5.2c0-1 .8-1.7 1.8-1.7h5l2 2h9.4c1 0 1.8.8 1.8 1.8v10.9c0 1-.8 1.8-1.8 1.8H3.8c-1 0-1.8-.8-1.8-1.8V5.2z"/></svg>';
    } else if (kind === "parent") {
      span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m0 0 6-6m-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    } else {
      span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.8h9l5 5v13.4H5zM14 2.8v5h5M8 12h8M8 15.5h8M8 19h5" /></svg>';
    }
    return span;
  }

  function makeTreeIcon() {
    const span = document.createElement("span");
    span.className = "tree-icon";
    span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5.2c0-1 .8-1.7 1.8-1.7h5l2 2h9.4c1 0 1.8.8 1.8 1.8v10.9c0 1-.8 1.8-1.8 1.8H3.8c-1 0-1.8-.8-1.8-1.8V5.2z"/></svg>';
    return span;
  }

  function treeNodeForPath(path, name, source) {
    return Object.assign({}, source || {}, {
      name:name,
      path:path,
      type:"directory",
      children:[],
      loaded:true
    });
  }

  function buildLocalTree(entries) {
    const root = treeNodeForPath("", "ShortGSI");
    const directories = new Map([["", root]]);

    function ensureDirectory(path, source) {
      path = normalizeDatasetPath(path);
      if (!path) return root;
      const existing = directories.get(path);
      if (existing) {
        if (source) {
          const children = existing.children;
          Object.assign(existing, source, {
            name:entryName(source),
            path:path,
            type:"directory",
            children:children,
            loaded:true
          });
        }
        return existing;
      }

      const slash = path.lastIndexOf("/");
      const parentPath = slash >= 0 ? path.slice(0, slash) : "";
      const name = slash >= 0 ? path.slice(slash + 1) : path;
      const parent = ensureDirectory(parentPath);
      const node = treeNodeForPath(path, name, source);
      directories.set(path, node);
      parent.children.push(node);
      return node;
    }

    (Array.isArray(entries) ? entries : []).forEach(entry => {
      const path = normalizeDatasetPath(entry.path || entry.name || "");
      if (!path) return;
      if (isFolder(entry)) {
        ensureDirectory(path, entry);
        return;
      }

      const slash = path.lastIndexOf("/");
      const parentPath = slash >= 0 ? path.slice(0, slash) : "";
      const parent = ensureDirectory(parentPath);
      parent.children.push(Object.assign({}, entry, {path:path}));
    });

    state.allEntries = Array.isArray(entries) ? entries : [];
    state.directoryMap = new Map();
    directories.forEach((node, path) => {
      state.directoryMap.set(path, node.children);
    });
    state.treeRoot = root;
  }

  async function loadDatasetTree() {
    if (!state.treePromise) {
      state.treePromise = (async () => {
        const response = await fetch("/api/file-tree", {
          headers:{Accept:"application/json"},
          cache:"no-store"
        });
        if (!response.ok) {
          let message = "Hugging Face returned HTTP " + response.status + ".";
          try {
            const error = await response.json();
            if (error && error.error) message = error.error;
          } catch (_) {}
          if (response.status === 429) message = "Hugging Face is rate-limiting requests and no saved tree is available yet. Try again shortly.";
          throw new Error(message);
        }

        state.metadataStale = response.headers.get("X-ShortGSI-Stale") === "1";
        const entries = await response.json();
        if (!Array.isArray(entries)) throw new Error("Unexpected response from the file index.");
        buildLocalTree(entries);
        return entries;
      })().catch(error => {
        state.treePromise = null;
        throw error;
      });
    }
    return state.treePromise;
  }

  function ensureTreePath(path) {
    let node = state.treeRoot;
    const parts = path.split("/").filter(Boolean);
    for (const part of parts) {
      state.expanded.add(node.path);
      const child = node.children.find(item => item.name === part);
      if (!child) break;
      node = child;
    }
    state.expanded.add(node.path);
    renderTree();
  }

  function makeTreeNode(node, depth) {
    const wrapper = document.createElement("div");
    wrapper.className = "tree-node";
    const row = document.createElement("div");
    row.className = "tree-row" + (node.path === state.path ? " active" : "");
    row.style.paddingLeft = (depth * 2) + "px";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "tree-toggle";
    toggle.textContent = state.expanded.has(node.path) ? "⌄" : "›";
    toggle.setAttribute("aria-label", state.expanded.has(node.path) ? "Collapse folder" : "Expand folder");
    toggle.addEventListener("click", () => {
      if (state.expanded.has(node.path)) state.expanded.delete(node.path);
      else state.expanded.add(node.path);
      renderTree();
    });

    const label = document.createElement("a");
    label.className = "tree-label";
    label.href = folderHref(node.path);
    label.textContent = node.name;
    label.addEventListener("click", event => {
      event.preventDefault();
      navigate(node.path);
    });

    row.append(toggle, makeTreeIcon(), label);
    wrapper.append(row);
    if (state.expanded.has(node.path) && node.children.length) {
      const children = document.createElement("div");
      children.className = "tree-children";
      node.children.forEach(child => children.append(makeTreeNode(child, depth + 1)));
      wrapper.append(children);
    }
    return wrapper;
  }

  function renderTree() {
    el.tree.replaceChildren(makeTreeNode(state.treeRoot, 0));
  }

  function makeCrumb(label, path, current) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "crumb" + (current ? " current" : "");
    button.textContent = label;
    if (!current) button.addEventListener("click", () => navigate(path));
    return button;
  }

  function renderBreadcrumbs() {
    el.breadcrumbs.replaceChildren();
    const parts = state.path.split("/").filter(Boolean);
    el.breadcrumbs.append(makeCrumb("ShortGSI", "", parts.length === 0));
    let current = "";
    parts.forEach((part, index) => {
      const separator = document.createElement("span");
      separator.className = "crumb-separator";
      separator.textContent = "›";
      current = current ? current + "/" + part : part;
      el.breadcrumbs.append(separator, makeCrumb(part, current, index === parts.length - 1));
    });
    el.currentLocation.textContent = "/" + (state.path ? state.path + "/" : "");
  }

  function renderMessage(title, detail, retry) {
    el.list.replaceChildren();
    const box = document.createElement("div");
    box.className = retry ? "error-state" : "loading-state";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const description = document.createElement("div");
    description.textContent = detail;
    box.append(heading, description);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "retry-button";
      button.textContent = "Try again";
      button.addEventListener("click", retry);
      box.append(button);
    }
    el.list.append(box);
  }

  function normalizeDatasetPath(value) {
    return String(value || "")
      .replace(/\\/g, "/")
      .replace(/^\.\//, "")
      .replace(/^\/+|\/+$/g, "");
  }

  function fullPathForEntry(entry) {
    const name = entryName(entry);
    const raw = normalizeDatasetPath(entry.path || entry.name || name);
    if (!state.path || raw === state.path || raw.startsWith(state.path + "/")) return raw;
    return normalizeDatasetPath(state.path + "/" + raw);
  }

  function pairedNotes() {
    // Sidecars use the file basename: "system.img" pairs with "system.md".
    // Also accept "system.img.md" so older uploads continue to work.
    // Pair only within the same directory to avoid cross-folder collisions.
    const notesByPath = new Map();
    const byFile = new Map();
    const hiddenNotes = new Set();

    state.entries.forEach(entry => {
      if (isFolder(entry)) return;
      const noteName = entryName(entry);
      if (!noteName.toLowerCase().endsWith(".md")) return;
      const notePath = fullPathForEntry(entry);
      notesByPath.set(normalizeDatasetPath(notePath).toLocaleLowerCase(), notePath);
    });

    state.entries.forEach(entry => {
      if (isFolder(entry)) return;
      const name = entryName(entry);
      if (name.toLowerCase().endsWith(".md")) return;

      const filePath = fullPathForEntry(entry);
      const slash = filePath.lastIndexOf("/");
      const directory = slash >= 0 ? filePath.slice(0, slash + 1) : "";
      const dot = name.lastIndexOf(".");
      const stem = dot > 0 ? name.slice(0, dot) : name;
      // Notes are named from the file basename only: "system.img" -> "system.md".
      // Do not require or prefer the full filename sidecar "system.img.md".
      const candidates = [directory + stem + ".md"];
      let notePath = null;
      for (const candidate of candidates) {
        notePath = notesByPath.get(normalizeDatasetPath(candidate).toLocaleLowerCase());
        if (notePath) break;
      }

      if (notePath) {
        byFile.set(normalizeDatasetPath(filePath).toLocaleLowerCase(), notePath);
        hiddenNotes.add(normalizeDatasetPath(notePath).toLocaleLowerCase());
      }
    });

    return {byFile:byFile, hiddenNotes:hiddenNotes};
  }

  async function fetchNote(path) {
    if (!state.noteCache.has(path)) {
      const request = fetch(rawUrl(path), {cache:"no-store"})
        .then(response => {
          if (!response.ok) throw new Error("Could not read note.");
          return response.text();
        });
      state.noteCache.set(path, request);
    }
    return state.noteCache.get(path);
  }

  function appendInline(parent, text) {
    const pattern = /(\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*(.+?)\*\*|__(.+?)__|\x60([^\x60]+)\x60|\*(.+?)\*|_(.+?)_)/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
      let node;
      if (match[2] !== undefined) {
        node = document.createElement("a");
        node.textContent = match[2];
        node.href = match[3];
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      } else if (match[4] !== undefined || match[5] !== undefined) {
        node = document.createElement("strong");
        node.textContent = match[4] || match[5];
      } else if (match[6] !== undefined) {
        node = document.createElement("code");
        node.textContent = match[6];
      } else {
        node = document.createElement("em");
        node.textContent = match[7] || match[8];
      }
      parent.append(node);
      last = pattern.lastIndex;
    }
    if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
  }

  function renderMarkdown(container, source) {
    container.replaceChildren();
    const lines = String(source || "").replace(/\r/g, "").split("\n");
    let paragraph = [];
    let list = null;
    let listKind = "";

    function flushParagraph() {
      if (!paragraph.length) return;
      const p = document.createElement("p");
      appendInline(p, paragraph.join(" "));
      container.append(p);
      paragraph = [];
    }
    function flushList() {
      if (list) container.append(list);
      list = null;
      listKind = "";
    }

    lines.forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) {
        flushParagraph();
        flushList();
        return;
      }

      const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        flushParagraph();
        flushList();
        const h = document.createElement("h" + Math.min(4, heading[1].length));
        appendInline(h, heading[2]);
        container.append(h);
        return;
      }

      const unordered = trimmed.match(/^[-*+]\s+(.+)$/);
      const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
      if (unordered || ordered) {
        flushParagraph();
        const kind = unordered ? "ul" : "ol";
        if (!list || listKind !== kind) {
          flushList();
          list = document.createElement(kind);
          listKind = kind;
        }
        const li = document.createElement("li");
        appendInline(li, (unordered || ordered)[1]);
        list.append(li);
        return;
      }

      if (trimmed.startsWith(">")) {
        flushParagraph();
        flushList();
        const quote = document.createElement("blockquote");
        appendInline(quote, trimmed.replace(/^>\s?/, ""));
        container.append(quote);
        return;
      }

      flushList();
      paragraph.push(trimmed);
    });

    flushParagraph();
    flushList();
  }

  function addFileInfo(notePath, filePath, fileEntry) {
    const info = document.createElement("div");
    info.className = "file-info";
    info.hidden = true;
    let loaded = false;
    let loading = false;

    async function load() {
      if (loaded || loading) return;
      loading = true;
      const content = document.createElement("div");
      content.className = "file-note-content";
      content.textContent = notePath ? "Loading notes…" : "No notes by the dev.";
      info.append(content);

      if (notePath) {
        try {
          const markdown = await fetchNote(notePath);
          if (!info.isConnected) return;
          if (markdown.trim()) renderMarkdown(content, markdown);
          else content.textContent = "No notes by the dev.";
        } catch (error) {
          if (!info.isConnected) return;
          content.textContent = "No notes by the dev.";
        }
      }

      if (!info.isConnected) return;
      const download = document.createElement("a");
      download.className = "file-download";
      download.href = fileUrl(filePath, fileEntry);
      download.textContent = "Download";
      info.append(download);
      loaded = true;
      loading = false;
    }

    return {
      element: info,
      toggle() {
        info.hidden = !info.hidden;
        const link = info.parentElement && info.parentElement.querySelector(".entry-name");
        if (link) link.setAttribute("aria-expanded", String(!info.hidden));
        if (!info.hidden) load();
      }
    };
  }

  function sortEntries(entries) {
    return entries.slice().sort((a,b) => {
      const dirA = isFolder(a), dirB = isFolder(b);
      if (dirA !== dirB) return dirA ? -1 : 1;
      let result = 0;
      if (state.sort === "size") result = (Number(a.size)||0) - (Number(b.size)||0);
      else if (state.sort === "date") result = new Date(dateValue(a) || 0) - new Date(dateValue(b) || 0);
      else if (state.sort === "downloads") result = downloadCountForEntry(a) - downloadCountForEntry(b);
      else result = entryName(a).localeCompare(entryName(b), undefined, {numeric:true, sensitivity:"base"});
      return result * state.direction;
    });
  }

  async function fetchDownloadStats(path) {
    const params = new URLSearchParams({path:path || ""});
    const response = await fetch("/api/download-stats?" + params.toString(), {cache:"no-store"});
    if (!response.ok) throw new Error("Download statistics are unavailable.");
    const data = await response.json();
    if (!data.enabled || !Array.isArray(data.files)) return null;
    return new Map(data.files.map(item => [
      normalizeDatasetPath(item.file_path).toLocaleLowerCase(),
      Number(item.download_count) || 0
    ]));
  }

  function downloadCountForEntry(entry) {
    if (!state.downloadStats) return null;
    const path = normalizeDatasetPath(fullPathForEntry(entry)).toLocaleLowerCase();
    if (isFolder(entry)) {
      let total = 0;
      for (const [filePath, count] of state.downloadStats) {
        if (filePath.startsWith(path + "/")) total += count;
      }
      return total;
    }
    return state.downloadStats.get(path) || 0;
  }

  function makeRow(entry, parentRow, notesForListing) {
    const folder = parentRow || isFolder(entry);
    const name = parentRow ? "Parent Directory" : entryName(entry);
    const path = parentRow ? state.path.split("/").slice(0,-1).join("/") : fullPathForEntry(entry);
    const row = document.createElement("div");
    row.className = "file-row";
    const nameCell = document.createElement("div");
    nameCell.className = "name-cell";
    nameCell.append(makeSvg(parentRow ? "parent" : folder ? "folder" : "file"));

    const link = document.createElement("a");
    link.className = "entry-name";
    link.textContent = name;
    link.href = folder ? folderHref(path) : fileUrl(path, entry);
    let infoController = null;

    if (folder) {
      link.addEventListener("click", event => {
        event.preventDefault();
        navigate(path);
      });
    } else {
      const notePath = notesForListing.byFile.get(normalizeDatasetPath(path).toLocaleLowerCase());
      row.classList.add("has-notes");
      link.title = "Show notes and download " + name;
      link.setAttribute("aria-expanded", "false");
      infoController = addFileInfo(notePath || null, path, entry);
      link.addEventListener("click", event => {
        event.preventDefault();
        infoController.toggle();
      });
    }
    nameCell.append(link);

    const date = document.createElement("span");
    date.className = "entry-date";
    date.textContent = parentRow || folder ? "—" : formatDate(dateValue(entry));

    const size = document.createElement("span");
    size.className = "entry-size";
    size.textContent = parentRow || folder ? "—" : formatSize(entry.size);

    const downloads = document.createElement("span");
    downloads.className = "entry-downloads";
    const downloadCount = parentRow ? null : downloadCountForEntry(entry);
    downloads.textContent = downloadCount === null ? "—" : downloadCount.toLocaleString();

    // Keep the four listing columns first; expanded notes span the row beneath them.
    row.append(nameCell, date, size, downloads);
    if (infoController) row.append(infoController.element);
    return row;
  }

  function updateSortMarks() {
    el.tableHead.querySelectorAll("[data-sort]").forEach(button => {
      const mark = button.querySelector(".sort-mark");
      mark.textContent = button.dataset.sort === state.sort ? (state.direction === 1 ? "⌄" : "⌃") : "";
    });
  }

  function renderEntries() {
    const query = el.search.value.trim().toLocaleLowerCase();
    const notesForListing = pairedNotes();
    const visible = sortEntries(state.entries.filter(entry => {
      if (notesForListing.hiddenNotes.has(normalizeDatasetPath(fullPathForEntry(entry)).toLocaleLowerCase())) return false;
      return entryName(entry).toLocaleLowerCase().includes(query);
    }));
    el.list.replaceChildren();

    if (state.path) el.list.append(makeRow({}, true, notesForListing));
    if (!visible.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = query ? "No matching files or folders." : "This directory is empty.";
      el.list.append(empty);
    } else {
      visible.forEach(entry => el.list.append(makeRow(entry, false, notesForListing)));
    }

    const folders = visible.filter(isFolder).length;
    const files = visible.length - folders;
    el.count.textContent = folders + " directories, " + files + " files";
    updateSortMarks();
  }

  async function loadFolder(path, pushHistory) {
    const requestId = ++state.requestId;
    state.path = path || "";
    state.entries = [];
    el.search.value = "";
    renderBreadcrumbs();
    el.count.textContent = "Loading…";
    el.status.textContent = "Loading complete file tree…";
    renderMessage("Loading file tree…", "");

    if (pushHistory) {
      const url = folderHref(state.path);
      history.pushState({path:state.path}, "", url);
    }

    try {
      await loadDatasetTree();
      if (requestId !== state.requestId) return;

      const directoryExists = state.directoryMap.has(state.path);
      if (!directoryExists) throw new Error("This directory does not exist.");

      const entries = (state.directoryMap.get(state.path) || []).slice();

      // The README belongs to the GitHub project, not the Hugging Face dataset.
      // It is looked up once per page refresh and shown only at the root.
      if (!state.path && !entries.some(entry => entryName(entry).toLowerCase() === "readme.md")) {
        const readme = await getRepositoryReadme();
        if (readme) entries.unshift(readme);
      }
      if (requestId !== state.requestId) return;

      state.entries = entries;
      ensureTreePath(state.path);
      state.downloadStats = null;
      renderEntries();
      el.status.textContent = state.metadataStale
        ? "Ready · showing saved listing (Hugging Face rate-limited)"
        : "Ready";

      try {
        const stats = await fetchDownloadStats(state.path);
        if (requestId !== state.requestId) return;
        state.downloadStats = stats;
        if (stats) {
          el.status.textContent = state.metadataStale
            ? "Ready · saved listing · download counters active"
            : "Ready";
        } else {
          el.status.textContent = "Ready · Counters awaiting D1 setup";
        }
        renderEntries();
      } catch (_) {
        state.downloadStats = null;
        el.status.textContent = "Ready · Counters unavailable";
      }
    } catch (error) {
      if (requestId !== state.requestId) return;
      renderMessage("Could not load directory", error.message || "An unexpected error occurred.", () => loadFolder(state.path, false));
      el.count.textContent = "Directory unavailable";
      el.status.textContent = "Error";
    }
  }

  function navigate(path) {
    loadFolder(path, true);
  }

  el.search.addEventListener("input", renderEntries);
  el.tableHead.querySelectorAll("[data-sort]").forEach(button => {
    button.addEventListener("click", () => {
      if (state.sort === button.dataset.sort) state.direction *= -1;
      else { state.sort = button.dataset.sort; state.direction = 1; }
      renderEntries();
    });
  });
  window.addEventListener("popstate", event => {
    const path = event.state && typeof event.state.path === "string"
      ? event.state.path
      : pathFromLocation();
    loadFolder(path, false);
  });

  loadFolder(pathFromLocation(), false);
})();
