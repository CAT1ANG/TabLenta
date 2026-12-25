// Runs in an isolated world, including on pages opened before installation.
function playerDetails(expectedUrl) {
  if (location.href !== expectedUrl) return null;
  if (!location.hostname.endsWith("youtube.com")) {
    const meta = name => document.querySelector('meta[property="'+name+'"]')?.content || "";
    const player = [...document.querySelectorAll("video")].filter(v=>!v.closest("a") && v.clientWidth>200).sort((a,b)=>b.clientWidth-a.clientWidth)[0];
    const length=player?.duration;
    const valid=Number.isFinite(length) && length>0 && !location.pathname.includes("/live/") && !player.closest('.ad-showing,[data-ad-playing="true"]');
    const seconds=valid ? Math.ceil(length) : 0;
    const position=valid && player.currentTime>4 && player.currentTime<length-3 ? Math.floor(player.currentTime) : 0;
    return {position,duration:seconds ? Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0") : "",cover:meta("og:image:secure_url") || meta("og:image") || player?.poster || "",
      channel:document.querySelector('meta[name="author"]')?.content || "", title:meta("og:title")};
  }
  const player = document.querySelector("#movie_player");
  const video = player?.querySelector("video.html5-main-video");
  const regular = video && !player.matches(".ad-showing,.ad-interrupting,.ytp-live") &&
    Number.isFinite(video.duration) && !location.pathname.startsWith("/shorts/");
  const position = regular && video.currentTime >= 5 && video.currentTime < video.duration - 3
    ? Math.floor(video.currentTime) : 0;
  const text = selector => document.querySelector(selector)?.textContent?.trim() || "";
  return {
    channel: text("ytd-watch-metadata #owner ytd-channel-name a, #upload-info #channel-name a"),
    duration: regular ? text("#movie_player .ytp-time-duration") : "",
    position
  };
}

async function metadata(tab) {
  // Sleeping tabs already have a URL and title. Do not wake them up.
  if (tab.discarded || tab.frozen || tab.status !== "complete") return {};
  let timeout;
  try {
    const result = await Promise.race([
      chrome.scripting.executeScript({
        target: {tabId:tab.id}, func:playerDetails, args:[tab.url]
      }),
      new Promise(resolve => { timeout = setTimeout(resolve, 1000); })
    ]);
    return result?.[0]?.result || {};
  } catch {
    return {};
  } finally {
    clearTimeout(timeout);
  }
}

function tabTitle(tab) {
  const title = Video.clean(tab.title).replace(/^\(\d+\)\s*/, "")
    .replace(/(?:\s+[-–—|]\s+(?:YouTube|VK Видео|ВКонтакте|RUTUBE|Vimeo)| on Vimeo)$/i, "");
  return /^(?:YouTube|VK Видео|ВКонтакте|RUTUBE|Vimeo|https?:\/\/.*)$/i.test(title) ? "" : title;
}

async function videoTabs(source) {
  const tabs = await chrome.tabs.query({url:chrome.runtime.getManifest().content_scripts.flatMap(s => s.matches)});
  const candidates = [];
  for (const tab of tabs) {
    if (tab.id === source.id || tab.incognito !== source.incognito || tab.pendingUrl) continue;
    const video = Video.parse(tab.url);
    if (video) candidates.push({tab, video});
  }
  return candidates;
}

function hasPlayback() {
  return Array.from(document.querySelectorAll("video,audio")).some(v=>!v.paused && !v.ended);
}
async function playing(tab) {
  if (tab.audible) return true;
  if (tab.discarded || tab.frozen) return false;
  if (tab.status !== "complete") return true;
  let timer;
  try {
    const [answer] = await Promise.race([
      chrome.scripting.executeScript({target:{tabId:tab.id},func:hasPlayback}),
      new Promise(resolve=>{timer=setTimeout(()=>resolve([]),900);})
    ]);
    return answer?.result!==false;
  } catch {return true;}
  finally {clearTimeout(timer);}
}

