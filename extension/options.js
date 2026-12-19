const DEFAULTS = { port: 9614, intercept: true, minSizeKB: 0, bubbleSize: "normal", bubbleScale: null };
const OLD_SIZES = { small: 85, normal: 100, large: 125 };

function saved() {
  const el = document.getElementById("saved");
  el.textContent = "Saved ✔";
  setTimeout(() => (el.textContent = ""), 1500);
}

async function init() {
  const opts = Object.assign({}, DEFAULTS, await chrome.storage.local.get(DEFAULTS));
  const sites = document.getElementById("noButtonSites");
  const record = await chrome.storage.local.get({ noButtonSites: [] });
  sites.value = record.noButtonSites.join("\n");
  document.getElementById("saveSites").addEventListener("click", async () => {
    const result = [];
    for (const raw of sites.value.split(/[\n,]+/)) {
      const value = raw.trim(); if (!value) continue;
      try {
        const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
        if (url.hostname && !url.username && !url.password) result.push(url.hostname.toLowerCase());
      } catch { document.getElementById("saved").textContent = "Invalid site: " + value; return; }
    }
    const noButtonSites = [...new Set(result)].slice(0, 500);
    await chrome.storage.local.set({ noButtonSites });
    sites.value = noButtonSites.join("\n"); saved();
  });
  const intercept = document.getElementById("intercept");
  const minSize = document.getElementById("minSize");
  const port = document.getElementById("port");
  intercept.checked = opts.intercept;
  minSize.value = opts.minSizeKB;
  port.value = opts.port;
  const scale = document.getElementById("bubbleScale");
  const scaleText = document.getElementById("bubbleScaleText");
  const pct = opts.bubbleScale != null ? Math.round(opts.bubbleScale * 100) : OLD_SIZES[opts.bubbleSize] || 100;
  scale.value = String(pct);
  scaleText.textContent = `${pct}%`;
  scale.addEventListener("input", () => {
    scaleText.textContent = `${scale.value}%`;
    chrome.storage.local.set({ bubbleScale: Number(scale.value) / 100 });
  });
  scale.addEventListener("change", saved);
  intercept.addEventListener("change", () => chrome.storage.local.set({ intercept: intercept.checked }).then(saved));
  minSize.addEventListener("change", () =>
    chrome.storage.local.set({ minSizeKB: Math.max(0, Number(minSize.value) || 0) }).then(saved)
  );
  port.addEventListener("change", () => {
    const p = Number(port.value);
    if (p >= 1024 && p <= 65535) chrome.storage.local.set({ port: p }).then(saved);
  });
}

init();
