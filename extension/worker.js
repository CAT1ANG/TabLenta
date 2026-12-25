importScripts("video.js","library.js","collect.js");

const page = chrome.runtime.getURL("queue.html");
const local = chrome.storage.local;
const session = chrome.storage.session;

// Serialize changes from all sources, including first tab creation.
let tail = Promise.resolve();
function run(job) {
  const result = tail.then(job);
  tail = result.catch(error => console.warn("TabLenta", error.message));
  return result;
}

async function read() {
  return (await local.get({items: []})).items;
}

// A featured Vimeo carousel can expose just a link to the film. Ask Vimeo
// for public metadata outside the write queue. Never insert its embed HTML.
const lookingUp = new Set();
async function fillVimeo(item) {
  const id = item.id;
  if (Video.key(id) !== "vi" || (item.cover && item.title && item.duration) || lookingUp.has(id)) return;
  lookingUp.add(id);
  try {
    const endpoint = new URL("https://vimeo.com/api/oembed.json");
    endpoint.searchParams.set("url",Video.url({id}));
    endpoint.searchParams.set("width","640");
    const result = await fetch(endpoint,{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(5000)});
    if (!result.ok) return;
    const data = await result.json();
    if (String(data.video_id) !== id.slice(3)) return;
    await run(async () => {
      const items = await read();
      const current = items.find(row=>row.id===id);
      if (!current) return;
      current.title = Video.clean(data.title) || current.title;
      current.channel = Video.clean(data.author_name,100) || current.channel;
      current.cover = Video.cover(id,data.thumbnail_url) || current.cover;
      if (Number.isInteger(data.duration) && data.duration>0) {
        const seconds = data.duration;
        const h = Math.floor(seconds/3600);
        current.duration = (h ? h+":" : "") + String(Math.floor(seconds/60)%60).padStart(2,"0") + ":" + String(seconds%60).padStart(2,"0");
      }
      await local.set({items});
    });
  } catch { /* Offline or restricted videos retain the card from the page. */ }
  finally { lookingUp.delete(id); }
}

async function badge(items) {
  const n = items.filter(i=>!i.archived).length;
  await chrome.action.setBadgeBackgroundColor({color: "#2563eb"});
  await chrome.action.setBadgeText({text: n > 999 ? "999+" : n ? String(n) : ""});
  await chrome.action.setTitle({title: n ? "TabLenta · Открыть очередь · " + n : "TabLenta · Открыть очередь"});
}

async function save(items,other={}) {
  await local.set({...other,items});
  await badge(items);
}

async function remember(tabId) {
  await session.set({queueTab: tabId});
}

function isGrid(url) {
  return url?.split("#")[0] === page;
}

async function findQueue() {
  const {queueTab} = await session.get("queueTab");
  if (Number.isInteger(queueTab)) {
    const tab = await chrome.tabs.get(queueTab).catch(() => null);
    const url = tab?.pendingUrl || tab?.url;
    if (tab && (isGrid(url) || Video.parse(url))) return tab;
    await session.remove("queueTab");
  }
  // Edge can restore an extension page with a different tab ID after restart.
  const tabs = await chrome.tabs.query({url: page});
  if (tabs.length) await remember(tabs[0].id);
  return tabs[0];
}

async function showQueue(source, focus) {
  const tab = await findQueue();
  if (!tab) {
    const options = {url: page, active: focus};
    if (source?.windowId >= 0) options.windowId = source.windowId;
    if (source?.index >= 0) options.index = source.index + 1;
    const created = await chrome.tabs.create(options);
    await remember(created.id);
  } else if (focus) {
    await chrome.tabs.update(tab.id, {active: true});
    if (tab.windowId !== source?.windowId) await chrome.windows.update(tab.windowId, {focused: true});
    if (!isGrid(tab.pendingUrl || tab.url)) {
      // The panel asks for its tab status through this same serial queue.
      chrome.tabs.sendMessage(tab.id, {type: "expand"}).catch(() => {});
    }
  }
}

