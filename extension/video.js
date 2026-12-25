const Video = (() => {
  const sites = {
    yt: {name:"YouTube", home:"https://www.youtube.com/", hosts:["youtube.com","www.youtube.com","m.youtube.com","youtu.be"]},
    vk: {name:"VK Видео", home:"https://vkvideo.ru/", hosts:["vkvideo.ru","www.vkvideo.ru","m.vkvideo.ru","vk.com","www.vk.com","m.vk.com","vk.ru","m.vk.ru"],
      images:["vkuserphoto.ru","userapi.com","vkuser.net","vkvideo.ru","vk.com","vk.ru","mycdn.me"]},
    ru: {name:"RUTUBE", home:"https://rutube.ru/", hosts:["rutube.ru","www.rutube.ru","m.rutube.ru"], images:["rtbcdn.ru","rutube.ru","rutube.video"]},
    vi: {name:"Vimeo", home:"https://vimeo.com/", hosts:["vimeo.com","www.vimeo.com"], images:["vimeocdn.com"]}
  };
  const clean = (text, limit = 200) => typeof text === "string"
    ? text.replace(/\s+/g, " ").trim().slice(0, limit) : "";
  const validId = id => typeof id === "string" && /^(?:[\w-]{11}|vk:(?:video|clip)-?\d{1,16}_\d{1,16}|ru:[a-f0-9]{32}|vi:\d{1,15})$/.test(id);
  const key = id => id.includes(":") ? id.split(":")[0] : "yt";
  const site = id => sites[key(id)];
  function platform(href) {
    try {
      const u = new URL(href);
      if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return;
      return Object.keys(sites).find(k => sites[k].hosts.includes(u.hostname));
    } catch { return; }
  }

  function parse(href) {
    const source = platform(href);
    if (!source) return null;
    const u = new URL(href);
    const path = u.pathname;
    const raw = u.searchParams.get("t") || u.searchParams.get("start") || u.hash.match(/^#t=(.*)$/)?.[1] || "";
    const t = /^(?=.{1,16}$)(?:\d+h)?(?:\d+m)?(?:\d+s?)?$/i.test(raw) ? raw : "";
    if (source === "yt") {
      let id;
      if (u.hostname === "youtu.be") id = path.split("/")[1];
      else id = /^\/watch\/?$/.test(path) ? u.searchParams.get("v") : path.match(/^\/(?:shorts|live)\/([\w-]+)\/?$/)?.[1];
      if (!id || !/^[\w-]{11}$/.test(id)) return null;
      return {id,t,...playlist(u.searchParams.get("list"),u.searchParams.get("index"))};
    }
    if (source === "vk") {
      const ref = path.match(/^\/((?:video|clip)-?\d{1,16}_\d{1,16})\/?$/)?.[1];
      return ref ? {id:"vk:"+ref,t} : null;
    }
    if (source === "ru") {
      const match = path.match(/^\/(video|shorts|live\/video)\/([a-f0-9]{32})\/?$/i);
      if (!match) return null;
      return {id:"ru:"+match[2].toLowerCase(),kind:match[1].toLowerCase(),t};
    }
    const ref = path.match(/^\/(?:channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{1,15})\/?$/)?.[1];
    return ref ? {id:"vi:"+ref,t} : null;
  }

  function playlist(list,index) {
    if (typeof list!=="string" || !/^[\w-]{1,128}$/.test(list)) return {};
    return /^[1-9]\d{0,6}$/.test(index) ? {list,index:String(index)} : {list};
  }
  function url({id,t,kind,list,index}) {
    if (!validId(id)) throw Error("Неверный адрес видео");
    const ref = id.slice(3);
    const time = t ? encodeURIComponent(t) : "";
    switch (key(id)) {
      case "vk": return sites.vk.home + ref + (time ? "?t="+time : "");
      case "ru": return sites.ru.home + (["live/video","shorts"].includes(kind) ? kind : "video") + "/" + ref + "/" + (time ? "?t="+time.replace(/s$/,"") : "");
      case "vi": return sites.vi.home + ref + (time ? "#t="+time : "");
      default: {
        const params=new URLSearchParams({v:id,...playlist(list,index)});
        if (t) params.set("t",t);
        return sites.yt.home+"watch?"+params;
      }
    }
  }
  function cover(id, src) {
    if (!src || typeof src !== "string" || src.length > 2500) return "";
    try {
      const u = new URL(src);
      if (u.protocol !== "https:" || u.port || u.username || u.password) return "";
      return site(id).images?.some(h => u.hostname === h || u.hostname.endsWith("."+h)) ? u.href : "";
    } catch { return ""; }
  }
  function thumbnail(item) {
    return key(item.id) === "yt" ? "https://i.ytimg.com/vi/"+item.id+"/mqdefault.jpg" : cover(item.id,item.cover);
  }
  const label = item => item.title || site(item.id).name+" · "+item.id.split(":").pop();
  const seconds = value => {
    if (!/^\d{1,4}:[0-5]\d(?::[0-5]\d)?$/.test(value)) return 0;
    return value.split(":").reduce((n,x)=>n*60+Number(x),0);
  };
  function clock(total) {
    const t = Math.floor(total), h = Math.floor(t/3600);
    return (h ? h+":" : "") + String(Math.floor(t/60)%60).padStart(2,"0") + ":" + String(t%60).padStart(2,"0");
  }
  function ordered(items, order) {
    const sign = order === "manual" ? 0 : order === "oldest" ? 1 : -1;
    return items.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned) || ((a.addedAt||0)-(b.addedAt||0))*sign);
  }
  function resume(item) {
    const n = Math.floor(item.position || 0), duration = seconds(item.duration);
    return n && (!duration || n < duration-1) ? n : 0;
  }
  return {seconds, clock, resume, sites, platform, key, site, parse, url, clean, validId, label, thumbnail, cover, ordered};
})();
