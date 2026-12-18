const DEFAULTS = { port: 9614, intercept: true, minSizeKB: 0, bubbleSize: "normal", bubbleScale: null };
const OLD_SIZES = { small: 85, normal: 100, large: 125 };

function saved() {
  const el = document.getElementById("saved");
  el.textContent = "Saved ✔";
  setTimeout(() => (el.textContent = ""), 1500);
}

async function init() {
  const opts = Object.assign({}, DEFAULTS, await chrome.storage.local.get(DEFAULTS));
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

  const normSite = (raw) => {
    const s = String(raw || "").trim().toLowerCase();
    if (!s) return "";
    try {
      const u = /^https?:\/\//i.test(s) ? new URL(s) : new URL("https://" + s);
      return u.hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      return s.replace(/^https?:\/\//i, "").split("/")[0].replace(/^www\./, "").trim();
    }
  };
  const bInput = document.getElementById("blockSiteInput");
  const bAdd = document.getElementById("blockSiteAdd");
  const bList = document.getElementById("blockedSitesList");
  const renderBlocked = (sites) => {
    const list = [...new Set((sites || []).map(normSite).filter(Boolean))];
    bList.replaceChildren();
    for (const h of list) {
      const pill = document.createElement("span");
      pill.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:#FEF2F2;border:1px solid #FECACA;font-size:12.5px";
      const txt = document.createElement("span");
      txt.textContent = h;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.style.cssText = "background:none;border:0;color:#DE3831;cursor:pointer;font-size:14px;padding:0;line-height:1";
      rm.addEventListener("click", () => {
        chrome.storage.local.get({ noButtonSites: [] }, ({ noButtonSites }) => {
          chrome.storage.local.set({ noButtonSites: (noButtonSites || []).filter((x) => normSite(x) !== h) }).then(saved);
        });
      });
      pill.append(txt, rm);
      bList.appendChild(pill);
    }
  };
  chrome.storage.local.get({ noButtonSites: [] }, ({ noButtonSites }) => renderBlocked(noButtonSites));
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.noButtonSites) renderBlocked(ch.noButtonSites.newValue || []);
  });
  const submit = () => {
    const h = normSite(bInput.value);
    if (!h) return;
    bInput.value = "";
    chrome.storage.local.get({ noButtonSites: [] }, ({ noButtonSites }) => {
      const list = [...new Set([...(noButtonSites || []).map(normSite).filter(Boolean), h])];
      chrome.storage.local.set({ noButtonSites: list.slice(-500) }).then(saved);
    });
  };
  bAdd.addEventListener("click", submit);
  bInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
}

init();
