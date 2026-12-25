"use strict";
(() => {
  const modal = document.querySelector("#settings");
  const open = document.querySelector("#settingsButton");
  const range = document.querySelector("#holdTime");
  const snow = document.querySelector("#snowToggle");
  const modes = modal.querySelectorAll('input[name="gesture"]');
  const error = document.querySelector("#settingsError");
  const seconds = value => (Number(value)/1000).toLocaleString("ru-RU",{maximumFractionDigits:1})+" с";
  function previewTime() {
    const text = seconds(range.value);
    document.querySelector("#duration").value = text;
    range.setAttribute("aria-valuetext",text);
    range.style.setProperty("--progress",100*(range.value-range.min)/(range.max-range.min)+"%");
  }
  function reflect(prefs) {
    const middle = prefs.gesture === "middle";
    for (const radio of modes) radio.checked = radio.value === prefs.gesture;
    snow.checked = prefs.snowEnabled;
    document.documentElement.dataset.theme=prefs.theme;
    document.documentElement.dataset.accent=prefs.accent;
    $("#theme").value=prefs.theme;
    $("#density").value=prefs.density;
    $("#densityLine").hidden=!prefs.snowEnabled;
    $("#autoArchive").checked=prefs.autoArchive;
    $("#resetBadge").disabled = !prefs.badgePosition;
    for (const btn of modal.querySelectorAll("[data-color]")) btn.setAttribute("aria-pressed",btn.dataset.color===prefs.accent);
    range.value = prefs.holdMs;
    range.disabled = middle;
    document.querySelector("#timing").hidden = middle;
    previewTime();
    document.querySelector("#gestureHint").textContent = middle
      ? "Нажмите колёсико на превью или названии видео. Ролик попадёт в очередь без открытия новой вкладки."
      : "Зажмите левую кнопку мыши на превью или названии видео. Короткий клик откроет ролик как обычно.";
    document.querySelector("#emptyHint").textContent = middle
      ? "Нажмите колёсиком мыши на превью или название ролика, чтобы добавить его в очередь."
      : "Наведите курсор на превью или название ролика и удерживайте левую кнопку мыши " + seconds(prefs.holdMs) + ".";
    open.disabled = false;
  }
  async function persist(patch) {
    error.hidden = true;
    try { await Preferences.save(patch); }
    catch {
      error.textContent = "Не удалось сохранить настройки. Попробуйте ещё раз.";
      error.hidden = false;
      if (!modal.open) modal.showModal();
      await Preferences.reload().catch(()=>{});
    }
  }
  const panes=[...modal.querySelectorAll("[data-pane]")];
  for (const tab of panes) tab.onclick=()=>{
    for (const option of panes) {
      option.setAttribute("aria-pressed",option===tab);
      $("#"+option.dataset.pane).hidden=option!==tab;
    }
    error.hidden=true;
  };
  $("#resetBadge").onclick=()=>persist({badgePosition:null});
  $("#theme").onchange=e=>persist({theme:e.target.value});
  $("#density").onchange=e=>persist({density:Number(e.target.value)});
  $("#autoArchive").onchange=e=>persist({autoArchive:e.target.checked});
  for (const btn of modal.querySelectorAll("[data-color]")) btn.onclick=()=>persist({accent:btn.dataset.color});
  Preferences.subscribe(reflect);
  open.onclick = () => { panes[0].click();modal.showModal(); };
  let backup=null;
  function clearFile() {
    backup=null;
    $("#confirmImport").hidden=true;
    $("#replace").checked=false;
    $("#backupFile").value="";
  }
  modal.addEventListener("close",clearFile);
  $("#exportData").onclick=async()=>{
    try {
      error.hidden=true;
      const {items,folders,order,...prefs}=await chrome.storage.local.get({items:[],folders:[],order:"newest",...Preferences.defaults});
      const data=Library.validate({format:"TabLenta",version:1,items,folders,order,prefs,layout:videos.classList.contains("rows")?"list":"grid"});
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
      link.download="TabLenta-"+new Date().toISOString().slice(0,10)+".json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch {
      error.textContent="Не удалось создать копию. Проверьте данные очереди.";
      error.hidden=false;
    }
  };
  $("#importData").onclick=()=>{clearFile();$("#backupFile").click();};
  $("#replace").onchange=()=>{
    const replace=$("#replace").checked;
    $("#importHint").textContent=replace?"Текущая очередь и настройки будут заменены содержимым файла. Сначала скачайте свою копию.":"Добавятся только недостающие ролики и коллекции. Имеющиеся данные и настройки сохранятся.";
    $("#applyImport").textContent=replace?"Подтвердить замену":"Добавить недостающие";
  };
  $("#backupFile").onchange=async e=>{
    error.hidden=true;
    const file=e.target.files[0];
    if (!file) return;
    try {
      if (file.size>20*1024*1024) throw Error();
      const data=Library.validate(JSON.parse(await file.text()));
      if (!modal.open || e.target.files[0]!==file) return;
      backup=data;
      const ids=new Set(items.map(i=>i.id));
      $("#previewFile").textContent="В файле "+data.items.length+" видео · Новых "+data.items.filter(i=>!ids.has(i.id)).length+" · Коллекций "+data.folders.length;
      $("#replace").onchange();
      $("#confirmImport").hidden=false;
    } catch {
      clearFile();
      error.textContent="Нужна корректная копия TabLenta в формате JSON размером до 20 МБ. Очередь не изменена.";
      error.hidden=false;
    }
  };
  $("#applyImport").onclick=async()=>{
    if (!backup) return;
    const data=backup,replace=$("#replace").checked;
    $("#applyImport").disabled=true;
    try {
      const result=await message({type:"restoreBackup",data,replace});
      if (!result?.ok) throw Error();
      if (replace) layout(data.layout==="list");
      modal.close();
      archived=false;
      resetFilters();
      notice(replace?"Данные восстановлены":"Очередь дополнена из копии");
    } catch {
      error.textContent="Импорт не завершён. Проверьте свободное место и файл.";
      error.hidden=false;
    } finally {$("#applyImport").disabled=false;}
  };
  document.querySelector("#dismiss").onclick = document.querySelector("#done").onclick = () => modal.close();
  modal.addEventListener("click",e => {
    if (e.target !== modal) return;
    const r = modal.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) modal.close();
  });
  for (const radio of modes) radio.onchange = () => {
    if (radio.checked) persist({gesture:radio.value});
  };
  range.oninput = previewTime;
  range.onchange = () => persist({holdMs:range.valueAsNumber});
  snow.onchange = () => persist({snowEnabled:snow.checked});
  document.querySelector("#restoreDefaults").onclick = () => persist(Preferences.defaults);
})();