async function manage(msg) {
  const {items,folders,order} = await local.get({items:[],folders:[],order:"newest"});
  if (msg.type==="restoreBackup") {
    const data = Library.validate(msg.data);
    if (msg.replace===true) {
      await save(data.items,{folders:data.folders,order:data.order,...data.prefs});
    } else {
      const ids = new Set(items.map(i=>i.id));
      const incoming = data.items.filter(i=>!ids.has(i.id));
      await save([...items,...incoming],{folders:[...new Set([...folders,...data.folders])]});
    }
    await session.remove("removed");
    return {ok:true};
  }
  if (msg.type==="folder") {
    const old = msg.old;
    if (old && !folders.includes(old)) return;
    const name = msg.drop && old ? "" : Library.folderName(msg.name);
    if (name && folders.some(s=>s!==old && s.toLowerCase()===name.toLowerCase())) return {duplicate:true};
    if (old) {
      folders.splice(folders.indexOf(old),1,...(name?[name]:[]));
      for (const i of items) if (i.folder===old) i.folder=name;
    } else folders.push(name);
    await save(items,{folders});
    return {ok:true,name};
  }
  const item = items.find(i=>i.id===msg.id);
  if (!item) return;
  if (msg.type==="move") {
    const updated = Library.arrange(items,order,msg.id,msg.target);
    if (!updated) return;
    await save(updated,{order:"manual"});
    return {ok:true};
  }
  switch (msg.action) {
    case "pin":
      if (item.archived) return;
      item.pinned=!item.pinned;
      if (item.pinned && order==="manual") {
        items.splice(items.indexOf(item),1);
        items.unshift(item);
      }
      break;
    case "assign":
      if (msg.folder!=="" && !folders.includes(msg.folder)) return;
      item.folder=msg.folder;
      break;
    case "archive":
      item.archived=!item.archived;
      item.pinned=false;
      break;
    case "watched":
      item.watched=!item.watched;
      item.opened=item.watched;
      item.position=0;
      item.ranges=[];
      if (item.watched && (await local.get("autoArchive")).autoArchive) {
        item.archived=true;
        item.pinned=false;
      }
      break;
    default: return;
  }
  await save(items);
  return {ok:true,archived:item.archived};
}

