const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {requestFor,videoCount} = require("../raw-bridge.js");
const url = new URL("https://media.example/video.mp4");
const ref = new URL("https://media.example/player");
const args = {strategy:"http_audio_video_one_source",url, extension:"mp4",good_basename:"Video: 1",headers:new Headers({"referer":ref.href,"range":"bytes=0-99","accept":"video/mp4"})};
const media = {has_drm:false,initiator:{isSome:()=>true,value:ref}, type:"http_playlist"};
const meta = {url:{isSome:()=>true,value:ref},tab_id:8};
const direct = requestFor(args,media,meta);
assert.equal(direct.url,url.href);
assert.equal(direct.fileName,"Video_ 1.mp4");
assert.equal(direct.referrer,ref.href);
assert(!direct.headers.some(([x])=>x==="range"));
assert.equal(requestFor({...args,url:"javascript:alert(1)"},media,meta),null);
assert.equal(requestFor(args,{...media,has_drm:true},meta),null);
for(const patch of [{save_as:true},{carry_get_params:true},{strategy:"mpd_audio_video_one_source"},{strategy:"http_strip_audio_jsfetch"},{strategy:"m3u8_audio_video_two_sources",url_audio:"https://media.example/audio.m3u8"},{include_subtitles:true,subtitles:{isSome:()=>true,value:[]}}]){
  assert.equal(requestFor({...args,...patch},media,meta),null);
}
const separate=requestFor({...args,strategy:"http_audio_video_two_sources_jsfetch",url_audio:"https://media.example/audio.m4a"},media,meta);
assert.equal(separate.audioUrl,"https://media.example/audio.m4a");
assert.equal(videoCount({media:new Map([
  ["video",{type:"http_playlist",extension:"mp4",playlist:[{av:{video:url}},{av:{video:url}}]}],
  ["audio",{type:"http_playlist",extension:"mp3",playlist:[{av:{video:url}}]}],
  ["hls",{type:"m3u8",demuxer:"mp4"}],["drm",{type:"m3u8",has_drm:true}]
])}),2);
const base=path.resolve(__dirname,"..");
for (const name of ["manifest.json","manifest.firefox.json"]) {
  const manifest=JSON.parse(fs.readFileSync(path.join(base,name),"utf8"));
  assert.equal(manifest.version,"1.1.3");
  assert(!manifest.key,"do not copy the third-party extension identity");
  const assets=[...(manifest.background.scripts||[]),manifest.background.service_worker,manifest.action.default_popup,manifest.options_ui.page,...manifest.content_scripts.flatMap(x=>x.js),...Object.values(manifest.icons)].filter(Boolean);
  for(const asset of assets) assert(fs.existsSync(path.join(base,asset)),asset);
  assert(manifest.content_scripts.some(x=>x.js.includes("injected/vimeo.js")));
}
const entry=fs.readFileSync(path.join(base,"background-module.mjs"),"utf8");
for(const script of ["./yt-core.js","./raw-bridge.js","./background.js","./service/main.js"]) assert(entry.includes(script));
const raw=fs.readFileSync(path.join(base,"service/main.js"),"utf8");
assert(raw.includes("MediaLabDesktopBridge?.send(i,r,o)"));
assert(raw.includes("globalThis.MediaLabRaw ="));
assert(raw.includes('if(!j().agreed_with_tos)'));
assert(raw.includes("if(r.has_drm)"));
assert(fs.existsSync(path.join(base,"download_worker/libav-6.5.7.1-h264-aac-mp3.wasm.wasm")));
const shell=fs.readFileSync(path.join(base,"popup.html"),"utf8");
assert(shell.includes('src="content/popup.html"'));
const repair=fs.readFileSync(path.join(base,"../crates/app/src/browser.rs"),"utf8");
for(const dir of ["factory","download_worker","injected","service","bitmaps","content","_locales"]){
 for(const name of fs.readdirSync(path.join(base,dir))) assert(repair.includes("/extension/"+dir+"/"+name+'/')||repair.includes("/extension/"+dir+"/"+name+'"'),"missing repair file "+dir+"/"+name);
}
console.log("raw media integration: desktop handoff, protected/advanced routes, manifests, packaged assets and repair coverage passed");
