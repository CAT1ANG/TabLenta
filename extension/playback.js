"use strict";
const Playback = (() => {
  let id, player, lastSent=0, lastState="", timer, frame, sample, spans=[], requested, completed;
  const origin = "https://player.vimeo.com";
  function current() {
    return id && chrome.runtime?.id && Video.parse(location.href)?.id===id;
  }
  async function record(length,position,ranges,ended,force) {
    if (!current() || !Number.isFinite(length) || length<1 || !Number.isFinite(position)) return;
    if (!force && Date.now()-lastSent<8000) {
      if (completed || position<length*.9) return;
      if (ranges.reduce((total,[a,b])=>total+b-a,0)<length*.9 && Date.now()-lastSent<3000) return;
    }
    const state=JSON.stringify([id,Math.floor(position),Math.ceil(length),ended,ranges.length]);
    if (state===lastState) return;
    lastSent=Date.now();
    lastState=state;
    try {
      const result=await chrome.runtime.sendMessage({type:"progress",id,length,position,ranges,ended});
      completed=!!result?.watched;
      if (result?.moved) window.dispatchEvent(new Event("tablenta-archived"));
      if (!result?.ok) lastState="";
    } catch {lastState="";}
  }
  function valid(v) {
    if (!v || !v.isConnected || !Number.isFinite(v.duration) || v.duration<1 ||
        v.closest('a,#inline-preview-player,.ad-showing,.ad-interrupting,.ytp-live,[data-ad-playing="true"],[class*="ad-player"]')) return false;
    if (Video.key(id)==="yt") {
      const watch=v.closest("ytd-watch-flexy[video-id]");
      if (watch && watch.getAttribute("video-id")!==id) return false;
      return !!v.closest("#movie_player,#player,.html5-video-player") || v.matches(".html5-main-video");
    }
    return v.clientWidth>=200 && v.clientHeight>=100;
  }
  function capture(v,force) {
    if (!current() || !valid(v) || v.seeking) return;
    if (v!==player) {
      if (valid(player) && !player.paused && player.clientWidth>=v.clientWidth) return;
      player=v;
    }
    if (requested!=null && v.readyState>=1) {
      const seek=requested;
      requested=null;
      if (seek<v.duration && Math.abs(v.currentTime-seek)>2) {
        try {v.currentTime=seek;} catch {}
        return;
      }
    }
    if (!force && Date.now()-lastSent<8000 && (completed || v.currentTime<v.duration*.9)) return;
    const played=v.played;
    if (!played.length) return;
    const ranges=[];
    for(let i=Math.max(0,played.length-1024);i<played.length;i++) ranges.push([played.start(i),played.end(i)]);
    return record(v.duration,v.currentTime,ranges,v.ended,force);
  }
  // Embedded Vimeo exposes events via its player frame. Only listen to the
  // matching film and origin. Discontinuous time changes are seeks.
  function connectFrame() {
    if (!current() || player) return;
    const target=[...document.querySelectorAll('iframe[src]')].find(el=>{
      try {
        const url=new URL(el.src);
        return url.origin===origin && url.pathname==="/video/"+id.slice(3);
      } catch { return false; }
    });
    if (!target || !target.contentWindow) return;
    if (frame===target.contentWindow && sample && performance.now()-sample.now<30000) return;
    frame=target.contentWindow;
    for (const value of ["timeupdate","pause","ended","seeking"]) {
      frame.postMessage({method:"addEventListener",value},origin);
    }
  }
  if (Video.platform(location.href)==="vi") window.addEventListener("message",e=>{
    if (!frame || e.origin!==origin || e.source!==frame || !current()) return;
    let msg=e.data;
    if (typeof msg==="string") { try {msg=JSON.parse(msg);} catch {return;} }
    if (msg?.event==="seeking") {sample=null;return;}
    if (!["timeupdate","pause","ended"].includes(msg?.event)) return;
    const {seconds,duration}=msg.data||{};
    if (!Number.isFinite(seconds) || !Number.isFinite(duration) || seconds<0 || seconds>duration) return;
    const now=performance.now();
    if (sample && seconds>sample.seconds && seconds-sample.seconds<Math.min(3,(now-sample.now)/400+.3)) {
      const last=spans.at(-1);
      if (last && last[1]===sample.seconds) last[1]=seconds;
      else spans.push([sample.seconds,seconds]);
      if (spans.length>1024) spans.shift();
    }
    sample={seconds,now,duration};
    if (spans.length) void record(duration,seconds,spans,msg.event==="ended",msg.event!=="timeupdate");
  });
  function attach(item) {
    if (item?.id===id) return;
    clearInterval(timer);
    player=frame=sample=null;
    spans=[];lastState="";lastSent=0;
    completed=!!item?.watched;
    id=item?.id;
    if (!id || item.kind==="live/video") { id=null;return; }
    const t=Video.parse(location.href)?.t;
    requested=t && /^\d+s?$/.test(t) ? parseInt(t,10) : null;
    if (Video.key(id)==="vi") {
      connectFrame();
      timer=setInterval(connectFrame,1600);
    }
  }
  async function flush() {
    if (frame && sample && spans.length) return record(sample.duration,sample.seconds,spans,false,true);
    return capture(player,true);
  }
  for (const event of ["playing","timeupdate","pause","ended","seeked"]) {
    document.addEventListener(event,e=>{
      if (id && e.target instanceof HTMLVideoElement) void capture(e.target,event!=="timeupdate");
    },true);
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden) void flush();});
  window.addEventListener("pagehide",()=>{void flush();attach(null);});
  return {attach,flush};
})();
