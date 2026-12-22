"use strict";

(() => {
  const TOKEN_STORAGE_KEY = "shortgsi.github-token.v1";

  const state = {
    path: "",
    selectedPath: "",
    entries: [],
    selectedItems: new Map(),
    actionPlan: [],
    requestId: 0,
    visibleEntries: [],
    editingPath: "",
    originalFileContent: "",
    editorRequestId: 0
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
    selectAll: document.getElementById("select-all"),
    newFolderName: document.getElementById("new-folder-name"),
    newFileName: document.getElementById("new-file-name"),
    fileEditor: document.getElementById("file-editor"),
    fileEditorTitle: document.getElementById("file-editor-title"),
    fileEditorPath: document.getElementById("file-editor-path"),
    fileEditorStatus: document.getElementById("file-editor-status"),
    fileEditorContent: document.getElementById("file-editor-content"),
    fileEditorClose: document.getElementById("file-editor-close"),
    fileEditorCancel: document.getElementById("file-editor-cancel"),
    fileEditorSave: document.getElementById("file-editor-save"),
    queueDelete: document.getElementById("queue-delete"),
    queueMove: document.getElementById("queue-move"),
    selectedCount: document.getElementById("selected-count"),
    form: document.getElementById("upload-form"),
    downloadUrl: document.getElementById("download-url"),
    extract: document.getElementById("extract"),
    token: document.getElementById("github-token"),
    rememberToken: document.getElementById("remember-token"),
    clearToken: document.getElementById("clear-token"),
    planCount: document.getElementById("plan-count"),
    planList: document.getElementById("plan-list"),
    clearPlan: document.getElementById("clear-plan"),
    executePlan: document.getElementById("execute-plan"),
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

  function updateSelectionControls() {
    const count = state.selectedItems.size;
    el.selectedCount.textContent = count + " selected";
    el.queueDelete.disabled = count === 0;
    el.queueMove.disabled = count === 0;
    document.body.classList.toggle("has-selection", count > 0);
    const paths = state.visibleEntries.map(entry => String(entry.path || "").replace(/^\/+|\/+$/g, ""));
    const selected = paths.filter(path => state.selectedItems.has(path)).length;
    el.selectAll.checked = paths.length > 0 && selected === paths.length;
    el.selectAll.indeterminate = selected > 0 && selected < paths.length;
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

    state.visibleEntries = entries;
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
        const entryPath = String(entry.path || "").replace(/^\/+|\/+$/g, "");
        const row = document.createElement("div");
        row.className = "folder-row" + (state.selectedItems.has(entryPath) ? " selected-row" : "");

        const name = document.createElement("div");
        name.className = "folder-name";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "entry-select";
        checkbox.checked = state.selectedItems.has(entryPath);
        checkbox.setAttribute("aria-label", "Select " + entry.name);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) {
            state.selectedItems.set(entryPath, {path:entryPath, kind:folder ? "folder" : "file"});
          } else {
            state.selectedItems.delete(entryPath);
          }
          row.classList.toggle("selected-row", checkbox.checked);
          updateSelectionControls();
        });

        const icon = document.createElement("span");
        icon.className = folder ? "entry-icon folder-icon" : "entry-icon file-icon";
        icon.append(makeEntryIcon(folder ? "folder" : "file"));

        name.append(checkbox, icon);
        if (folder) {
          const open = document.createElement("button");
          open.type = "button";
          open.className = "folder-open";
          open.textContent = entry.name;
          open.title = "Open " + entry.name;
          open.addEventListener("click", () => navigate(entry.path));
          name.append(open);
        } else {
          const open = document.createElement("button");
          open.type = "button";
          open.className = "folder-open file-name";
          open.textContent = entry.name;
          open.title = "Edit " + entry.name;
          open.addEventListener("click", () => openFileEditor(entryPath, entry.name));
          name.append(open);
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
    updateSelectionControls();
  }

  async function loadDirectory(path, pushHistory, forceRefresh = false) {
    const requestId = ++state.requestId;
    state.path = path || "";
    state.selectedPath = state.path;
    el.selectedPath.textContent = displayPath(state.selectedPath);
    el.destinationSummary.textContent = displayPath(state.selectedPath);
    el.search.value = "";
    renderBreadcrumbs();
    el.list.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "state";
    loading.textContent = "Loading SourceForge directory…";
    el.list.append(loading);
    el.count.textContent = "Loading…";
    el.refresh.disabled = true;

    if (pushHistory) {
      const nextUrl = state.path ? "?path=" + encodeURIComponent(state.path) : location.pathname;
      history.pushState({path:state.path}, "", nextUrl);
    }

    try {
      const params = new URLSearchParams({path:state.path});
      if (forceRefresh) params.set("refresh", "1");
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

  function validateFolderName(value) {
    const allowed = /^[A-Za-z0-9_ +.,=+#~@!()[\]-]{1,255}$/;
    const name = String(value || "").trim();
    if (!allowed.test(name) || name === "." || name === ".." || name.startsWith(".") || name.startsWith(" ") || name.endsWith(" ")) {
      throw new Error("Use a folder name with letters, numbers, spaces, and the usual punctuation only.");
    }
    return name;
  }

  function joinPath(parent, child) {
    return parent ? parent + "/" + child : child;
  }

  function addPlanAction(action) {
    if (state.actionPlan.length >= 50) {
      showStatus("The plan is limited to 50 actions per batch.", "error");
      return false;
    }
    state.actionPlan.push(action);
    renderActionPlan();
    return true;
  }

  function describeAction(action) {
    if (action.type === "create_folder") return "Create folder · " + displayPath(action.path);
    if (action.type === "create_file") return "Create empty file · /" + action.path;
    if (action.type === "edit_file") return "Edit text file · /" + action.path;
    if (action.type === "delete_file") return "Delete file · /" + action.path;
    if (action.type === "delete_folder") return "Delete empty folder · /" + action.path;
    if (action.type === "move") {
      const name = action.source.split("/").pop();
      return "Move · /" + action.source + " → " + displayPath(joinPath(action.destination, name));
    }
    if (action.type === "upload_file") {
      let host = action.url;
      try { host = new URL(action.url).host; } catch (_) {}
      return "Upload file · " + host + " → " + displayPath(action.destination) +
        (action.extract ? " · extract archive" : "");
    }
    return "Unknown action";
  }

  function renderActionPlan() {
    const count = state.actionPlan.length;
    el.planCount.textContent = count + (count === 1 ? " action" : " actions");
    el.clearPlan.disabled = count === 0;
    el.executePlan.disabled = count === 0;
    el.planList.replaceChildren();

    if (!count) {
      const empty = document.createElement("div");
      empty.className = "plan-empty";
      empty.textContent = "New files, folders, uploads, moves, and deletes will appear here.";
      el.planList.append(empty);
      return;
    }

    state.actionPlan.forEach((action, index) => {
      const row = document.createElement("div");
      row.className = "plan-row";
      const number = document.createElement("span");
      number.className = "plan-number";
      number.textContent = String(index + 1).padStart(2, "0");
      const description = document.createElement("div");
      description.className = "plan-description";
      const title = document.createElement("strong");
      title.textContent = describeAction(action);
      description.append(title);
      if (action.type === "upload_file") {
        const detail = document.createElement("small");
        detail.textContent = action.url;
        description.append(detail);
      } else if (action.type === "edit_file") {
        const detail = document.createElement("small");
        detail.textContent = "Replace contents · " + new TextEncoder().encode(action.content).length + " bytes";
        description.append(detail);

        const preview = document.createElement("details");
        preview.className = "edit-preview";
        const summary = document.createElement("summary");
        summary.textContent = "Preview before / after";
        const columns = document.createElement("div");
        columns.className = "edit-preview-grid";
        for (const [label, value] of [
          ["Before", action.before || ""],
          ["After", action.content]
        ]) {
          const column = document.createElement("section");
          const heading = document.createElement("span");
          heading.textContent = label;
          const code = document.createElement("pre");
          code.textContent = value;
          column.append(heading, code);
          columns.append(column);
        }
        preview.append(summary, columns);
        description.append(preview);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-action";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove action " + (index + 1));
      remove.addEventListener("click", () => {
        state.actionPlan.splice(index, 1);
        renderActionPlan();
      });
      row.append(number, description, remove);
      el.planList.append(row);
    });
  }

  async function openFileEditor(path, name) {
    const pendingDelete = state.actionPlan.some(action =>
      action.type === "delete_file" && action.path === path
    );
    if (pendingDelete) {
      showStatus("Remove the pending delete before editing this file.", "error");
      return;
    }

    const requestId = ++state.editorRequestId;
    state.editingPath = path;
    state.originalFileContent = "";
    el.fileEditorTitle.textContent = "Edit " + name;
    el.fileEditorPath.textContent = "/" + path;
    el.fileEditorContent.value = "";
    el.fileEditorContent.disabled = true;
    el.fileEditorSave.disabled = true;
    el.fileEditorStatus.textContent = "Loading file contents from SourceForge…";
    el.fileEditorStatus.className = "editor-status";
    el.fileEditor.showModal();

    try {
      const response = await fetch("/api/sourceforge/file?path=" + encodeURIComponent(path), {
        headers:{Accept:"application/json"},
        cache:"no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not read this file.");
      if (requestId !== state.editorRequestId) return;

      state.originalFileContent = String(data.content ?? "");
      const pendingEdit = state.actionPlan.find(action =>
        action.type === "edit_file" && action.path === path
      );
      el.fileEditorContent.value = pendingEdit ? pendingEdit.content : state.originalFileContent;
      el.fileEditorContent.disabled = false;
      el.fileEditorSave.disabled = false;
      el.fileEditorStatus.textContent = pendingEdit
        ? "This file already has an edit in the pending plan. Further changes will update that same action."
        : "Loaded " + data.bytes + " bytes. Changes stay pending until you apply the batch.";
      el.fileEditorContent.focus();
    } catch (error) {
      if (requestId !== state.editorRequestId) return;
      el.fileEditorStatus.textContent = error.message || "Could not load this file.";
      el.fileEditorStatus.className = "editor-status error";
    }
  }

  function queueEditFile() {
    if (!state.editingPath) return;
    const path = state.editingPath;
    const content = el.fileEditorContent.value;
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > 24 * 1024) {
      el.fileEditorStatus.textContent = "This editor supports files up to 24 KiB. Current size: " + bytes + " bytes.";
      el.fileEditorStatus.className = "editor-status error";
      return;
    }
    if (content.includes("\0")) {
      el.fileEditorStatus.textContent = "NUL characters are not supported in text files.";
      el.fileEditorStatus.className = "editor-status error";
      return;
    }
    if (state.actionPlan.some(action =>
      (action.type === "delete_file" && action.path === path) ||
      (action.type === "move" && action.source === path)
    )) {
      el.fileEditorStatus.textContent = "Remove the pending move or delete for this file before editing it.";
      el.fileEditorStatus.className = "editor-status error";
      return;
    }
    if (content === state.originalFileContent &&
        !state.actionPlan.some(action => action.type === "edit_file" && action.path === path)) {
      el.fileEditor.close();
      showStatus("No changes to queue.", "");
      return;
    }

    const existing = state.actionPlan.find(action => action.type === "edit_file" && action.path === path);
    if (existing) {
      existing.content = content;
      renderActionPlan();
    } else if (!addPlanAction({type:"edit_file", path, content, before:state.originalFileContent})) {
      return;
    }
    el.fileEditor.close();
    showStatus("Edit queued for /" + path + ". It will be uploaded when you apply the batch.", "");
  }

  function queueCreateFolder() {
    let name;
    try {
      name = validateFolderName(el.newFolderName.value);
    } catch (error) {
      showStatus(error.message, "error");
      return;
    }
    const path = joinPath(state.path, name);
    if (state.actionPlan.some(action => action.type === "create_folder" && action.path === path)) {
      showStatus("That folder is already in the action plan.", "error");
      return;
    }
    if (addPlanAction({type:"create_folder", path})) {
      el.newFolderName.value = "";
      showStatus("Folder creation added to the plan.", "");
    }
  }

  function queueCreateFile() {
    let name;
    try { name = validateFolderName(el.newFileName.value); }
    catch (error) { showStatus(error.message.replace("folder name", "file name"), "error"); return; }
    if (state.entries.some(entry => String(entry.name || "") === name)) {
      showStatus("An item with that name already exists in this folder.", "error");
      return;
    }
    const path = joinPath(state.path, name);
    if (state.actionPlan.some(action =>
      (action.type === "create_file" || action.type === "create_folder") && action.path === path
    )) {
      showStatus("That path is already in the pending changes.", "error");
      return;
    }
    if (addPlanAction({type:"create_file", path})) {
      el.newFileName.value = "";
      showStatus("Empty file added to pending changes.", "");
    }
  }

  function queueDeleteSelected() {
    const items = Array.from(state.selectedItems.values());
    if (!items.length) return;
    // Delete files before folders, and deeper folders before their parents.
    items.sort((a,b) => {
      if (a.kind !== b.kind) return a.kind === "file" ? -1 : 1;
      return b.path.split("/").length - a.path.split("/").length;
    });

    let added = 0;
    for (const item of items) {
      const type = item.kind === "folder" ? "delete_folder" : "delete_file";
      if (state.actionPlan.some(action => action.path === item.path && action.type === type)) continue;
      if (!addPlanAction({type, path:item.path})) break;
      added += 1;
    }
    state.selectedItems.clear();
    renderEntries();
    if (added) showStatus(added + " delete action(s) added. Folders must be empty when their delete step runs.", "");
  }

  function queueMoveSelected() {
    const selected = Array.from(state.selectedItems.values());
    if (!selected.length) return;
    // Moving a selected folder already carries all of its descendants.
    const selectedFolders = selected.filter(item => item.kind === "folder").map(item => item.path);
    const items = selected.filter(item =>
      !selectedFolders.some(folder => folder !== item.path && item.path.startsWith(folder + "/"))
    );
    let added = 0;
    for (const item of items) {
      const itemParent = item.path.split("/").slice(0, -1).join("/");
      const destinationInsideFolder = item.kind === "folder" && state.path.startsWith(item.path + "/");
      if (itemParent === state.path || item.path === state.path || destinationInsideFolder) {
        showStatus("That item is already in this folder, or the destination is inside the folder being moved.", "error");
        continue;
      }
      const action = {type:"move", source:item.path, destination:state.path};
      const duplicate = state.actionPlan.some(existing =>
        existing.type === "move" && existing.source === action.source && existing.destination === action.destination
      );
      if (duplicate) continue;
      if (!addPlanAction(action)) break;
      added += 1;
    }
    state.selectedItems.clear();
    renderEntries();
    if (added) showStatus(added + " move action(s) added to the plan.", "");
  }

  function queueUpload(event) {
    event.preventDefault();
    const rawUrl = el.downloadUrl.value.trim();
    if (!rawUrl) return showStatus("Enter a direct download URL before adding the file.", "error");

    let url;
    try { url = validateDownloadUrl(rawUrl); }
    catch (error) { return showStatus(error.message, "error"); }

    if (addPlanAction({
      type:"upload_file",
      url,
      destination:state.selectedPath,
      extract:el.extract.checked
    })) {
      el.downloadUrl.value = "";
      el.extract.checked = false;
      showStatus("File upload added to the plan for " + displayPath(state.selectedPath) + ".", "");
    }
  }

  async function executePlan() {
    if (!state.actionPlan.length) return;
    const token = el.token.value.trim();
    if (!token) return showStatus("Enter a GitHub token with Actions: read and write permission.", "error");

    const destructive = state.actionPlan.some(action =>
      action.type === "delete_file" || action.type === "delete_folder"
    );
    const message = "Run " + state.actionPlan.length + " queued action(s) in one GitHub Actions workflow?" +
      (destructive ? "\n\nThis plan permanently deletes files or empty folders. Check the preview before continuing." : "");
    if (!window.confirm(message)) return;

    const payload = state.actionPlan.map(action => {
      const {before, ...dispatchAction} = action;
      return dispatchAction;
    });
    const actionsJson = JSON.stringify(payload);
    if (actionsJson.length > 60000) {
      return showStatus("This action plan is too large to dispatch. Split it into smaller batches.", "error");
    }

    el.executePlan.disabled = true;
    el.executePlan.textContent = "Dispatching batch…";
    el.status.hidden = true;

    try {
      const response = await fetch(
        "https://api.github.com/repos/ShortRifter/ShortGSI/actions/workflows/sourceforge-bulk-actions.yml/dispatches",
        {
          method:"POST",
          headers:{
            "Accept":"application/vnd.github+json",
            "Authorization":"Bearer " + token,
            "X-GitHub-Api-Version":"2026-03-10",
            "Content-Type":"application/json"
          },
          body:JSON.stringify({ref:"main", inputs:{actions_json:actionsJson}})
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
        if (response.status === 404) throw new Error("GitHub could not find the bulk-action workflow. Check token access and the workflow file.");
        throw new Error("Workflow dispatch failed (HTTP " + response.status + "). " + detail);
      }

      const runUrl = dispatchData && (dispatchData.html_url ||
        (dispatchData.workflow_run_id ? "https://github.com/ShortRifter/ShortGSI/actions/runs/" + dispatchData.workflow_run_id : ""));
      showStatus("One bulk workflow was dispatched with " + payload.length + " action(s).", "success");
      addLink(el.status, runUrl || "https://github.com/ShortRifter/ShortGSI/actions/workflows/sourceforge-bulk-actions.yml", runUrl ? "Open this run ↗" : "Open workflow runs ↗");
      state.actionPlan = [];
      renderActionPlan();
    } catch (error) {
      showStatus(error.message || "Could not dispatch the bulk action plan.", "error");
    } finally {
      if (el.rememberToken.checked) saveTokenPreference();
      else el.token.value = "";
      el.executePlan.disabled = state.actionPlan.length === 0;
      el.executePlan.textContent = "Review and execute batch";
    }
  }

  el.search.addEventListener("input", renderEntries);
  el.token.addEventListener("input", saveTokenPreference);
  el.rememberToken.addEventListener("change", saveTokenPreference);
  el.clearToken.addEventListener("click", clearTokenPreference);
  el.refresh.addEventListener("click", () => loadDirectory(state.path, false, true));
  el.fileEditorClose.addEventListener("click", () => el.fileEditor.close());
  el.fileEditorCancel.addEventListener("click", () => el.fileEditor.close());
  el.fileEditorSave.addEventListener("click", queueEditFile);
  el.fileEditor.addEventListener("close", () => {
    state.editingPath = "";
    state.originalFileContent = "";
    el.fileEditorContent.value = "";
    el.fileEditorContent.disabled = true;
    el.fileEditorSave.disabled = true;
  });
  el.newFolderName.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      queueCreateFolder();
    }
  });
  el.newFileName.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      queueCreateFile();
    }
  });
  el.queueDelete.addEventListener("click", queueDeleteSelected);
  el.queueMove.addEventListener("click", queueMoveSelected);
  el.form.addEventListener("submit", queueUpload);
  el.selectAll.addEventListener("change", () => {
    state.visibleEntries.forEach(entry => {
      const path = String(entry.path || "").replace(/^\/+|\/+$/g, "");
      if (el.selectAll.checked) state.selectedItems.set(path, {path, kind:isFolder(entry) ? "folder" : "file"});
      else state.selectedItems.delete(path);
    });
    renderEntries();
  });
  el.clearPlan.addEventListener("click", () => {
    state.actionPlan = [];
    renderActionPlan();
    showStatus("Action plan cleared.", "");
  });
  el.executePlan.addEventListener("click", executePlan);
  document.addEventListener("keydown", event => {
    const target = event.target;
    const typing = target && (target.matches("input, textarea, select") || target.isContentEditable);
    if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      el.search.focus();
    } else if ((event.key === "Delete" || event.key === "Backspace") && !typing && state.selectedItems.size) {
      event.preventDefault();
      queueDeleteSelected();
    } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && state.actionPlan.length) {
      event.preventDefault();
      executePlan();
    } else if (event.key === "Escape" && state.selectedItems.size) {
      state.selectedItems.clear();
      renderEntries();
    } else if (event.altKey && event.key.toLowerCase() === "m" && state.selectedItems.size) {
      event.preventDefault();
      queueMoveSelected();
    }
  });

  window.addEventListener("popstate", event => {
    const path = event.state && typeof event.state.path === "string"
      ? event.state.path
      : new URLSearchParams(location.search).get("path") || "";
    loadDirectory(path, false);
  });

  restoreTokenPreference();
  el.selectedPath.textContent = displayPath(state.selectedPath);
  el.destinationSummary.textContent = displayPath(state.selectedPath);
  updateSelectionControls();
  renderActionPlan();
  loadDirectory(new URLSearchParams(location.search).get("path") || "", false);
})();