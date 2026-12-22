"use strict";

(() => {
  const TOKEN_STORAGE_KEY = "shortgsi.github-token.v1";

  const state = {
    path: "",
    selectedPath: "",
    entries: [],
    requestId: 0
  };

  const el = {
    breadcrumbs: document.getElementById("breadcrumbs"),
    search: document.getElementById("search"),
    count: document.getElementById("folder-count"),
    currentPath: document.getElementById("current-path"),
    selectedPath: document.getElementById("selected-path"),
    destinationSummary: document.getElementById("destination-summary"),
    list: document.getElementById("folder-list"),
    refresh: document.getElementById("refresh"),
    selectFolder: document.getElementById("select-folder"),
    form: document.getElementById("upload-form"),
    downloadUrl: document.getElementById("download-url"),
    extract: document.getElementById("extract"),
    token: document.getElementById("github-token"),
    rememberToken: document.getElementById("remember-token"),
    clearToken: document.getElementById("clear-token"),
    launch: document.getElementById("launch"),
    status: document.getElementById("status")
  };

  function displayPath(path) {
    return path ? "/" + path + "/" : "/ (project root)";
  }

  function saveTokenPreference() {
    try {
      if (el.rememberToken.checked) {
        const value = el.token.value.trim();
        if (value) localStorage.setItem(TOKEN_STORAGE_KEY, value);
        else localStorage.removeItem(TOKEN_STORAGE_KEY);
      } else {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
      return true;
    } catch (_) {
      showStatus("This browser blocked local storage. The token will only remain available until this page is closed.", "error");
      return false;
    }
  }

  function restoreTokenPreference() {
    try {
      const saved = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (saved) {
        el.token.value = saved;
        el.rememberToken.checked = true;
      }
    } catch (_) {
      el.rememberToken.checked = false;
    }
  }

  function clearTokenPreference() {
    try { localStorage.removeItem(TOKEN_STORAGE_KEY); } catch (_) {}
    el.token.value = "";
    el.rememberToken.checked = false;
    showStatus("Saved token cleared from this browser.", "");
  }

  function encodePath(path) {
    return path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  }

  function isFolder(entry) {
    return String(entry.type || "").toLowerCase() === "directory";
  }

  function showStatus(message, kind) {
    el.status.hidden = false;
    el.status.className = "status" + (kind ? " " + kind : "");
    el.status.replaceChildren();
    const text = document.createElement("span");
    text.textContent = message;
    el.status.append(text);
  }

  function addLink(parent, href, label) {
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = label;
    parent.append(link);
  }

  function renderBreadcrumbs() {
    el.breadcrumbs.replaceChildren();
    const parts = state.path.split("/").filter(Boolean);
    const root = document.createElement("button");
    root.type = "button";
    root.className = "crumb" + (parts.length ? "" : " current");
    root.textContent = "ShortGSI root";
    if (parts.length) root.addEventListener("click", () => navigate(""));
    el.breadcrumbs.append(root);

    let current = "";
    parts.forEach((part, index) => {
      const separator = document.createElement("span");
      separator.className = "crumb-sep";
      separator.textContent = "›";
      current = current ? current + "/" + part : part;
      const crumb = document.createElement("button");
      crumb.type = "button";
      crumb.className = "crumb" + (index === parts.length - 1 ? " current" : "");
      crumb.textContent = part;
      if (index !== parts.length - 1) crumb.addEventListener("click", () => navigate(current));
      el.breadcrumbs.append(separator, crumb);
    });
    el.currentPath.textContent = displayPath(state.path);
  }

  function makeEntryIcon(kind) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.65");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    const paths = {
      folder: [
        "M3.5 7.25a2 2 0 0 1 2-2h4.15l2.1 2.1H18.5a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z",
        "M3.7 9.1h16.6"
      ],
      file: [
        "M7 3.75h7l4.25 4.3v12.2H7a1.5 1.5 0 0 1-1.5-1.5V5.25A1.5 1.5 0 0 1 7 3.75Z",
        "M14 3.9v4.3h4.1",
        "M9 12h6.5",
        "M9 15.3h6.5"
      ],
      parent: [
        "M4 8.25a1.7 1.7 0 0 1 1.7-1.7h4.1l1.8 1.8h6.7A1.7 1.7 0 0 1 20 10v7.1a1.7 1.7 0 0 1-1.7 1.7H5.7A1.7 1.7 0 0 1 4 17.1z",
        "M12 15.2V11",
        "m9.8 13.2 2.2-2.2 2.2 2.2"
      ]
    };

    (paths[kind] || paths.file).forEach(d => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
    });
    return svg;
  }

  function renderEntries() {
    const query = el.search.value.trim().toLocaleLowerCase();
    const entries = state.entries.filter(entry => {
      const name = String(entry.name || "").trim();
      if (!name || /[{}]/.test(name) || /download latest version/i.test(name) ||
          /^(download|parent folder|info)$/i.test(name)) return false;
      return name.toLocaleLowerCase().includes(query);
    }).slice().sort((a, b) =>
      (isFolder(a) === isFolder(b) ? 0 : isFolder(a) ? -1 : 1) ||
      String(a.name || "").localeCompare(String(b.name || ""), undefined, {numeric:true, sensitivity:"base"})
    );

    el.list.replaceChildren();
    if (state.path) {
      const parent = document.createElement("div");
      parent.className = "folder-row parent-row";
      const name = document.createElement("div");
      name.className = "folder-name";
      const icon = document.createElement("span");
      icon.className = "entry-icon parent-icon";
      icon.append(makeEntryIcon("parent"));
      const up = document.createElement("button");
      up.type = "button";
      up.className = "folder-open";
      up.textContent = "Parent folder";
      up.addEventListener("click", () => navigate(state.path.split("/").slice(0, -1).join("/")));
      name.append(icon, up);
      const type = document.createElement("span");
      type.className = "entry-type";
      type.textContent = "Go up";
      parent.append(name, type);
      el.list.append(parent);
    }

    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "state";
      empty.textContent = query ? "No entries match your filter." : "This folder is empty.";
      el.list.append(empty);
    } else {
      entries.forEach(entry => {
        const folder = isFolder(entry);
        const row = document.createElement("div");
        row.className = "folder-row";
        const name = document.createElement("div");
        name.className = "folder-name";
        const icon = document.createElement("span");
        icon.className = folder ? "entry-icon folder-icon" : "entry-icon file-icon";
        icon.append(makeEntryIcon(folder ? "folder" : "file"));

        if (folder) {
          const open = document.createElement("button");
          open.type = "button";
          open.className = "folder-open";
          open.textContent = entry.name;
          open.title = "Open " + entry.name;
          open.addEventListener("click", () => navigate(entry.path));
          name.append(icon, open);
        } else {
          const label = document.createElement("span");
          label.className = "folder-open file-name";
          label.textContent = entry.name;
          label.title = entry.name;
          name.append(icon, label);
        }

        const type = document.createElement("span");
        type.className = "entry-type" + (folder ? " type-folder" : " type-file");
        type.textContent = folder ? "Folder" : "File";
        row.append(name, type);
        el.list.append(row);
      });
    }

    const folderCount = entries.filter(isFolder).length;
    const fileCount = entries.length - folderCount;
    el.count.textContent = folderCount + " folders · " + fileCount + " files";
  }

  async function loadDirectory(path, pushHistory) {
    const requestId = ++state.requestId;
    state.path = path || "";
    el.search.value = "";
    renderBreadcrumbs();
    el.list.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "state";
    loading.textContent = "Loading SourceForge directory…";
    el.list.append(loading);
    el.count.textContent = "Loading…";
    el.refresh.disabled = true;
    el.selectFolder.disabled = true;

    if (pushHistory) {
      const nextUrl = state.path ? "?path=" + encodeURIComponent(state.path) : location.pathname;
      history.pushState({path:state.path}, "", nextUrl);
    }

    try {
      const params = new URLSearchParams({path:state.path});
      const response = await fetch("/api/sourceforge/folders?" + params.toString(), {
        headers:{Accept:"application/json"},
        cache:"no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "SourceForge returned HTTP " + response.status + ".");
      if (!Array.isArray(data.entries)) throw new Error("SourceForge returned an unexpected folder listing.");
      if (requestId !== state.requestId) return;
      state.entries = data.entries;
      renderEntries();
      el.count.textContent += data.cached ? " · cached" : "";
      el.selectFolder.disabled = false;
    } catch (error) {
      if (requestId !== state.requestId) return;
      const box = document.createElement("div");
      box.className = "state error";
      box.textContent = error.message || "Could not load SourceForge.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "quiet-button";
      retry.textContent = "Try again";
      retry.addEventListener("click", () => loadDirectory(state.path, false));
      box.append(document.createTextNode(" "), retry);
      el.list.replaceChildren(box);
      el.count.textContent = "Directory unavailable";
    } finally {
      if (requestId === state.requestId) el.refresh.disabled = false;
    }
  }

  function navigate(path) {
    loadDirectory(path, true);
  }

  function selectCurrentFolder() {
    state.selectedPath = state.path;
    const display = displayPath(state.selectedPath);
    el.selectedPath.textContent = display;
    el.destinationSummary.textContent = display;
    showStatus("Destination selected: " + display, "");
  }

  function validateDownloadUrl(value) {
    const candidate = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value) ? value : "https://" + value;
    const parsed = new URL(candidate);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
      throw new Error("Enter a valid HTTP or HTTPS download URL.");
    }
    if (parsed.username || parsed.password) {
      throw new Error("Do not put account credentials inside the download URL.");
    }
    return candidate;
  }

  async function dispatchWorkflow(event) {
    event.preventDefault();
    const downloadUrl = el.downloadUrl.value.trim();
    const token = el.token.value.trim();
    if (!downloadUrl) return showStatus("Enter the direct download URL.", "error");
    if (!token) return showStatus("Enter a fine-grained GitHub token with Actions write permission.", "error");

    let normalizedUrl;
    try {
      normalizedUrl = validateDownloadUrl(downloadUrl);
    } catch (error) {
      return showStatus(error.message, "error");
    }

    el.launch.disabled = true;
    el.launch.textContent = "Dispatching workflow…";
    el.status.hidden = true;

    try {
      const response = await fetch(
        "https://api.github.com/repos/ShortRifter/ShortGSI/actions/workflows/mirror-sourceforge.yml/dispatches",
        {
          method:"POST",
          headers:{
            "Accept":"application/vnd.github+json",
            "Authorization":"Bearer " + token,
            "X-GitHub-Api-Version":"2026-03-10",
            "Content-Type":"application/json"
          },
          body:JSON.stringify({
            ref:"main",
            inputs:{
              upload_destination:"sourceforge",
              download_url:normalizedUrl,
              destination_path:state.selectedPath,
              extract_archive:String(el.extract.checked)
            }
          })
        }
      );

      let dispatchData = null;
      if (response.status === 200) {
        dispatchData = await response.json().catch(() => null);
      } else if (response.status !== 204) {
        let detail = "";
        try {
          const body = await response.json();
          detail = body.message || body.error || "";
        } catch (_) {}
        if (response.status === 401) throw new Error("GitHub rejected the token. Check that it is valid and has not expired.");
        if (response.status === 403) throw new Error("GitHub denied workflow access. Give the token Actions: read and write permission for ShortRifter/ShortGSI.");
        if (response.status === 404) throw new Error("GitHub could not find the workflow. Check repository access and the workflow filename.");
        throw new Error("Workflow dispatch failed (HTTP " + response.status + "). " + detail);
      }

      showStatus("Workflow dispatched successfully. The download and SourceForge upload are now running in GitHub Actions.", "success");
      const runUrl = dispatchData && (dispatchData.html_url ||
        (dispatchData.workflow_run_id ? "https://github.com/ShortRifter/ShortGSI/actions/runs/" + dispatchData.workflow_run_id : ""));
      addLink(el.status, runUrl || "https://github.com/ShortRifter/ShortGSI/actions/workflows/mirror-sourceforge.yml", runUrl ? "Open this run ↗" : "Open workflow runs ↗");
      el.downloadUrl.value = "";
      el.extract.checked = false;
      el.selectedPath.textContent = displayPath(state.selectedPath);
      el.destinationSummary.textContent = displayPath(state.selectedPath);
    } catch (error) {
      showStatus(error.message || "Could not dispatch the workflow.", "error");
    } finally {
      // The token remains available when the user opted to remember it on this device.
      if (el.rememberToken.checked) saveTokenPreference();
      else el.token.value = "";
      el.launch.disabled = false;
      el.launch.innerHTML = 'Start upload workflow <span aria-hidden="true">→</span>';
    }
  }

  el.search.addEventListener("input", renderEntries);
  el.token.addEventListener("input", saveTokenPreference);
  el.rememberToken.addEventListener("change", saveTokenPreference);
  el.clearToken.addEventListener("click", clearTokenPreference);
  el.refresh.addEventListener("click", () => loadDirectory(state.path, false));
  el.selectFolder.addEventListener("click", selectCurrentFolder);
  el.form.addEventListener("submit", dispatchWorkflow);
  window.addEventListener("popstate", event => {
    const path = event.state && typeof event.state.path === "string"
      ? event.state.path
      : new URLSearchParams(location.search).get("path") || "";
    loadDirectory(path, false);
  });

  restoreTokenPreference();
  el.selectedPath.textContent = displayPath(state.selectedPath);
  el.destinationSummary.textContent = displayPath(state.selectedPath);
  loadDirectory(new URLSearchParams(location.search).get("path") || "", false);
})();