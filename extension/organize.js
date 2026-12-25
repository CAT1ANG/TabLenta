"use strict";
const actions=$("#actions"), folderDialog=$("#folderDialog");
for (const dialog of [actions,folderDialog,$("#report")]) {
  dialog.querySelector(".close").onclick=()=>dialog.close();
  dialog.onclick=e=>{
    if (e.target!==dialog) return;
    const r=dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
  };
}
function element(tag,text) {
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
async function move(id,target,keyboard) {
  if (id===target) return;
  const result=await message({type:"move",id,target}).catch(()=>null);
  if (!result?.ok) return notice("Не удалось переместить ролик");
  if (keyboard) requestAnimationFrame(()=>videos.querySelector('[data-id="'+id+'"] .play')?.focus());
}
function endDrag() {
  dragging="";
  for(const node of videos.querySelectorAll(".dragging,.over")) node.classList.remove("dragging","over");
  videos.classList.remove("moving");
}
videos.ondragstart=e=>{
  const node=e.target.closest("article");
  if (!node || archived) return e.preventDefault();
  dragging=node.dataset.id;
  e.dataTransfer.setData("text/plain",dragging);
  e.dataTransfer.effectAllowed="move";
  videos.classList.add("moving");
  requestAnimationFrame(()=>{if(dragging) node.classList.add("dragging");});
};
videos.ondragover=e=>{
  const node=e.target.closest("article");
  if (!dragging || !node || node.dataset.id===dragging) return;
  e.preventDefault();
  e.dataTransfer.dropEffect="move";
  videos.querySelector(".over")?.classList.remove("over");
  node.classList.add("over");
};
videos.ondragend=endDrag;
videos.ondrop=e=>{
  if (!dragging) return;
  e.preventDefault();
  const target=e.target.closest("article")?.dataset.id;
  if (target) move(dragging,target);
  endDrag();
};

function showActions(item) {
  $("#videoName").textContent=Video.label(item);
  $("#pin").hidden=$("#dragHint").hidden=!!item.archived;
  $("#pin").textContent=item.pinned?"Открепить":"Закрепить в начале";
  $("#mark").textContent=item.watched?"Отметить как новое":"Отметить просмотренным";
  $("#archive").textContent=item.archived?"Вернуть в очередь":"В архив";
  $("#restart").hidden=!item.t && !item.position;
  $("#restart").onclick=async()=>{
    actions.close();
    if (!(await message({type:"play",id:item.id,restart:true}))?.ok) notice("Не удалось открыть видео");
  };
  const edit=async (action,folder)=>{
    const result=await message({type:"edit",action,id:item.id,folder}).catch(()=>null);
    actions.close();
    if (!result?.ok) notice("Не удалось изменить карточку");
    else if (action==="archive" || (action==="watched" && !item.archived && result.archived))
      notice(result.archived?"Видео в архиве":"Видео возвращено в очередь");
    else if (action==="assign") notice(folder?"Добавлено в коллекцию «"+folder+"»":"Видео убрано из коллекции");
  };
  for(const [key,action] of [["pin","pin"],["mark","watched"],["archive","archive"]]) $("#"+key).onclick=()=>edit(action);
  folderOptions($("#assign"),item.folder?"f:"+item.folder:"none",false);
  $("#assign").onchange=e=>edit("assign",e.target.value==="none" ? "" : e.target.value.slice(2));
  $("#newFolder").onclick=()=>openFolders(name=>edit("assign",name));
  actions.showModal();
}
function openFolders(assign) {
  let old="";
  const field=$("#folderName"), error=$("#folderError"), list=$("#folderList");
  function setName(value) {
    old=value;
    field.value=value;
    error.textContent="";
    $("#saveFolder").textContent=value?"Сохранить":"Создать";
    field.focus();
    field.select();
  }
  async function change(name,drop=false) {
    const result=await message({type:"folder",old,name,drop}).catch(()=>null);
    if (!result?.ok) {
      error.textContent=result?.duplicate?"Такое название уже есть":"Не удалось сохранить коллекцию";
      return;
    }
    const stored=await chrome.storage.local.get(["folders","items"]);
    folders=stored.folders;items=stored.items;
    render();
    if (old && !drop) {collection.value="f:"+result.name;render();}
    if (assign && !old) {folderDialog.close();await assign(result.name);return;}
    if (!old && !assign) {
      folderDialog.close();
      notice("Коллекция создана. Нажмите «…» на видео, чтобы добавить его.");
      return;
    }
    setName("");
    draw();
  }
  function draw() {
    list.replaceChildren();
    if (assign) return;
    for(const folder of folders) {
      const row=element("div","");
      const rename=element("button","Изменить"), remove=element("button","Удалить");
      rename.onclick=()=>setName(folder);
      remove.onclick=()=>{
        row.replaceChildren(element("span","Видео останутся. Удалить коллекцию?"));
        const yes=element("button","Удалить"),no=element("button","Отмена");
        yes.onclick=()=>{old=folder;change("",true);};
        no.onclick=draw;
        row.append(yes,no);
      };
      row.append(element("span",folder+" · "+items.filter(i=>i.folder===folder).length),rename,remove);
      list.append(row);
    }
  }
  $("#folderTitle").textContent=assign?"Новая коллекция":"Коллекции";
  $("#folderForm").onsubmit=e=>{
    e.preventDefault();
    if (field.value.trim()) change(field.value);
    else error.textContent="Введите название";
  };
  draw();folderDialog.showModal();setName("");
}
$("#folders").onclick=()=>openFolders();

$("#stats").onclick=()=>{
  const queue=items.filter(i=>!i.archived);
  const known=queue.filter(i=>Video.seconds(i.duration));
  const length=known.reduce((sum,i)=>sum+Video.seconds(i.duration),0);
  const left=known.reduce((sum,i)=>sum+(i.watched ? 0 : Video.seconds(i.duration)-Video.resume(i)),0);
  const values=[
    ["В очереди",queue.length],["В архиве",items.length-queue.length],
    ["Просмотрено",items.filter(i=>i.watched).length],["Начато",items.filter(i=>!i.watched && Video.resume(i)).length],
    ["Длина очереди",Video.clock(length)],["Осталось смотреть",Video.clock(left)]
  ];
  $("#numbers").replaceChildren(...values.map(([label,value])=>{
    const box=element("div","");
    box.append(element("strong",value),element("span",label));
    return box;
  }));
  const bySite=$("#bySite");
  bySite.replaceChildren(element("h3","В очереди по площадкам"));
  for(const [key,site] of Object.entries(Video.sites)) {
    const n=queue.filter(i=>Video.key(i.id)===key).length;
    if (!n) continue;
    const row=element("div",site.name);
    row.dataset.site=key;
    const bar=element("span",""), fill=element("i","");
    fill.style.width=100*n/queue.length+"%";
    bar.append(fill);
    row.append(bar,element("strong",n));
    bySite.append(row);
  }
  bySite.hidden=!queue.length;
  $("#statNote").textContent="Просмотры и начатые видео учитываются вместе с архивом. "+
    (queue.length-known.length ? "Без длительности не учтено при подсчёте времени — "+(queue.length-known.length)+"." : "Время указано в часах, минутах и секундах.");
  $("#report").showModal();
};
