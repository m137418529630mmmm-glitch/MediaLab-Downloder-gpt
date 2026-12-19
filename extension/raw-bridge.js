/* Adapter for actual raw media data; no key spoofing or entitlement changes. */
(() => {
  const http = value => {
    try { const u = new URL(typeof value === "string" ? value : value?.href); return /^https?:$/.test(u.protocol) ? u.href : ""; }
    catch { return ""; }
  };
  const optional = value => value && typeof value.isSome === "function" ? (value.isSome() ? value.value : null) : value;
  function requestFor(args, media, meta) {
    if (!args || !media || media.has_drm) return null;
    const strategy = String(args.strategy || "");
    // Formats that require the raw worker's exact track/segment selection,
    // embedded subtitles, conversion, or save-as semantics stay in that worker.
    if (args.save_as || /(?:mpd|audio_only|strip_audio)/i.test(strategy) || args.carry_get_params) return null;
    if (args.include_subtitles && optional(args.subtitles)) return null;
    if (!/^(?:http_audio_video_(?:one|two)_source(?:s)?(?:_jsfetch)?|m3u8_audio_video_(?:one|two)_source(?:s)?|youtube_audio_video_(?:one|two)_source(?:s)?)$/.test(strategy)) return null;
    const url = http(args.url);
    const audioUrl = args.url_audio ? http(args.url_audio) : null;
    if (!url || (args.url_audio && !audioUrl)) return null;
    // The desktop muxer handles MP4, MP3 and native files; don't mislabel a raw MKV.
    const ext = String(args.extension || "").toLowerCase();
    if (!/^(?:mp4|m4a|webm|mov|avi|mp3|aac|ogg|wav|flac|mkv)$/.test(ext)) return null;
    if (/m3u8|two_source/.test(strategy) && ext !== "mp4") return null;
    if (/m3u8.*two_source/.test(strategy)) return null; // preserve separate HLS tracks in the raw worker
    const referrer = http(optional(meta?.url)) || http(optional(media.initiator)) || undefined;
    const fileName = String(args.good_basename || "video").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 150) + "." + ext;
    let headers = [];
    if (args.headers && typeof args.headers.entries === "function") {
      headers = Array.from(args.headers.entries()).filter(([name]) => !/^(host|range|content-length|connection|transfer-encoding|accept-encoding)$/i.test(name));
    }
    return {url, audioUrl, referrer, fileName, headers: headers.length ? headers : undefined};
  }
  function videoCount(tab) {
    const map = tab?.media;
    if (!(map instanceof Map)) return 0;
    return [...map.values()].filter(m => !m.has_drm && (m.type === "m3u8" ? !/^(mp3|aac|m4a|ogg|wav)$/i.test(m.demuxer || "") :
      (Array.isArray(m.playlist) && m.playlist.some(q => q?.av?.video && !/^(mp3|aac|m4a|ogg|wav|flac)$/i.test(m.extension || ""))))).length;
  }
  globalThis.MediaLabRawBridge = { requestFor, videoCount };
  if (typeof module !== "undefined") module.exports = globalThis.MediaLabRawBridge;
})();
