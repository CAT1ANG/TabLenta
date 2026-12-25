"use strict";
(() => {
  const send = data => chrome.runtime.sendMessage(data);
  const source = Video.platform(location.href);
  const cards = [
    "yt-lockup-view-model", ".yt-lockup-view-model", "ytd-rich-item-renderer", "ytd-rich-grid-media",
    "ytd-video-renderer", "ytd-grid-video-renderer", "ytd-compact-video-renderer",
    "ytd-playlist-video-renderer", "ytd-playlist-panel-video-renderer", "ytm-shorts-lockup-view-model",
    "ytm-video-with-context-renderer", "ytd-reel-item-renderer", "ytd-video-preview"
  ].join(",");
  const titleSelector = "#video-title,#video-title-link,.yt-lockup-metadata-view-model__title,.shortsLockupViewModelHostMetadataTitle,h3 a,h3";
  const channelSelector = 'ytd-channel-name a,#channel-name,#byline,#text.ytd-channel-name,.yt-content-metadata-view-model__metadata-row a,a[href^="/@"]:not(:has(img))';

  function linkFor(e) {
    if (!e.isTrusted ||
        e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !chrome.runtime?.id) return null;
    const path = e.composedPath();
    // YouTube places its large play button inside the thumbnail link during hover.
    const previewPlay = source === "yt" && path.some(el => el.id === "inline-preview-player");
    if (path.includes(host) || path.some(el => el.matches?.('textarea,input,select,[contenteditable=true]') ||
        (el.matches?.("button") && !(previewPlay && el.matches(".ytp-large-play-button"))))) return null;
    const anchor = path.find(el => el.matches?.("a[href]"));
    if (anchor) return Video.platform(anchor.href) === source && Video.parse(anchor.href) ? anchor : null;
    if (source !== "yt") return null;
    if (path.some(el => el.matches?.('button,[role=button],textarea,input,[contenteditable=true]'))) return null;
    // An animated thumbnail can cover the underlying link.
    const preview = e.target.closest?.("ytd-thumbnail,yt-thumbnail-view-model,ytd-video-preview,#thumbnail-container,.yt-lockup-view-model__content-image");
    const fallback = preview?.closest(cards)?.querySelector('a[href*="/watch?"],a[href*="/shorts/"],a[href*="/live/"]');
    return fallback && Video.parse(fallback.href) ? fallback : null;
  }
  function otherDetails(link) {
    const id = Video.parse(link.href).id;
    // Find the smallest group with the same video and its accompanying text.
    // Never read a neighbouring card's cover or title from a carousel.
    let box = link;
    for (let depth=0; depth<7; depth++) {
      const parent = box.parentElement;
      if (!parent || parent === document.body || box.matches('article,li,[data-testid="video_card_layout"],[data-part="item"]')) break;
      const links = parent.querySelectorAll("a[href]");
      if (links.length > 12 || Array.from(links).some(a => {
        const ref = Video.parse(a.href);
        return ref && ref.id !== id;
      })) break;
      box = parent;
    }
    const matching = [link,...box.querySelectorAll("a[href]")].filter(a => Video.parse(a.href)?.id === id);
    if (source === "vi") {
      // Vimeo often separates the poster, hit area and title into different links.
      for (const a of document.querySelectorAll('a[href*="/'+id.slice(3)+'"]')) {
        if (Video.parse(a.href)?.id === id && !matching.includes(a)) matching.push(a);
      }
    }
    const text = el => Video.clean(el?.innerText || el?.textContent);
    const time = /\b\d{1,3}:\d{2}(?::\d{2})?\b/;
    const lines = el => (el?.innerText || "").split("\n").map(s=>Video.clean(s))
      .filter(s=>s.length>1 && !time.test(s) && !/^\d+\+$/.test(s) && !/просмотр|views\b/i.test(s));
    let cover = "", alt = "";
    for (const area of [...matching,box]) {
      for (const el of area.querySelectorAll('img,video[poster],[role="img"],[style*="background-image"]')) {
        if (el.closest('[data-testid="video_card_author"],[class*="avatar"]')) continue;
        const bg = el.tagName === "IMG" ? "" : getComputedStyle(el).backgroundImage.match(/url\(["']?(https:[^"')]+)/)?.[1];
        cover = [el.currentSrc,el.src,el.dataset.src,el.poster,bg].map(src=>Video.cover(id,src)).find(Boolean);
        if (cover) { alt = Video.clean(el.alt || el.ariaLabel); break; }
      }
      if (cover) break;
    }
    const heading = box.querySelector('h2,h3,h4,[data-testid="video_card_title"],[class*="__title"]');
    const vimeoTitle = source === "vi" && matching.slice().reverse().flatMap(lines)
      .find(s => !/^(Vimeo Staff Picks|Start watching|Watch now|Play|Смотреть)$/i.test(s));
    const title = vimeoTitle || text(heading) || matching.map(a=>Video.clean(a.title)).find(Boolean) ||
      matching.flatMap(lines)[0] || alt || Video.clean(link.ariaLabel) || lines(box)[0] || "";
    const author = box.querySelector('[data-testid="video_card_author"] img');
    const channel = Video.clean(author?.alt) || Array.from(box.querySelectorAll('a[href*="/@"],a[href*="/channel/"],[rel="author"],[class*="__author"]')).map(text).find(Boolean) || "";
    return {type:"add",href:link.href,title,channel,cover,duration:text(box).match(time)?.[0] || ""};
  }
  function details(link) {
    if (source !== "yt") return otherDetails(link);
    let box = link.closest(cards) || link;
    if (box.matches("ytd-video-preview") || !box.querySelector(titleSelector)) {
      const id = Video.parse(link.href)?.id;
      if (id) {
        const titleLink = document.querySelector('a#video-title[href*="' + id + '"],a#video-title-link[href*="' + id + '"],h3 a[href*="' + id + '"]');
        if (titleLink && Video.parse(titleLink.href)?.id === id) box = titleLink.closest(cards) || box;
      }
    }
    const heading = box.querySelector(titleSelector);
    const text = el => Video.clean(el?.innerText || el?.textContent);
    const byline = box.querySelector("ytd-channel-name a, #byline a") || box.querySelector(channelSelector);
    const overlay = box.querySelector('ytd-thumbnail,yt-thumbnail-view-model,#thumbnail,.yt-lockup-view-model__content-image,#length,#time-status,.yt-badge-shape__text');
    const duration = text(overlay).match(/\b\d{1,3}:\d{2}(?::\d{2})?\b/)?.[0] || "";
    const linkText = text(link);
    const title = Video.clean(heading?.getAttribute("title")) || text(heading) ||
      Video.clean(link.title) || Video.clean(link.querySelector("img")?.alt) ||
      (!link.querySelector("img,video") && !/^[\d:\s]+$/.test(linkText) ? linkText : "") ||
      Video.clean(heading?.ariaLabel || link.ariaLabel);
    return {type:"add", href:link.href, title, channel:text(byline), duration};
  }

  let gesture, holdMs;
  let pending = null, consumed = null;
  Preferences.subscribe(prefs => {
    if (gesture !== prefs.gesture || holdMs !== prefs.holdMs) cancelHold();
    gesture = prefs.gesture;
    holdMs = prefs.holdMs;
  });
  function cancelHold() {
    if (!pending) return;
    clearTimeout(pending.indicator);
    clearTimeout(pending.timeout);
    pending.bar?.remove();
    pending = null;
  }

  function commitHold(press) {
    if (press !== pending) return;
    cancelHold();
    if (document.hidden || !chrome.runtime?.id) return;
    // A rotating carousel may replace its link before release. Keep the original
    // destination and consume the matching click even if its target changed.
    consumed = press.pointer;
    void addVideo(press.data);
  }

  async function addVideo(data) {
    try {
      const result = await send(data);
      if (!result?.saved) throw Error();
      const label = result.hidden ? "Сохранено" : result.duplicate ? "Уже в очереди" : "Добавлено в очередь";
      notice(label + (result.count ? " · " + result.count : ""), "Открыть", () => send({type:"focus"}));
    } catch {
      notice("Не удалось добавить видео", "Открыть здесь", () => location.assign(data.href));
    }
  }

  window.addEventListener("mousedown",e => {
    if (gesture === "middle" && e.button === 1 && linkFor(e)) e.preventDefault();
  },true);
  window.addEventListener("auxclick",e => {
    if (gesture !== "middle" || e.button !== 1) return;
    const link = linkFor(e);
    if (!link) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void addVideo(details(link));
  },true);

  window.addEventListener("pointerdown", e => {
    if (!e.isTrusted) return;
    cancelHold();
    consumed = null;
    if (gesture !== "hold" || e.pointerType !== "mouse" || e.button !== 0 || e.buttons !== 1) return;
    const link = linkFor(e);
    if (!link) return;
    const press = pending = {data:{type:"add",href:link.href}, pointer:e.pointerId,
      x:e.clientX, y:e.clientY, start:e.timeStamp};
    press.indicator = setTimeout(() => {
      if (pending !== press) return;
      if (link.isConnected && link.href === press.data.href) press.data = details(link);
      ui();
      const bar = press.bar = make("div","hold");
      bar.textContent = "В очередь";
      bar.style.left = Math.max(5,Math.min(press.x+16,innerWidth-119))+"px";
      bar.style.top = (press.y+55<innerHeight ? press.y+14 : press.y-47)+"px";
      const elapsed = Math.max(0,performance.now()-press.start);
      bar.style.setProperty("--start",Math.min(1,elapsed/holdMs));
      bar.style.setProperty("--wait",Math.max(1,holdMs-elapsed)+"ms");
      root.append(bar);
    },Math.min(180,holdMs*.25));
    press.timeout = setTimeout(() => commitHold(press),holdMs+1);
  },true);
  window.addEventListener("pointermove",e => {
    if (!pending || pending.pointer !== e.pointerId || !e.isTrusted) return;
    if (e.buttons !== 1 || Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>9) cancelHold();
  },true);
  window.addEventListener("pointerup",e => {
    if (!e.isTrusted || e.button !== 0 || e.pointerType !== "mouse") return;
    if (pending?.pointer === e.pointerId) {
      if (e.timeStamp-pending.start>holdMs) commitHold(pending);
      else cancelHold();
    }
    if (consumed === e.pointerId) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const pointer = consumed;
      setTimeout(() => { if (consumed === pointer) consumed = null; },400);
    }
  },true);
  // Only suppress the release generated by a completed hold. Short, modified
  // and middle clicks keep the browser's and the page's native behaviour.
  for (const type of ["mouseup","click"]) {
    window.addEventListener(type,e => {
      if (consumed === null || !e.isTrusted || e.button !== 0 || (type === "click" && !e.detail)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === "click") consumed = null;
    },true);
  }
  for (const type of ["pointercancel","dragstart","wheel","contextmenu","pagehide"]) {
    window.addEventListener(type,cancelHold,true);
  }
  window.addEventListener("scroll",cancelHold);
  window.addEventListener("blur",cancelHold);
  document.addEventListener("visibilitychange",cancelHold);
  document.addEventListener("pointerleave",cancelHold);
  window.addEventListener("keydown",e => {
    if (pending && (e.key === "Escape" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)) cancelHold();
  },true);

  let host, root, panel, toggle, popup, timer;
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  let badgePosition = null, drag = null;
  const clamp = (value,max) => Math.min(max,Math.max(0,value));
  // Store fractions of the available travel, so both edges survive a resize.
  function placeBadge(pointer) {
    if (!toggle?.isConnected || toggle.hidden || document.fullscreenElement) return;
    const width = document.documentElement.clientWidth, height = innerHeight;
    const w = toggle.offsetWidth, h = toggle.offsetHeight, gap = 10;
    const dx = Math.max(0,width-w-2*gap), dy = Math.max(0,height-h-2*gap);
    if (pointer) {
      drag.position = {
        x:clamp(pointer.clientX-drag.offsetX-gap,dx)/(dx||1),
        y:clamp(pointer.clientY-drag.offsetY-gap,dy)/(dy||1)
      };
    }
    const pos = drag?.position || badgePosition;
    const x = gap + (pos ? Math.round(pos.x*dx) : Math.max(0,dx-10));
    const y = gap + (pos ? Math.round(pos.y*dy) : Math.max(0,dy-12));
    toggle.style.left = x+"px";
    toggle.style.top = y+"px";
    if (panel.hidden) return;
    const above = y-2*gap, below = height-y-h-2*gap;
    const pw = panel.offsetWidth;
    panel.style.left = gap+clamp(x+(w-pw)/2-gap,Math.max(0,width-pw-2*gap))+"px";
    panel.style.maxHeight = Math.max(0,above,below)+"px";
    panel.style.top = above>=below ? "auto" : y+h+gap+"px";
    panel.style.bottom = above>=below ? height-y+gap+"px" : "auto";
  }
  Preferences.subscribe(prefs => {
    badgePosition = prefs.badgePosition;
    placeBadge();
  });
  window.addEventListener("resize",()=>placeBadge());
  function enableDrag(button) {
    let moved = false;
    button.onpointerdown = e => {
      if (!e.isPrimary || e.button!==0 || drag) return;
      moved = false;
      const box = button.getBoundingClientRect();
      button.setPointerCapture(e.pointerId);
      drag = {id:e.pointerId,x:e.clientX,y:e.clientY,offsetX:e.clientX-box.left,offsetY:e.clientY-box.top};
    };
    button.onpointermove = e => {
      if (drag?.id!==e.pointerId) return;
      if (!moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5) return;
      moved = true;
      button.classList.add("moving");
      placeBadge(e);
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = e => {
      if (drag?.id!==e.pointerId) return;
      const position = drag.position;
      drag = null;
      button.classList.remove("moving");
      if (position && e.type==="pointerup") {
        badgePosition = position;
        Preferences.save({badgePosition}).catch(()=>notice("Положение не сохранено","Открыть очередь",()=>expand(true)));
      }
      placeBadge();
    };
    button.onclick = e => {
      if (moved && e.detail) { e.preventDefault(); return; }
      expand(panel.hidden);
    };
  }

  function ui() {
    if (host?.isConnected) return;
    host = make("div");
    host.style.cssText = "all:initial!important;position:fixed!important;z-index:2147483646!important;inset:auto 0 0 auto!important;width:0!important;height:0!important;overflow:visible!important;pointer-events:auto!important";
    if (host.showPopover) host.popover = "manual";
    root = host.attachShadow({mode:"closed"});
    popup = make("div","popup");
    popup.hidden = true;
    popup.setAttribute("role","status");
    toggle = make("button","toggle");
    toggle.hidden = true;
    toggle.title = "Нажмите, чтобы открыть или скрыть очередь. Перетащите, чтобы переместить.";
    enableDrag(toggle);
    panel = make("aside","panel");
    panel.hidden = true;
    panel.setAttribute("aria-label","Очередь видео");
    root.append(make("style","",STYLE), popup, toggle, panel);
    document.documentElement.append(host);
    raise();
  }

  // YouTube can put its recommendation previews in the browser's top layer.
  function raise() {
    if (!host?.isConnected || !host.showPopover || document.fullscreenElement) return;
    if (host.matches(":popover-open")) host.hidePopover();
    host.showPopover();
  }

  function notice(text, action, callback) {
    ui();
    raise();
    clearTimeout(timer);
    const button = make("button","action",action);
    button.onclick = () => { popup.hidden = true; callback(); };
    popup.replaceChildren(make("span","",text), button);
    popup.hidden = false;
    timer = setTimeout(() => popup.hidden = true, 3200);
  }

  let items = [], owner = false, order = "newest";
  function expand(open) {
    if (!owner) return;
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) { raise(); draw(); }
  }
  function draw() {
    ui();
    toggle.hidden = !owner;
    if (!owner) { panel.hidden = true; return; }
    const activeItems = items.filter(i=>!i.archived);
    toggle.textContent = "TabLenta · " + activeItems.length;
    if (panel.hidden) { placeBadge(); return; }
    const offset = panel.querySelector(".rows")?.scrollTop || 0;
    const header = make("div","header");
    const home = make("button","home","← Вся очередь");
    home.title = "Вернуться к списку в этой вкладке";
    home.onclick = async () => {await Playback.flush();send({type:"grid"});};
    const close = make("button","close","×");
    close.title = "Свернуть";
    close.onclick = () => expand(false);
    header.append(home,close);
    const rows = make("div","rows");
    const current = Video.parse(location.href)?.id;
    if (!activeItems.length) rows.append(make("span","empty","Очередь пока пуста"));
    for (const item of Video.ordered(activeItems,order)) {
      const active = current === item.id;
      const row = make("div",active ? "row active" : "row");
      const play = make("button","play");
      play.title = Video.label(item);
      const img = make("img");
      img.alt = "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      const thumbnail = Video.thumbnail(item);
      if (thumbnail) img.src = thumbnail;
      else img.hidden = true;
      img.onerror = () => img.hidden = true;
      const info = make("div","info");
      info.append(make("b","",Video.label(item)),make("small","",active ? "Сейчас открыто" : [item.pinned ? "Закреплено" : "",Video.resume(item) ? "С "+Video.clock(item.position) : "",Video.site(item.id).name,item.channel].filter(Boolean).join(" · ")));
      play.append(img,info);
      play.onclick = async () => {
        if (active) return expand(false);
        await Playback.flush();
        send({type:"play", id:item.id});
      };
      const remove = make("button","close","×");
      remove.title = "Убрать из очереди";
      remove.onclick = async () => {
        const result = await send({type:"remove",id:item.id});
        if (result?.ok) notice("Видео убрано","Отменить",() => send({type:"undo",token:result.token}));
      };
      row.append(play,remove);
      rows.append(row);
    }
    panel.replaceChildren(header,rows);
    placeBadge();
    rows.scrollTop = offset;
  }

  async function refresh() {
    if (!chrome.runtime?.id) return;
    owner = !!Video.parse(location.href) && (await send({type:"status"}))?.owner;
    if (owner && chrome.runtime?.id) {
      ({items,order} = await chrome.storage.local.get({items:[],order:"newest"}));
      draw();
    } else if (host) draw();
    Playback.attach(owner ? items.find(i=>i.id===Video.parse(location.href)?.id) : null);
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.type === "expand") {
      refresh().then(() => { expand(true); reply(true); });
      return true;
    }
  });
  chrome.storage.local.onChanged.addListener(changes => {
    if (owner && (changes.items || changes.order)) {
      const prior = items;
      if (changes.items) items = changes.items.newValue || [];
      if (changes.order) order = changes.order.newValue || "newest";
      const current = Video.parse(location.href)?.id;
      // Avoid rebuilding the open drawer on each time update of the playing video.
      if (!changes.order && prior.length===items.length && items.every((item,index)=>{
        const old=prior[index];
        return old.id===item.id && old.archived===item.archived && old.pinned===item.pinned &&
          old.title===item.title && old.cover===item.cover && old.addedAt===item.addedAt &&
          (item.id===current || old.position===item.position);
      })) return;
      draw();
    }
  });
  window.addEventListener("tablenta-archived",()=>{if(owner) notice("Просмотрено · Перенесено в архив","Вся очередь",()=>send({type:"grid"}))});
  document.addEventListener("DOMContentLoaded",refresh,{once:true});
  document.addEventListener("fullscreenchange", () => {
    if (!host?.isConnected) return;
    if (document.fullscreenElement) {
      host.style.setProperty("display","none","important");
    } else {
      host.style.removeProperty("display");
      raise();
      placeBadge();
    }
  });
  window.addEventListener("pageshow",refresh);
  window.addEventListener("yt-navigate-finish",refresh);
  if (source !== "yt") {
    window.navigation?.addEventListener("currententrychange",refresh);
    window.addEventListener("popstate",refresh);
  }
  window.addEventListener("keydown", e => {
    if (owner && e.key === "Escape" && !panel.hidden) expand(false);
  },true);
  window.addEventListener("pointerdown", e => {
    if (owner && !panel.hidden && !e.composedPath().includes(host)) expand(false);
  },true);
  const STYLE = `
    :host{direction:ltr}
    *{box-sizing:border-box;font:14px/1.4 "Segoe UI",sans-serif;color:#f1f5f9}
    [hidden]{display:none!important}
    .hold{pointer-events:none;user-select:none;position:fixed;overflow:hidden;padding:7px 12px 9px;border-radius:9px;background:#0f172af5;color:#eef6ff;box-shadow:0 3px 16px #0005;font-size:13px;font-weight:600}
    .hold:after{content:"";position:absolute;bottom:0;left:0;right:0;height:3px;background:#38bdf8;transform-origin:left;animation:hold var(--wait) linear forwards}
    @keyframes hold{from{transform:scaleX(var(--start))}to{transform:scaleX(1)}}
    button{background:transparent;border:0;padding:0;cursor:pointer}
    button:focus-visible{outline:2px solid #38bdf8}
    .panel,.popup,.toggle{position:fixed;background:#0f172a;border:1px solid #93c5fd42;border-radius:16px;box-shadow:0 6px 32px #0005}
    .popup{bottom:26px;left:50%;transform:translateX(-50%);display:flex;gap:22px;padding:14px 18px;white-space:nowrap;z-index:1}
    .action,.active small{color:#7dd3fc;font-weight:600}
    .toggle.moving{cursor:grabbing;background:#213452;border-color:#38bdf8}
    .toggle{user-select:none;touch-action:none;cursor:grab;white-space:nowrap;max-width:calc(100vw - 20px);overflow:hidden;padding:10px 17px;border-radius:30px;font-weight:600}
    .toggle:before{content:"";display:inline-block;vertical-align:-1px;width:15px;height:12px;border-radius:3px;margin:0 10px 0 3px;background:linear-gradient(135deg,#93c5fd,#2563eb);box-shadow:-2px -2px 0 #0f172a,-4px -4px 0 #38bdf8}
    .toggle:hover,.close:hover{background:#213452}
    .panel{display:flex;flex-direction:column;width:min(402px,calc(100vw - 40px));padding:6px;overflow:auto;overscroll-behavior:contain}
    .header,.row,.play{display:flex;align-items:center}
    .header{justify-content:space-between;padding:6px 6px 10px 10px}
    .home{font-size:16px;font-weight:600}
    .home:hover{color:#7dd3fc}
    .rows{max-height:min(60vh,540px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#415e89 transparent}
    .row{border-radius:11px;padding:0 4px}
    .row:hover{background:#ffffff0a}
    .row.active{background:#2563eb38}
    .play{text-align:left;gap:12px;padding:7px 4px;min-width:0;flex:1}
    img{width:30%;aspect-ratio:16/9;border-radius:7px;object-fit:cover;background:#071124}
    .info{min-width:0}
    b{font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
    small{display:block;font-size:12px;color:#afc4e2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .empty{display:block;text-align:center;padding:30px;color:#afc4e2}
    .close{font-size:21px;width:30px;height:30px;color:#bfdbfe;border-radius:50%}
    @media(max-width:720px){.popup{bottom:88px}}
  `;
})();