async function previewCollect(source) {
  const candidates=await videoTabs(source);
  const rows=[];
  for (let i=0;i<candidates.length;i+=12) {
    rows.push(...await Promise.all(candidates.slice(i,i+12).map(async ({tab})=>({
      id:tab.id,url:tab.url,pinned:tab.pinned,playing:await playing(tab)
    }))));
  }
  return {ok:true,rows};
}

async function collectVideos(source,options) {
  // Only process tabs present in the confirmation dialog. Never include a new
  // tab or a changed URL just because the user confirmed an earlier list.
  if (!Array.isArray(options.rows)) return {ok:false};
  const approved=new Map(options.rows.map(row=>[row.id,row]));
  const candidates=(await videoTabs(source)).filter(({tab})=>{
    const row=approved.get(tab.id);
    return row && row.url===tab.url && (!tab.pinned || row.pinned) && (!tab.audible || row.playing);
  });
  if (!candidates.length) return {ok:true, total:0};

  const items = await read();
  const addedAt = Date.now();
  const byId = new Map(items.map(item => [item.id, item]));
  const added = [];
  const accepted = [];
  // Keep the browser's tab order and limit simultaneous work on large sessions.
  for (let i = 0; i < candidates.length; i += 12) {
    const group = candidates.slice(i, i + 12);
    const details = await Promise.all(group.map(async ({tab}) => !approved.get(tab.id).playing && await playing(tab) ? null : metadata(tab)));
    group.forEach(({tab, video}, index) => {
      const data = details[index];
      if (!data) return;
      accepted.push({tab,video});
      let item = byId.get(video.id);
      if (!item) {
        item = {...video, title:"", channel:"", duration:"", opened:false, addedAt};
        added.push(item);
        byId.set(item.id, item);
      }
      item.archived = false;
      item.title ||= tabTitle(tab) || Video.clean(data.title);
      item.cover = Video.cover(item.id, data.cover) || item.cover || "";
      item.channel ||= Video.clean(data.channel, 100);
      item.duration ||= Video.clean(data.duration, 12);
      item.t ||= video.t;
      if (video.list && !item.list) {
        item.list=video.list;
        if (video.index) item.index=video.index;
      }
      if (data.position > (item.position || 0)) {
        item.t = data.position + "s";
        item.position = data.position;
        item.opened = true;
      }
    });
  }

  // A failed write or read-back must never close a tab.
  if (!accepted.length) return {ok:true,total:approved.size,added:0,closed:0,reopen:[]};
  const merged = [...added, ...items];
  await save(merged);
  const stored = new Map((await read()).map(item => [item.id, item]));
  if (!merged.every(item => {
    const saved=stored.get(item.id);
    return saved && ["t","position","list","index","archived"].every(key=>saved[key]===item[key]);
  })) return {ok:false};
  for (const item of added) void fillVimeo(item);

  const reopen = [];
  for (const {tab,video} of accepted) {
    try {
      // A user may have navigated to a different page while the queue was saved.
      const row=approved.get(tab.id);
      const saved=stored.get(video.id);
      if (video.list && (saved.list!==video.list || saved.index!==video.index)) continue;
      if (!row.playing && await playing(tab)) continue;
      const current = await chrome.tabs.get(tab.id);
      if ((current.pinned && !row.pinned) || (current.audible && !row.playing)) continue;
      if (current.url !== tab.url || current.pendingUrl || current.incognito !== source.incognito) continue;
      await chrome.tabs.remove(tab.id);
      reopen.push({url:tab.url, windowId:tab.windowId, index:tab.index, pinned:tab.pinned});
    } catch {
      // A tab may already be gone, or Edge may have refused to close it.
    }
  }
  return {ok:true, total:approved.size, added:added.length, closed:reopen.length, reopen};
}
