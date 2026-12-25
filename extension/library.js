"use strict";
// Pure functions shared by the queue page and its service worker.
const Library = (() => {
  const orders = ["newest","oldest","manual"];
  const invalid = () => { throw new Error("Некорректные данные TabLenta"); };
  function folderName(value) {
    const name = Video.clean(value,49);
    if (!name || name.length>48) invalid();
    return name;
  }
  function arrange(items,order,id,target) {
    const rows = Video.ordered(items.filter(i=>!i.archived),order);
    const from = rows.findIndex(i=>i.id===id), to = rows.findIndex(i=>i.id===target);
    if (from<0 || to<0 || from===to) return;
    rows[from].pinned = !!rows[to].pinned;
    rows.splice(to,0,rows.splice(from,1)[0]);
    return rows.concat(items.filter(i=>i.archived));
  }
  // Count a watched second only once, even after seeking or replaying.
  function mergeRanges(input,length) {
    if (!Array.isArray(input) || input.length>4096 || !input.every(pair=>
      Array.isArray(pair) && pair.length===2 && pair.every(Number.isFinite) && pair[0]>=0 && pair[1]>=pair[0])) invalid();
    const out = [];
    for (const [a,b] of input.slice().sort((x,y)=>x[0]-y[0])) {
      const start = Math.round(a*100)/100, end = Math.min(length,Math.round(b*100)/100);
      if (end<=start) continue;
      const last = out.at(-1);
      if (last && start<=last[1]) last[1] = Math.max(last[1],end);
      else out.push([start,end]);
    }
    return out.slice(-1024);
  }
  function progress(item,msg,auto) {
    const {length,position} = msg;
    if (!Number.isFinite(length) || length<1 || length>3600000 ||
        !Number.isFinite(position) || position<0 || position>length+1 || !Array.isArray(msg.ranges)) return false;
    const ranges = mergeRanges([...(item.ranges || []),...msg.ranges],length);
    item.duration = Video.clock(Math.ceil(length));
    item.position = msg.ended || position>=length-.5 ? 0 : Math.floor(position);
    item.opened = true;
    item.ranges = ranges;
    const seen = ranges.reduce((n,[a,b])=>n+b-a,0);
    if (!item.watched && seen>=.9*length) {
      item.watched = true;
      if (auto) {item.archived=true; item.pinned=false;}
    }
    return true;
  }
  function preferences(data) {
    if (!data || !["middle","hold"].includes(data.gesture) || !Number.isInteger(data.holdMs) ||
        data.holdMs<300 || data.holdMs>3000 || data.holdMs%100 || typeof data.snowEnabled!=="boolean" ||
        ![40,100,180].includes(data.density) || !["night","light","black"].includes(data.theme) ||
        !["blue","mint","violet","amber"].includes(data.accent) || typeof data.autoArchive!=="boolean") invalid();
    const {gesture,holdMs,snowEnabled,density,theme,accent,autoArchive} = data;
    const pos = data.badgePosition;
    if (pos != null && ![pos.x,pos.y].every(n=>Number.isFinite(n) && n>=0 && n<=1)) invalid();
    // Backups from 2.0 can have a shorter delay and no saved position.
    return {gesture,holdMs:Math.max(1000,holdMs),badgePosition:pos ? {x:pos.x,y:pos.y} : null,
      snowEnabled,density,theme,accent,autoArchive};
  }
  function validate(data) {
    if (data?.format!=="TabLenta" || data.version!==1 || !Array.isArray(data.items) ||
        !Array.isArray(data.folders) || !orders.includes(data.order) || !["list","grid"].includes(data.layout)) invalid();
    const prefs = preferences(data.prefs);
    const folders = data.folders.map(folderName);
    const set = new Set(folders), ids = new Set();
    if (folders.length!==set.size) invalid();
    const items = data.items.map(row=>{
      if (row?.folder!=null && typeof row.folder!=="string") invalid();
      for (const k of ["title","duration","channel","cover","t","kind"]) {
        if (row?.[k]!=null && typeof row[k]!=="string") invalid();
      }
      if (!Video.validId(row?.id) || ids.has(row.id) || (row.folder && !set.has(row.folder))) invalid();
      ids.add(row.id);
      const id = row.id;
      const parsed = Video.parse(Video.url({id,kind:row.kind,list:row.list,index:row.index,t:typeof row.t==="string"?row.t:""}));
      if (parsed?.id!==id || (row.t && !parsed.t) || row.list!==parsed.list || row.index!==parsed.index) invalid();
      const item = {...parsed,title:Video.clean(row.title),channel:Video.clean(row.channel,100),
        duration:Video.clean(row.duration,12),cover:Video.cover(id,row.cover),folder:row.folder||""};
      for (const key of ["opened","archived","pinned","watched"]) {
        if (row[key]!==undefined && typeof row[key]!=="boolean") invalid();
        item[key] = row[key]===true;
      }
      if (row.addedAt!=null) {
        if (!Number.isSafeInteger(row.addedAt) || row.addedAt<0 || row.addedAt>8640000000000000) invalid();
        item.addedAt=row.addedAt;
      }
      if (row.position!=null) {
        if (!Number.isInteger(row.position) || row.position<0 || row.position>3600000) invalid();
        item.position = row.position;
      }
      if (row.ranges) item.ranges=mergeRanges(row.ranges,Video.seconds(item.duration));
      if (item.archived) item.pinned=false;
      return item;
    });
    return {format:"TabLenta",version:1,items,folders,prefs,order:data.order,layout:data.layout};
  }
  return {arrange,progress,folderName,validate};
})();
