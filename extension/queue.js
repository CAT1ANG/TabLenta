"use strict";
const $ = selector => document.querySelector(selector);
const videos = $("#videos");
const search = $('#find input');
const toast = $("#toast");
const message = data => chrome.runtime.sendMessage(data);
let items = [];
let filter = "all", folders = [], archived=false, matches=[], dragging="";
const collection=$("#collection"), budget=$("#budget");
function folderOptions(select,value,all) {
  const names = folders.map(name=>new Option(name,"f:"+name));
  select.replaceChildren(...(all?[new Option("Все коллекции","all")]:[]),new Option("Без коллекции","none"),...names);
  select.value = value==="none" || names.some(n=>n.value===value) ? value : all?"all":"none";
}
const order = $("#order");
const platform = $("#platform");
let selectedSite = sessionStorage.getItem("platform") || "all";
function setPlatform(value) {
  selectedSite = value;
  sessionStorage.setItem("platform",value);
}
function updatePlatforms(pool) {
  const counts = new Map();
  for (const item of pool) {
    const key = Video.key(item.id);
    counts.set(key,(counts.get(key) || 0)+1);
  }
  if (selectedSite !== "all" && !counts.has(selectedSite)) setPlatform("all");
  const options = [new Option("Все площадки","all")];
  for (const [key,site] of Object.entries(Video.sites)) {
    if (counts.has(key)) options.push(new Option(site.name + " · " + counts.get(key),key));
  }
  platform.replaceChildren(...options);
  platform.value = selectedSite;
}
const timestamp = new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
const fullTime = new Intl.DateTimeFormat("ru-RU",{dateStyle:"long",timeStyle:"medium"});
function homes() {
  const sources = new Set(items.map(item=>Video.key(item.id)));
  const target = items.length ? $("#homes") : $("#starting");
  const inactive = items.length ? $("#starting") : $("#homes");
  inactive.replaceChildren();
  const links = [];
  for (const [key,site] of Object.entries(Video.sites)) {
    if (items.length && !sources.has(key)) continue;
    const link = document.createElement("a");
    link.href = site.home;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = "Открыть главную страницу " + site.name;
    link.onclick = async e => {
      if (e.button || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      const result = await message({type:"openHome",key}).catch(()=>null);
      if (!result?.ok) notice("Не удалось открыть " + site.name);
    };
    link.dataset.site = key;
    link.textContent = site.name;
    links.push(link);
  }
  target.replaceChildren(...links);
}
let toastTimer;

function notice(text, token, reopen) {
  clearTimeout(toastTimer);
  toast.hidden = false;
  toast.querySelector("span").textContent = text;
  const undo = toast.querySelector("button");
  undo.hidden = !token && !reopen?.length;
  undo.textContent = reopen?.length ? "Вернуть вкладки" : "Отменить";
  undo.onclick = async () => {
    toast.hidden = true;
    if (reopen?.length) {
      clearTimeout(toastTimer);
      undo.onclick = null;
      let restored = 0;
      for (const tab of reopen) {
        if (!Video.parse(tab.url)) continue;
        try {
          await chrome.tabs.create({...tab, active:false});
        } catch {
          // Closing the last video in a window may have closed the window, too.
          try { await chrome.tabs.create({url:tab.url, pinned:tab.pinned, active:false}); }
          catch { continue; }
        }
        restored++;
      }
      notice("Восстановлено вкладок: " + restored + " из " + reopen.length + ". Видео остались в очереди.");
      return;
    }
    const result = await message({type:"undo", token});
    if (!result?.ok) notice("Не удалось вернуть видео");
  };
  toastTimer = setTimeout(() => { toast.hidden = true; undo.onclick = null; }, reopen?.length ? 20000 : 6000);
}

function card(item) {
  const node = $("#card").content.firstElementChild.cloneNode(true);
  const img = node.querySelector("img");
  const fallback = () => {
    img.hidden = true;
    img.parentElement.classList.add("failed");
  };
  img.onerror = fallback;
  const src = Video.thumbnail(item);
  if (src) img.src = src;
  else fallback();
  node.dataset.site = Video.key(item.id);
  node.dataset.id = item.id;
  node.querySelector("img").draggable=false;
  node.draggable=!item.archived;
  node.querySelector(".pinMark").hidden=!item.pinned;
  const tag=node.querySelector(".tag");
  tag.hidden=!item.folder;
  tag.textContent=item.folder||"";
  node.querySelector(".more").onclick=()=>showActions(item);
  const progress=node.querySelector(".progress");
  const length=Video.seconds(item.duration);
  progress.hidden=!item.watched && !(item.position && length);
  progress.firstChild.style.width=(item.watched ? 100 : Math.min(100,100*(item.position||0)/(length||1)))+"%";
  node.querySelector(".service").textContent = Video.site(item.id).name;
  if (Number.isFinite(item.addedAt)) {
    const date = new Date(item.addedAt);
    const time = node.querySelector("time");
    time.hidden = false;
    time.dateTime = date.toISOString();
    time.textContent = timestamp.format(date);
    time.title = "Добавлено " + fullTime.format(date);
  }
  const duration = node.querySelector(".duration");
  duration.textContent = item.duration;
  duration.hidden = !item.duration;
  const title = Video.label(item);
  node.querySelector("b").textContent = title;
  node.querySelector(".channel").textContent = item.channel;
  const opened=node.querySelector(".opened");
  const resume=Video.resume(item);
  opened.hidden=!item.opened && !resume && !item.watched;
  opened.textContent=item.watched ? "Просмотрено" : resume ? "С "+Video.clock(resume) : "Открыто";
  const play = node.querySelector(".play");
  play.title = (resume ? "Продолжить с "+Video.clock(resume)+" · " : "")+title;
  play.onkeydown=e=>{
    if (!item.archived && e.altKey && ["ArrowUp","ArrowDown"].includes(e.key)) {
      e.preventDefault();
      const target=matches[matches.indexOf(item)+(e.key==="ArrowUp"?-1:1)];
      if (target) move(item.id,target.id,true);
    }
  };
  play.onclick = async () => {
    const result = await message({type:"play", id:item.id});
    if (!result?.ok) notice("Не удалось открыть видео");
  };
  const remove = node.querySelector(".remove");
  remove.title = item.archived ? "Удалить из архива" : "Убрать из очереди";
  remove.setAttribute("aria-label", remove.title+" — "+title);
  remove.onclick = async () => {
    const result = await message({type:"remove", id:item.id});
    if (result?.ok) notice("Видео убрано", result.token);
  };
  return node;
}

function render() {
  const pool=items.filter(i=>!!i.archived===archived);
  const n=items.length;
  const inQueue=items.filter(i=>!i.archived).length;
  if (!n) { search.value="";filter="all";archived=false;budget.value="0"; }
  updatePlatforms(pool);
  folderOptions(collection,collection.value,true);
  const q=search.value.trim().toLowerCase();
  const limit=Number(budget.value)*60;
  const candidates=Video.ordered(pool,order.value).filter(i =>
    (selectedSite==="all" || Video.key(i.id)===selectedSite) &&
    (collection.value==="all" || collection.value===(i.folder ? "f:"+i.folder : "none")) &&
    (filter==="all" || !!i.opened===(filter==="opened")) &&
    (!q || (Video.label(i)+" "+i.channel+" "+Video.site(i.id).name).toLowerCase().includes(q)));
  matches=candidates.filter(i=>{
    const length=Video.seconds(i.duration);
    return !limit || (length && length-Video.resume(i)<=limit);
  });
  const unknown=candidates.filter(i=>!Video.seconds(i.duration)).length;
  const active=!!(q || limit || filter!=="all" || selectedSite!=="all" || collection.value!=="all");
  $("#libraryBar").hidden=!n;
  $("#random").disabled=!matches.length;
  $("#queueTab").setAttribute("aria-pressed",!archived);
  $("#archiveTab").setAttribute("aria-pressed",archived);
  $("#archivedCount").textContent=n-inQueue;
  $("#filterNote").hidden=!n || !active;
  $("#filterNote span").textContent="Показано "+matches.length+" из "+pool.length+
    (limit ? " · По оставшемуся времени"+(unknown?" · Без длительности пропущено "+unknown:"") : "");
  homes();
  document.querySelectorAll("[data-filter]").forEach(el => el.setAttribute("aria-pressed", String(filter === el.dataset.filter)));
  document.title = inQueue ? "TabLenta (" + inQueue + ")" : "TabLenta";
  $("#toolbar").hidden = $("#find").hidden = !n;
  $("#count").textContent = inQueue;
  $("#empty").hidden = !!n;
  $("#nothing").hidden = !n || !!matches.length;
  $("#nothing h2").textContent=pool.length?"Ничего не найдено":archived?"Архив пока пуст":"Вся очередь в архиве";
  $("#reset").textContent=pool.length?"Показать все видео":archived?"К очереди":"Открыть архив";
  videos.replaceChildren(...matches.map(card));
}

function layout(list) {
  videos.classList.toggle("rows", list);
  $("#list").setAttribute("aria-pressed", String(list));
  $("#grid").setAttribute("aria-pressed", String(!list));
  localStorage.setItem("layout", list ? "list" : "grid");
}

const collect = $("#collect");
let refreshTimer;
function refreshCount() {
  clearTimeout(refreshTimer);
  if (document.hidden) return;
  refreshTimer = setTimeout(async () => {
    const counts = await message({type:"countTabs"}).catch(() => null);
    const hint = collect.querySelector("small");
    hint.textContent = counts?.total
      ? "Найдено вкладок: " + counts.total + (counts.pinned ? " · Закреплено: " + counts.pinned : " · Все окна")
      : "выбрать вкладки для закрытия";
  }, 150);
}
window.addEventListener("focus",refreshCount);
document.addEventListener("visibilitychange",refreshCount);
chrome.tabs.onRemoved.addListener(refreshCount);
chrome.tabs.onUpdated.addListener((id, changes) => {
  if (changes.url || "pinned" in changes || changes.status === "complete") refreshCount();
});
refreshCount();
const collectDialog=$("#collectDialog");
function chooseTabs(rows) {
  return new Promise(resolve=>{
    const pin=$("#includePinned"),play=$("#includePlaying");
    pin.checked=play.checked=false;
    const pins=rows.filter(row=>row.pinned).length, playing=rows.filter(row=>row.playing).length;
    $("#scope").textContent="Вкладок с видео во всех окнах — "+rows.length+".";
    $("#pinnedLine").hidden=!pins;
    $("#pinnedLine span").textContent="Включить закреплённые ("+pins+")";
    $("#playingLine").hidden=!playing;
    $("#playingLine span").textContent="Включить воспроизводящиеся и непроверенные ("+playing+")";
    const confirm=$("#acceptCollect");
    let selection=[];
    pin.onchange=play.onchange=()=>{
      selection=rows.filter(row=>(!row.pinned || pin.checked) && (!row.playing || play.checked));
      confirm.disabled=!selection.length;
      confirm.textContent="Собрать и закрыть ("+selection.length+")";
    };
    pin.onchange();
    collectDialog.returnValue="";
    collectDialog.onclose=()=>{
      resolve(collectDialog.returnValue==="accept" ? selection : []);
      pin.onchange=play.onchange=collectDialog.onclose=null;
    };
    $("#cancelCollect").onclick=()=>collectDialog.close();
    confirm.onclick=()=>collectDialog.close("accept");
    collectDialog.showModal();
  });
}
collect.onclick = async () => {
  if (collect.disabled) return;
  collect.disabled = true;
  collect.setAttribute("aria-busy","true");
  try {
    const preview=await message({type:"previewCollect"});
    if (!preview?.ok) return notice("Не удалось проверить вкладки");
    if (!preview.rows.length) return notice("Открытых видео не найдено");
    const rows=await chooseTabs(preview.rows);
    if (!rows.length) return;
    const result = await message({type:"collect",rows});
    if (!result?.ok) {
      notice("Не удалось проверить сохранение. Вкладки остались открыты.");
    } else if (!result.total) {
      notice("Открытых видео не найдено");
    } else {
      archived=false;
      resetFilters();
      const skipped = result.total - result.closed;
      notice("Добавлено видео: " + result.added + " · Закрыто вкладок: " + result.closed +
        (skipped ? " · Пропущено: " + skipped : ""), null, result.reopen);
    }
  } catch {
    notice("Связь с расширением прервалась. Проверьте очередь и обновите страницу.");
  } finally {
    collect.disabled = false;
    collect.removeAttribute("aria-busy");
    refreshCount();
  }
};

$("#list").onclick = () => layout(true);
$("#grid").onclick = () => layout(false);
document.querySelectorAll("[data-filter]").forEach(el => {
  el.onclick = () => { filter = el.dataset.filter; render(); };
});
function resetFilters() {
  search.value = "";
  filter = "all";
  setPlatform("all");
  collection.value="all";budget.value="0";
  render();
}
$("#reset").onclick=()=>{
  if (!items.some(i=>!!i.archived===archived)) archived=!archived;
  resetFilters();
};
$("#clear").onclick=resetFilters;
$("#queueTab").onclick=()=>{archived=false;resetFilters();};
$("#archiveTab").onclick=()=>{archived=true;resetFilters();};
collection.onchange=budget.onchange=render;
$("#random").onclick=async()=>{
  if (!matches.length) return;
  const id=matches[Math.floor(Math.random()*matches.length)].id;
  if (!(await message({type:"play",id}))?.ok) notice("Не удалось открыть видео");
};
platform.onchange = () => { setPlatform(platform.value); render(); };
search.oninput = render;
order.onchange = () => {
  render();
  chrome.storage.local.set({order:order.value});
};
document.addEventListener("keydown", e => {
  if (e.key === "/" && !$("dialog[open]") && items.length && e.target !== search && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    search.focus();
  }
});
chrome.storage.local.onChanged.addListener(changes => {
  if (changes.order) order.value = changes.order.newValue || "newest";
  if (changes.items) items = changes.items.newValue || [];
  if (changes.folders) folders=changes.folders.newValue || [];
  if (changes.items || changes.order || changes.folders) render();
});
window.addEventListener("pageshow", async () => {
  await message({type:"register"});
  const stored = await chrome.storage.local.get({items:[],order:"newest",folders:[]});
  folders = stored.folders;
  items = stored.items;
  order.value = stored.order;
  render();
});
layout(localStorage.getItem("layout") === "list");
