(() => {
  const isEmbedded = (() => {
    try { return window.self !== window.top; } catch { return true; }
  })();
  if (isEmbedded) {
    document.documentElement.classList.add("ml-embedded");
  }

  const AUDIO_EXTS = new Set(["mp3", "m4a", "wav", "ogg", "oga", "aac", "opus", "flac", "weba", "wma", "aiff"]);
  let activeFilter = "all";
  let currentAudio = null;
  let currentBtn = null;
  let lastPostedSig = "";

  function stopCurrentAudio() {
    if (currentAudio) {
      try { currentAudio.pause(); } catch {}
      currentAudio = null;
    }
    if (currentBtn) {
      currentBtn.dataset.playing = "0";
      currentBtn.innerHTML = playSvg() + "<span>استماع</span>";
      currentBtn = null;
    }
  }

  function playSvg() {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5v11l9-5.5-9-5.5z"/></svg>';
  }
  function pauseSvg() {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M3.5 2.5h3v11h-3zm6 0h3v11h-3z"/></svg>';
  }

  function getMediaKind(el) {
    try {
      const st = el.state;
      if (st && st.media) {
        const m = st.media;
        if (m.is_audio_only === true) return "audio";
        if (typeof m.mime_type === "string" && m.mime_type.toLowerCase().startsWith("audio/")) return "audio";
      }
      const disc = el.shadowRoot && el.shadowRoot.querySelector("com-media-discovered");
      if (disc && disc.shadowRoot) {
        const extEl = disc.shadowRoot.getElementById("span_extension");
        const ext = (extEl && extEl.textContent || "").trim().toLowerCase();
        if (AUDIO_EXTS.has(ext)) return "audio";
        const tagsEl = disc.shadowRoot.getElementById("media_tags");
        if (tagsEl && tagsEl.shadowRoot) {
          const txt = (tagsEl.shadowRoot.textContent || "").toLowerCase();
          if (txt.includes("audio") && !txt.includes("video")) return "audio";
        }
      }
    } catch {}
    return "video";
  }

  function getAudioStreamUrl(el) {
    try {
      const st = el.state;
      if (!st || !st.media) return null;
      const m = st.media;
      if (m.url && typeof m.url === "string") return m.url;
      if (m.url && m.url.href) return m.url.href;
      if (m.media_url && typeof m.media_url === "string") return m.media_url;
      if (m.media_url && m.media_url.href) return m.media_url.href;
      if (m.entries && Array.isArray(m.entries) && m.entries.length > 0) {
        const e0 = m.entries[0];
        if (e0 && e0.url) return typeof e0.url === "string" ? e0.url : e0.url.href;
      }
    } catch {}
    return null;
  }

  function ensureAudioPreviewButton(el, kind) {
    try {
      const disc = el.shadowRoot && el.shadowRoot.querySelector("com-media-discovered");
      if (!disc || !disc.shadowRoot) return;
      const hbox = disc.shadowRoot.querySelector(".media_hbox");
      if (!hbox) return;
      let btn = disc.shadowRoot.getElementById("ml-audio-preview-btn");
      if (kind !== "audio") {
        if (btn) btn.remove();
        return;
      }
      const streamUrl = getAudioStreamUrl(el);
      if (!streamUrl) return;
      if (!btn) {
        btn = document.createElement("button");
        btn.id = "ml-audio-preview-btn";
        btn.type = "button";
        btn.title = "معاينة الصوت";
        btn.style.cssText = [
          "display:inline-flex",
          "align-items:center",
          "gap:4px",
          "padding:4px 9px",
          "border-radius:6px",
          "border:1px solid #FECACA",
          "background:#FEF2F2",
          "color:#DE3831",
          "font-size:11px",
          "font-weight:600",
          "cursor:pointer",
          "margin-inline-end:6px",
          "flex-shrink:0"
        ].join(";");
        btn.innerHTML = playSvg() + "<span>استماع</span>";
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          if (currentBtn === btn && currentAudio) {
            stopCurrentAudio();
            return;
          }
          stopCurrentAudio();
          const audio = new Audio(streamUrl);
          currentAudio = audio;
          currentBtn = btn;
          btn.dataset.playing = "1";
          btn.innerHTML = pauseSvg() + "<span>إيقاف</span>";
          audio.addEventListener("ended", stopCurrentAudio);
          audio.addEventListener("error", stopCurrentAudio);
          audio.play().catch(stopCurrentAudio);
        });
        hbox.insertBefore(btn, hbox.firstChild);
      }
    } catch {}
  }

  function notifyParent(count) {
    if (!isEmbedded) return;
    try {
      const desiredHeight = count === 0 ? 220 : Math.min(370, Math.max(240, 86 + count * 92));
      const sig = count + ":" + desiredHeight;
      if (sig === lastPostedSig) return;
      lastPostedSig = sig;
      window.parent.postMessage({ type: "ml-vdh-state", count, height: desiredHeight }, "*");
    } catch {}
  }

  function attachTabs(mainEl) {
    const sr = mainEl.shadowRoot;
    if (!sr) return;
    const mediaBox = sr.getElementById("media");
    if (!mediaBox) return;
    if (sr.getElementById("ml-filter-bar")) return;

    const style = document.createElement("style");
    style.textContent = `
      #ml-filter-bar {
        display: none;
        align-items: center;
        gap: 6px;
        padding: 6px 8px 2px 8px;
        user-select: none;
      }
      #ml-filter-bar.has-items {
        display: flex;
      }
      .ml-tab-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid light-dark(#E2E8F0, #2A2F3A);
        background: light-dark(#FFFFFF, #1A1D24);
        color: light-dark(#475569, #CBD5E1);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .ml-tab-btn:hover {
        border-color: #DE3831;
        color: #DE3831;
      }
      .ml-tab-btn.active {
        background: #DE3831;
        border-color: #DE3831;
        color: #FFFFFF;
      }
      .ml-tab-count {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.22);
      }
      .ml-tab-btn.active .ml-tab-count {
        background: rgba(255, 255, 255, 0.25);
        color: #FFFFFF;
      }
      com-media.ml-hidden-by-filter {
        display: none !important;
      }
    `;
    sr.appendChild(style);

    const bar = document.createElement("div");
    bar.id = "ml-filter-bar";
    bar.innerHTML = `
      <button type="button" class="ml-tab-btn active" data-filter="all">الكل <span class="ml-tab-count" id="ml-cnt-all">0</span></button>
      <button type="button" class="ml-tab-btn" data-filter="video">فيديو <span class="ml-tab-count" id="ml-cnt-video">0</span></button>
      <button type="button" class="ml-tab-btn" data-filter="audio">صوت <span class="ml-tab-count" id="ml-cnt-audio">0</span></button>
    `;
    mediaBox.parentNode.insertBefore(bar, mediaBox);

    function applyFilter() {
      const items = Array.from(mediaBox.querySelectorAll("com-media"));
      let vCount = 0;
      let aCount = 0;
      for (const item of items) {
        const kind = getMediaKind(item);
        if (kind === "audio") aCount++;
        else vCount++;
        ensureAudioPreviewButton(item, kind);
        const show = isEmbedded || activeFilter === "all" || activeFilter === kind;
        item.classList.toggle("ml-hidden-by-filter", !show);
      }
      const total = vCount + aCount;
      bar.classList.toggle("has-items", !isEmbedded && total > 0);
      const cAll = bar.querySelector("#ml-cnt-all");
      const cVid = bar.querySelector("#ml-cnt-video");
      const cAud = bar.querySelector("#ml-cnt-audio");
      if (cAll) cAll.textContent = String(total);
      if (cVid) cVid.textContent = String(vCount);
      if (cAud) cAud.textContent = String(aCount);
      notifyParent(total);
    }

    bar.addEventListener("click", (e) => {
      const btn = e.target.closest(".ml-tab-btn");
      if (!btn) return;
      activeFilter = btn.dataset.filter || "all";
      bar.querySelectorAll(".ml-tab-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      applyFilter();
    });

    const mo = new MutationObserver(() => {
      requestAnimationFrame(applyFilter);
    });
    mo.observe(mediaBox, { childList: true, subtree: false });
    setInterval(applyFilter, 2000);
    applyFilter();
  }

  function attachReloadButton() {
    const tb = document.getElementById("toolbar");
    if (tb && tb.shadowRoot) {
      const btn = tb.shadowRoot.getElementById("ml-button-reload");
      if (btn && !btn.dataset.mlBound) {
        btn.dataset.mlBound = "1";
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            (typeof chrome !== "undefined" ? chrome : browser).runtime.reload();
          } catch (err) {
            window.location.reload();
          }
        });
      }
    } else {
      setTimeout(attachReloadButton, 150);
    }
  }

  function init() {
    attachReloadButton();
    const mainEl = document.getElementById("main");
    if (mainEl && mainEl.shadowRoot) {
      attachTabs(mainEl);
    } else {
      setTimeout(init, 150);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
