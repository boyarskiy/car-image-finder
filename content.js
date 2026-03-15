try {
  const _patchScript = document.createElement("script");
  _patchScript.textContent = `(function(){
    if(window.__cfDropPatched) return;
    window.__cfDropPatched=true;
    var _orig=EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener=function(t,l,o){
      if((t==='drop'||t==='dragover')&&this instanceof Element){
        this.setAttribute('data-cf-has-drop-listener','true');
      }
      return _orig.call(this,t,l,o);
    };
  })();`;
  (document.head || document.documentElement).prepend(_patchScript);
  _patchScript.remove();
} catch (_) {}

if (window.__carFinderInjected) {
} else {
  window.__carFinderInjected = true;
  initCarFinder();
}

function initCarFinder() {
  let pendingImageUrls = null;
  let currentHighlighted = null;
  let panelVisible = true;
  let dropHandled = false;
  const selectedImageUrls = new Set();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "togglePanel") {
      const panel = document.getElementById("car-finder-panel");
      if (!panel) return;
      panelVisible = !panelVisible;
      panel.style.display = panelVisible ? "flex" : "none";
    }
  });

  const panel = document.createElement("div");
  panel.id = "car-finder-panel";
  panel.innerHTML = `
    <div class="cf-header" id="cf-header">
      <span class="cf-title">Car Image Finder</span>
      <button class="cf-close" id="cf-close">&times;</button>
    </div>
    <div class="cf-body">
      <div class="cf-search-row">
        <input type="text" id="cf-search-input" class="cf-input" placeholder="e.g. Toyota Supra, Ducati Panigale" />
        <button id="cf-search-btn" class="cf-btn">Search</button>
      </div>
      <div class="cf-toolbar">
        <button id="cf-clear-selection-btn" class="cf-btn cf-btn-ghost" type="button">Clear Selection</button>
        <button id="cf-reset-search-btn" class="cf-btn cf-btn-ghost" type="button">Reset Search</button>
      </div>
      <div id="cf-recent" class="cf-recent"></div>
      <div id="cf-status" class="cf-status"></div>
      <div id="cf-selection" class="cf-selection"></div>
      <div id="cf-results" class="cf-results"></div>
    </div>
  `;
  document.body.appendChild(panel);

  const searchInput = document.getElementById("cf-search-input");
  const searchBtn = document.getElementById("cf-search-btn");
  const clearSelectionBtn = document.getElementById("cf-clear-selection-btn");
  const resetSearchBtn = document.getElementById("cf-reset-search-btn");
  const closeBtn = document.getElementById("cf-close");
  const resultsGrid = document.getElementById("cf-results");
  const statusEl = document.getElementById("cf-status");
  const selectionEl = document.getElementById("cf-selection");
  const recentEl = document.getElementById("cf-recent");
  const header = document.getElementById("cf-header");

  let isDraggingPanel = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  header.addEventListener("mousedown", (e) => {
    if (e.target === closeBtn) return;
    isDraggingPanel = true;
    const rect = panel.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    panel.style.transition = "none";
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isDraggingPanel) return;
    panel.style.left = e.clientX - dragOffsetX + "px";
    panel.style.top = e.clientY - dragOffsetY + "px";
    panel.style.right = "auto";
  });

  document.addEventListener("mouseup", () => {
    if (isDraggingPanel) {
      isDraggingPanel = false;
      panel.style.transition = "";
    }
  });

  closeBtn.addEventListener("click", () => {
    panelVisible = false;
    panel.style.display = "none";
  });

  function loadRecent() {
    chrome.storage.local.get({ carFinderRecent: [] }, (data) => {
      renderRecent(data.carFinderRecent);
    });
  }

  function saveRecent(query) {
    chrome.storage.local.get({ carFinderRecent: [] }, (data) => {
      let list = data.carFinderRecent.filter(
        (q) => q.toLowerCase() !== query.toLowerCase()
      );
      list.unshift(query);
      list = list.slice(0, 5);
      chrome.storage.local.set({ carFinderRecent: list }, () => {
        renderRecent(list);
      });
    });
  }

  function renderRecent(list) {
    recentEl.innerHTML = "";
    if (!list.length) return;
    list.forEach((q) => {
      const chip = document.createElement("button");
      chip.className = "cf-chip";
      chip.textContent = q;
      chip.addEventListener("click", () => {
        searchInput.value = q;
        doSearch(q);
      });
      recentEl.appendChild(chip);
    });
  }

  function renderSelectionHint() {
    const count = selectedImageUrls.size;
    if (!count) {
      selectionEl.textContent =
        "Tip: click images to select multiple, then drag one selected image.";
      return;
    }
    selectionEl.textContent =
      `${count} image${count === 1 ? "" : "s"} selected. Drag to upload all selected images.`;
  }

  function clearSelectedCards() {
    resultsGrid
      .querySelectorAll(".cf-thumb.selected")
      .forEach((el) => el.classList.remove("selected"));
  }

  function clearSelection() {
    selectedImageUrls.clear();
    pendingImageUrls = null;
    clearSelectedCards();
    renderSelectionHint();
  }

  function resetSearch() {
    clearSelection();
    removeHighlight();
    resultsGrid.innerHTML = "";
    statusEl.textContent = "";
    searchInput.value = "";
    searchInput.focus();
  }

  function selectOnlyCard(card, imageUrl) {
    selectedImageUrls.clear();
    clearSelectedCards();
    selectedImageUrls.add(imageUrl);
    card.classList.add("selected");
    renderSelectionHint();
  }

  function toggleCardSelection(card, imageUrl) {
    if (selectedImageUrls.has(imageUrl)) {
      selectedImageUrls.delete(imageUrl);
      card.classList.remove("selected");
    } else {
      selectedImageUrls.add(imageUrl);
      card.classList.add("selected");
    }
    renderSelectionHint();
  }

  loadRecent();
  renderSelectionHint();

  searchBtn.addEventListener("click", () => doSearch(searchInput.value.trim()));
  clearSelectionBtn.addEventListener("click", () => clearSelection());
  resetSearchBtn.addEventListener("click", () => resetSearch());
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doSearch(searchInput.value.trim());
  });

  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  async function downloadImage(url, title) {
    const result = await chrome.runtime.sendMessage({ action: "fetchImage", url });
    if (result.error) return;
    const res = await fetch(result.dataUrl);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const ext = url.split(".").pop().split("?")[0] || "jpg";
    a.download = (title || "car-image").replace(/^File:/, "") + "." + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  }

  async function doSearch(query) {
    if (!query) return;

    saveRecent(query);
    clearSelection();
    resultsGrid.innerHTML = "";
    statusEl.innerHTML = '<div class="cf-spinner"></div>';

    try {
      const searchUrl =
        "https://en.wikipedia.org/w/api.php?action=query&list=search" +
        "&srsearch=" +
        encodeURIComponent(query) +
        "&srnamespace=6&srlimit=8&format=json&origin=*";

      const searchRes = await fetch(searchUrl);
      const searchData = await searchRes.json();
      const results = searchData.query?.search || [];

      if (!results.length) {
        statusEl.textContent = "No results found.";
        return;
      }

      const titles = results.map((r) => r.title).join("|");
      const infoUrl =
        "https://en.wikipedia.org/w/api.php?action=query" +
        "&titles=" +
        encodeURIComponent(titles) +
        "&prop=imageinfo&iiprop=url|size&iiurlwidth=400&format=json&origin=*";

      const infoRes = await fetch(infoUrl);
      const infoData = await infoRes.json();
      const pages = infoData.query?.pages || {};

      statusEl.innerHTML = "";
      let count = 0;

      Object.values(pages).forEach((page) => {
        const info = page.imageinfo?.[0];
        if (!info) return;
        const thumbUrl = info.thumburl || info.url;
        const fullUrl = info.url;
        if (!thumbUrl) return;

        const card = document.createElement("div");
        card.className = "cf-thumb";
        card.draggable = true;
        card.dataset.url = fullUrl;

        const img = document.createElement("img");
        img.src = thumbUrl;
        img.alt = page.title || "car image";
        img.draggable = false;

        card.appendChild(img);

        const infoBar = document.createElement("div");
        infoBar.className = "cf-thumb-info";

        const sizeText = document.createElement("span");
        sizeText.textContent = `${info.width}×${info.height} · ${formatFileSize(info.size)}`;

        const dlBtn = document.createElement("button");
        dlBtn.className = "cf-download-btn";
        dlBtn.title = "Download";
        dlBtn.textContent = "⬇";
        dlBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          downloadImage(fullUrl, page.title);
        });

        infoBar.appendChild(sizeText);
        infoBar.appendChild(dlBtn);
        card.appendChild(infoBar);

        resultsGrid.appendChild(card);
        count++;

        card.addEventListener("click", () => {
          toggleCardSelection(card, fullUrl);
        });

        card.addEventListener("dragstart", (e) => {
          let dragUrls;
          if (selectedImageUrls.size && selectedImageUrls.has(fullUrl)) {
            dragUrls = Array.from(selectedImageUrls);
          } else {
            selectOnlyCard(card, fullUrl);
            dragUrls = [fullUrl];
          }

          pendingImageUrls = dragUrls;
          dropHandled = false;
          card.classList.add("dragging");
          e.dataTransfer.setData("text/plain", dragUrls[0]);
          e.dataTransfer.setData(
            "application/x-car-finder",
            JSON.stringify(dragUrls)
          );
          e.dataTransfer.effectAllowed = "copy";
        });

        card.addEventListener("dragend", () => {
          card.classList.remove("dragging");
          removeHighlight();
          setTimeout(() => {
            if (!dropHandled) {
              pendingImageUrls = null;
            }
          }, 0);
        });
      });

      if (!count) {
        statusEl.textContent = "No image results found.";
      }
    } catch (err) {
      console.error("Car Finder: search failed", err);
      statusEl.textContent = "Search failed. Check console for details.";
    }
  }

  function isDropTarget(el) {
    if (!(el instanceof Element)) return false;
    if (el.closest("#car-finder-panel")) return false;
    if (el.matches('input[type="file"]')) return true;

    if (
      el.hasAttribute("dropzone") ||
      el.hasAttribute("data-dropzone") ||
      el.hasAttribute("data-upload") ||
      el.hasAttribute("data-filedrop")
    )
      return true;

    if (el.hasAttribute("data-cf-has-drop-listener")) return true;

    const cls = (el.className || "").toString().toLowerCase();
    const dropPatterns = [
      "drop",
      "upload",
      "dropzone",
      "file-drop",
      "droppable",
      "uploader",
    ];
    if (dropPatterns.some((p) => cls.includes(p))) return true;

    if (el.getAttribute("role") === "button") {
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      if (label.includes("upload") || label.includes("drop")) return true;
    }

    const text = (el.textContent || "").trim().toLowerCase();
    if (
      text.length < 200 &&
      (text.includes("drag") || text.includes("drop") || text.includes("upload")) &&
      el.offsetWidth > 80 &&
      el.offsetHeight > 80
    ) {
      return true;
    }

    return false;
  }

  function findDropTarget(startEl) {
    let el = startEl;
    while (el && el !== document.documentElement) {
      if (isDropTarget(el)) return el;

      const nestedInput = el.querySelector?.('input[type="file"]:not([disabled])');
      if (nestedInput) return nestedInput;

      if (el.matches?.("label[for]")) {
        const forId = el.getAttribute("for");
        if (forId) {
          const linkedInput = document.getElementById(forId);
          if (linkedInput?.matches?.('input[type="file"]:not([disabled])')) {
            return linkedInput;
          }
        }
      }

      el = el.parentElement;
    }
    return null;
  }

  function collectNearbyFileInputs(startEl) {
    const seen = new Set();
    const found = [];
    let el = startEl;

    while (el && el !== document.documentElement) {
      if (el.matches?.('input[type="file"]:not([disabled])') && !seen.has(el)) {
        seen.add(el);
        found.push(el);
      }

      const nested = el.querySelectorAll?.('input[type="file"]:not([disabled])') || [];
      nested.forEach((input) => {
        if (!seen.has(input)) {
          seen.add(input);
          found.push(input);
        }
      });

      if (el.matches?.("label[for]")) {
        const forId = el.getAttribute("for");
        if (forId) {
          const linkedInput = document.getElementById(forId);
          if (
            linkedInput?.matches?.('input[type="file"]:not([disabled])') &&
            !seen.has(linkedInput)
          ) {
            seen.add(linkedInput);
            found.push(linkedInput);
          }
        }
      }

      if (found.length >= 4) break;
      el = el.parentElement;
    }

    return found;
  }

  function removeHighlight() {
    if (currentHighlighted) {
      currentHighlighted.classList.remove("car-finder-highlight");
      currentHighlighted = null;
    }
  }

  function setHighlight(el) {
    if (currentHighlighted === el) return;
    removeHighlight();
    el.classList.add("car-finder-highlight");
    currentHighlighted = el;
  }

  function flashSuccess(el) {
    el.classList.add("car-finder-drop-success");
    setTimeout(() => el.classList.remove("car-finder-drop-success"), 300);
  }

  function flashError(el) {
    el.classList.add("car-finder-drop-error");
    setTimeout(() => el.classList.remove("car-finder-drop-error"), 300);
  }

  function isOurDrag(e) {
    return (
      (pendingImageUrls && pendingImageUrls.length > 0) ||
      (e.dataTransfer &&
        e.dataTransfer.types.includes("application/x-car-finder"))
    );
  }

  function getDraggedUrls(e) {
    if (pendingImageUrls && pendingImageUrls.length) {
      return pendingImageUrls.slice();
    }

    const raw = e.dataTransfer?.getData("application/x-car-finder");
    if (!raw) return [];

    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((url) => typeof url === "string" && url);
      }
      if (typeof parsed === "string" && parsed) {
        return [parsed];
      }
    } catch (_) {}

    return [raw];
  }

  document.addEventListener(
    "dragenter",
    (e) => {
      if (!isOurDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );

  document.addEventListener(
    "dragover",
    (e) => {
      if (!isOurDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";

      const target = findDropTarget(e.target);
      if (target) {
        setHighlight(target);
      } else {
        removeHighlight();
      }
    },
    true
  );

  document.addEventListener(
    "dragleave",
    (e) => {
      if (!isOurDrag(e)) return;
      e.stopPropagation();

      if (!currentHighlighted) return;
      if (
        !e.relatedTarget ||
        !currentHighlighted.contains(e.relatedTarget)
      ) {
        removeHighlight();
      }
    },
    true
  );

  document.addEventListener(
    "drop",
    (e) => {
      if (!isOurDrag(e)) return;

      e.preventDefault();
      e.stopPropagation();

      const pointTarget = document.elementFromPoint(e.clientX, e.clientY);
      const fallbackTarget =
        currentHighlighted &&
        document.documentElement.contains(currentHighlighted)
          ? currentHighlighted
          : null;
      const target =
        findDropTarget(e.target) ||
        findDropTarget(pointTarget) ||
        fallbackTarget;
      if (!target) {
        removeHighlight();
        return;
      }

      removeHighlight();

      const urls = getDraggedUrls(e);
      dropHandled = true;
      pendingImageUrls = null;

      if (!urls.length) return;

      handleDrop(target, urls).then(
        () => {
          flashSuccess(target);
          clearSelection();
        },
        (err) => {
          console.error("Car Finder: drop failed", err);
          flashError(target);
        }
      );
    },
    true
  );

  async function fetchImageAsFile(imageUrl, fallbackIndex) {
    const result = await chrome.runtime.sendMessage({
      action: "fetchImage",
      url: imageUrl,
    });

    if (result.error) {
      throw new Error("Image fetch failed: " + result.error);
    }

    const res = await fetch(result.dataUrl);
    const blob = await res.blob();
    const parsedName = imageUrl.split("/").pop().split("?")[0];
    const filename = parsedName || `car-image-${fallbackIndex + 1}.jpg`;
    return new File([blob], filename, { type: result.type || blob.type });
  }

  async function handleDrop(target, imageUrls) {
    const normalizedUrls = (Array.isArray(imageUrls) ? imageUrls : [imageUrls])
      .filter((url) => typeof url === "string" && url);
    const uniqueUrls = Array.from(new Set(normalizedUrls));
    if (!uniqueUrls.length) {
      throw new Error("No image URLs to upload");
    }

    const settledFiles = await Promise.allSettled(
      uniqueUrls.map((url, index) => fetchImageAsFile(url, index))
    );
    const files = settledFiles
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value);

    if (!files.length) {
      const firstError = settledFiles.find((result) => result.status === "rejected");
      throw firstError?.reason || new Error("Image fetch failed");
    }

    if (files.length < uniqueUrls.length) {
      console.warn(
        "Car Finder: some selected images failed to fetch",
        settledFiles
      );
    }

    function applyFilesToInput(input, nextFiles) {
      if (!input || input.disabled) return false;

      const dt = new DataTransfer();
      if (input.multiple && input.files?.length) {
        Array.from(input.files).forEach((existingFile) => dt.items.add(existingFile));
      }

      const filesToApply = input.multiple ? nextFiles : [nextFiles[0]];
      filesToApply.forEach((nextFile) => dt.items.add(nextFile));
      input.files = dt.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if (target.matches('input[type="file"]')) {
      applyFilesToInput(target, files);
      return;
    }

    const dt = new DataTransfer();
    files.forEach((file) => dt.items.add(file));
    const enterOverInit = { bubbles: true, cancelable: true, dataTransfer: dt };
    target.dispatchEvent(new DragEvent("dragenter", enterOverInit));
    target.dispatchEvent(new DragEvent("dragover", enterOverInit));
    const dropInit = { bubbles: true, cancelable: true, dataTransfer: dt };
    const dropWasNotCanceled = target.dispatchEvent(new DragEvent("drop", dropInit));

    files.forEach((file) => {
      target.dispatchEvent(
        new CustomEvent("fileAdded", {
          bubbles: true,
          detail: { file, files: dt.files },
        })
      );
    });
    target.dispatchEvent(
      new CustomEvent("filesAdded", {
        bubbles: true,
        detail: { file: files[0], files: dt.files },
      })
    );

    // Fallback for React/Next dropzones that rely on hidden <input type="file"> changes.
    if (dropWasNotCanceled) {
      const nearbyInputs = collectNearbyFileInputs(target);
      if (nearbyInputs.length) {
        applyFilesToInput(nearbyInputs[0], files);
      }
    }
  }

  function scanDropTargets() {
    const selectors = [
      'input[type="file"]',
      "[dropzone]",
      "[data-dropzone]",
      "[data-upload]",
      "[data-filedrop]",
      "[data-cf-has-drop-listener]",
      '[class*="drop"]',
      '[class*="upload"]',
      '[class*="dropzone"]',
      '[class*="file-drop"]',
      '[class*="droppable"]',
      '[class*="uploader"]',
      '[role="button"][aria-label*="upload" i]',
      '[role="button"][aria-label*="drop" i]',
    ];

    const found = new Set();
    selectors.forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => found.add(el));
      } catch (_) {}
    });

    console.group("Car Finder: detected drop targets");
    found.forEach((el) => {
      console.log(el, {
        tagName: el.tagName,
        classes: el.className,
        id: el.id,
        isFileInput: el.matches?.('input[type="file"]'),
        hasDropListener: el.hasAttribute("data-cf-has-drop-listener"),
      });
    });
    if (!found.size) console.log("(none detected)");
    console.groupEnd();

    return Array.from(found);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => scanDropTargets());
  } else {
    setTimeout(scanDropTargets, 500);
  }

  window.__carFinderScan = scanDropTargets;
}