async function handle(msg, sender, receivedAt) {
  const tab = sender.tab;
  if (!tab || sender.frameId !== 0) return;
  const grid = isGrid(sender.url);
  const source = Video.platform(sender.url);
  if (!grid && !source) return;
  if (grid && ["folder","edit","move","restoreBackup"].includes(msg.type)) return manage(msg);
  if (grid && msg.type==="openHome" && Object.hasOwn(Video.sites,msg.key)) {
    const url = Video.sites[msg.key].home;
    // Only reuse exact home pages. Never navigate away from a video or a search.
    const matches = (await chrome.tabs.query({url,windowType:"normal"}))
      .filter(t=>!t.incognito && (t.pendingUrl || t.url)===url);
    const home = matches.find(t=>t.windowId===tab.windowId) || matches[0];
    if (!home) {
      await chrome.tabs.create({url,windowId:tab.windowId,active:true});
    } else {
      await chrome.tabs.update(home.id,{active:true});
      if (home.windowId!==tab.windowId) await chrome.windows.update(home.windowId,{focused:true});
    }
    return {ok:true};
  }
  if (msg.type === "countTabs" && grid) {
    const videos = await videoTabs(tab);
    return {total:videos.length, pinned:videos.filter(({tab}) => tab.pinned).length};
  }
  if (msg.type==="previewCollect" && grid) return previewCollect(tab);
  if (msg.type==="collect" && grid) return collectVideos(tab,msg);
  if (msg.type === "add" && source) {
    const parsed = Video.parse(msg.href);
    if (!parsed || Video.key(parsed.id) !== source) return;
    const items = await read();
    const found = items.find(item => item.id === parsed.id);
    const duplicate = found && !found.archived;
    if (found) {
      found.archived=false;
      if (parsed.list) {
        found.list=parsed.list;
        delete found.index;
        if (parsed.index) found.index=parsed.index;
      }
    }
    const title = Video.clean(msg.title);
    const channel = Video.clean(msg.channel, 100);
    const duration = Video.clean(msg.duration, 12);
    const cover = Video.cover(parsed.id, msg.cover);
    if (found) {
      found.title ||= title;
      found.channel ||= channel;
      found.duration ||= duration;
      if (cover) found.cover = cover;
      found.addedAt = receivedAt;
    } else {
      items.unshift({...parsed, title, channel, duration, cover, addedAt:receivedAt, opened:false});
    }
    await save(items);
    void fillVimeo(found || items[0]);
    try { await showQueue(tab, false); }
    catch { return {saved: true, hidden: true}; }
    return {saved: true, duplicate: !!duplicate, count: items.filter(i=>!i.archived).length};
  }
  if (msg.type === "focus") {
    await showQueue(tab, true);
    return {ok: true};
  }
  if (msg.type === "register" && grid) {
    await remember(tab.id);
    return {ok: true};
  }
  const owner = (await session.get("queueTab")).queueTab === tab.id;
  if (msg.type === "status") return {owner};
  if (msg.type==="progress" && owner && source && Video.parse(sender.url)?.id===msg.id) {
    const {items,autoArchive}=await local.get({items:[],autoArchive:false});
    const item=items.find(i=>i.id===msg.id);
    const before={...item};
    if (!item || !Library.progress(item,msg,autoArchive)) return;
    if (JSON.stringify(before)!==JSON.stringify(item)) {
      if (!before.archived && item.archived) await save(items);
      else await local.set({items});
    }
    return {ok:true,watched:!!item.watched,moved:!before.archived && !!item.archived};
  }
  if (!grid && !owner) return;
  if (msg.type === "grid" && owner) {
    await chrome.tabs.update(tab.id, {url: page});
    return {ok: true};
  }
  if (msg.type === "undo") {
    const {removed} = await session.get("removed");
    if (!removed || removed.token !== msg.token) return {ok: false};
    const items = await read();
    if (!items.some(item => item.id === removed.item.id)) {
      const {folders}=await local.get({folders:[]});
      if (!folders.includes(removed.item.folder)) removed.item.folder="";
      items.splice(removed.index, 0, removed.item);
      await save(items);
    }
    await session.remove("removed");
    return {ok: true};
  }
  if (!Video.validId(msg.id)) return;
  const items = await read();
  const index = items.findIndex(item => item.id === msg.id);
  if (index === -1) return {ok: false};
  if (msg.type === "play") {
    const item = items[index];
    await remember(tab.id);
    item.opened = true;
    if (msg.restart) {item.position=0;item.t="";}
    await save(items);
    const resume = Video.resume(item);
    const t = msg.restart ? "0s" : resume ? resume+"s" : item.watched ? "" : item.t;
    await chrome.tabs.update(tab.id, {url: Video.url({...item,t})});
    return {ok: true};
  }
  if (msg.type === "remove") {
    const [item] = items.splice(index, 1);
    const token = crypto.randomUUID();
    await session.set({removed: {item, index, token}});
    await save(items);
    return {ok: true, token};
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const receivedAt = Date.now();
  run(() => handle(msg, sender, receivedAt)).then(value => reply(value || {ok:false}), () => reply({error:true}));
  return true;
});
chrome.action.onClicked.addListener(tab => run(() => showQueue(tab, true)));
chrome.tabs.onRemoved.addListener(id => run(async () => {
  if ((await session.get("queueTab")).queueTab === id) await session.remove("queueTab");
}));
chrome.runtime.onStartup.addListener(() => run(async () => badge(await read())));
chrome.runtime.onInstalled.addListener(() => run(async () => badge(await read())));
