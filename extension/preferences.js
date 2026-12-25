"use strict";
const Preferences = (() => {
  const defaults = Object.freeze({gesture:"hold", holdMs:1500, badgePosition:null, snowEnabled:true, density:100, theme:"night", accent:"blue", autoArchive:false});
  const subscribers = new Set();
  let prefs = {...defaults};
  let loaded = false;
  function update(values) {
    const pos = values.badgePosition;
    prefs = {
      badgePosition:pos && [pos.x,pos.y].every(n=>Number.isFinite(n) && n>=0 && n<=1) ? {x:pos.x,y:pos.y} : null,
      gesture:values.gesture === "middle" ? "middle" : "hold",
      holdMs:Number.isFinite(values.holdMs) ? Math.max(1000,Math.min(3000,Math.round(values.holdMs/100)*100)) : defaults.holdMs,
      snowEnabled:values.snowEnabled !== false,
      density:[40,100,180].includes(values.density) ? values.density : 100,
      theme:["night","light","black"].includes(values.theme) ? values.theme : "night",
      accent:["blue","mint","violet","amber"].includes(values.accent) ? values.accent : "blue",
      autoArchive:values.autoArchive === true
    };
    loaded = true;
    for (const fn of subscribers) fn(prefs);
  }
  function subscribe(fn) {
    subscribers.add(fn);
    if (loaded) fn(prefs);
  }
  // Separate keys prevent moving the slider from overwriting a toggle in another tab.
  const queued = {};
  chrome.storage.local.onChanged.addListener(changes => {
    const next = loaded ? {...prefs} : queued;
    let changed = false;
    for (const key of Object.keys(defaults)) {
      if (!changes[key]) continue;
      next[key] = changes[key].newValue ?? defaults[key];
      changed = true;
    }
    if (changed && loaded) update(next);
  });
  const reload = () => chrome.storage.local.get(defaults).then(data => update({...data,...queued}));
  reload().catch(() => update(defaults)).finally(() => {
    for (const key of Object.keys(queued)) delete queued[key];
  });
  window.addEventListener("pageshow",e => {
    if (e.persisted && chrome.runtime?.id) reload().catch(()=>{});
  });
  return {defaults, subscribe, reload, save:patch => chrome.storage.local.set(patch)};
})();
