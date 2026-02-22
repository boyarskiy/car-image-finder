chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "fetchImage") {
    fetch(msg.url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          sendResponse({ dataUrl: reader.result, type: blob.type });
        reader.onerror = () =>
          sendResponse({ error: "Failed to read blob" });
        reader.readAsDataURL(blob);
      })
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__carFinderInjected === true,
    });

    if (result.result) {
      chrome.tabs.sendMessage(tab.id, { action: "togglePanel" });
    } else {
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ["content.css"],
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
    }
  } catch (err) {
    console.error("Car Image Finder: injection failed", err);
  }
});
