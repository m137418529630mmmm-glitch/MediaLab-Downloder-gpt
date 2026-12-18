// MediaLab Downloader Unified Service Worker (MV3 ESM)
// 1. Loads original MediaLab Downloader core (YouTube stream parser + desktop app bridge + audio capture)
// 2. Loads embedded MediaLab media detection engine (HLS/DASH/video capture & muxer)
import "./yt-core.js";
import "./background.js";
import "./service/main.js";
