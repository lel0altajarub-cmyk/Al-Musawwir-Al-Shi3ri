(() => {
  "use strict";
  const DB_NAME = "musawwir-poetry-db";
  const STORE = "projects";
  const PROJECT_KEY = "current";
  const $ = (id) => document.getElementById(id);
  const freshProject = () => ({version:2,title:"",poet:"",audioName:"",audioData:"",verses:[]});
  let project = freshProject();
  let selectedId = null;
  let saveTimer = null;
  let toastTimer = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("المتصفح لا يدعم التخزين المحلي المطلوب"));
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function dbAction(mode, action) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      const req = action(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }
  const readProject = () => dbAction("readonly", s => s.get(PROJECT_KEY));
  const writeProject = () => dbAction("readwrite", s => s.put(project, PROJECT_KEY));
  function toast(message) {
    const el = $("toast"); el.textContent = message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }
  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }
  function saveSoon() {
    $("saveState").textContent = "جارٍ الحفظ…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await writeProject(); $("saveState").textContent = "محفوظ على هذا الجهاز"; }
      catch (e) { $("saveState").textContent = "تعذّر الحفظ"; toast("تعذّر الحفظ. قد تكون مساحة التخزين ممتلئة."); console.error(e); }
    }, 350);
  }
  function makeId() { return "v" + Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
  function selectedVerse() { return project.verses.find(v => v.id === selectedId) || null; }
  function render() {
    $("poemTitle").value = project.title;
    $("poetName").value = project.poet;
    $("verseCount").textContent = project.verses.length + " أبيات";
    const list = $("versesList");
    if (!project.verses.length) list.innerHTML = '<div class="empty-state">لم تضف أبياتاً بعد. ابدأ بالبيت الأول.</div>';
    else list.innerHTML = project.verses.map((v,i) => `
      <article class="verse-card ${v.id === selectedId ? "selected" : ""}">
        <button class="verse-select" data-action="select" data-id="${esc(v.id)}"><span class="verse-number">البيت ${i+1}</span>${esc(v.text || "بيت فارغ — اضغط للتعديل")}</button>
        <div class="verse-actions"><button class="mini-btn" data-action="up" data-id="${esc(v.id)}" aria-label="رفع">↑</button><button class="mini-btn" data-action="down" data-id="${esc(v.id)}" aria-label="خفض">↓</button><button class="mini-btn delete" data-action="delete" data-id="${esc(v.id)}" aria-label="حذف">×</button></div>
      </article>`).join("");
    renderEditor();
    const player = $("audioPlayer");
    if (project.audioData) { player.src = project.audioData; player.hidden = false; }
    else { player.removeAttribute("src"); player.hidden = true; }
  }
  function renderEditor() {
    const host = $("sceneEditor"), v = selectedVerse();
    if (!v) { host.className = "scene-editor empty-state"; host.textContent = "أضف بيتاً أولاً حتى تبدأ بإعداد مشهده."; return; }
    host.className = "scene-editor";
    const words = (v.words || []).map((w,i) => `
      <div class="word-row"><input data-field="word" data-index="${i}" placeholder="المفردة" value="${esc(w.word)}"><input data-field="meaning" data-index="${i}" placeholder="معناها" value="${esc(w.meaning)}"><button class="mini-btn delete" data-action="remove-word" data-index="${i}">×</button></div>`).join("");
    let preview = "";
    if (v.visualData && v.visualType === "image") preview = `<img class="scene-preview" src="${v.visualData}" alt="معاينة مشهد البيت">`;
    if (v.visualData && v.visualType === "video") preview = `<video class="scene-preview" src="${v.visualData}" controls playsinline></video>`;
    host.innerHTML = `
      <h3>البيت المحدد</h3>
      <label>نص البيت<textarea id="verseText" data-field="text" placeholder="اكتب البيت كاملاً…">${esc(v.text)}</textarea></label>
      <div class="scene-grid">
        <label>بداية ظهور المشهد (بالثواني)<input type="number" min="0" step="0.1" data-field="start" value="${esc(v.start)}" placeholder="0"></label>
        <label>نهاية المشهد (بالثواني)<input type="number" min="0" step="0.1" data-field="end" value="${esc(v.end)}" placeholder="مثلاً 8"></label>
      </div>
      <label>شرح البيت<textarea data-field="explanation" placeholder="اشرح المعنى بأسلوب واضح…">${esc(v.explanation)}</textarea></label>
      <div class="section-heading"><div><h3>معاني المفردات</h3></div><button class="mini-btn" data-action="add-word">＋ مفردة</button></div>
      <div id="wordsList">${words || '<p class="hint">لا توجد مفردات مضافة لهذا البيت.</p>'}</div>
      <label>صورة أو مقطع لهذا البيت<input id="visualInput" type="file" accept="image/*,video/*"></label>
      ${preview}
      ${v.visualName ? `<p class="hint">الملف الحالي: ${esc(v.visualName)} <button class="mini-btn delete" data-action="remove-visual">إزالة</button></p>` : ""}
      <p class="small-note">اربط المشهد بالمعنى، واجعل التوقيت مطابقاً لموضع البيت في التسجيل الصوتي.</p>`;
  }
  function updateField(field, value, index) {
    const v = selectedVerse(); if (!v) return;
    if (field === "word" || field === "meaning") {
      v.words = v.words || []; if (!v.words[index]) v.words[index] = {word:"",meaning:""};
      v.words[index][field] = value;
    } else v[field] = value;
    if (field === "text") {
      const card = document.querySelector(`.verse-select[data-id="${CSS.escape(v.id)}"]`);
      if (card) card.innerHTML = `<span class="verse-number">البيت ${project.verses.indexOf(v)+1}</span>${esc(value || "بيت فارغ — اضغط للتعديل")}`;
    }
    saveSoon();
  }
  function moveVerse(id, delta) {
    const i = project.verses.findIndex(v => v.id === id), j = i + delta;
    if (i < 0 || j < 0 || j >= project.verses.length) return;
    [project.verses[i], project.verses[j]] = [project.verses[j], project.verses[i]];
    render(); saveSoon();
  }
  function addVerse() {
    const v = {id:makeId(),text:"",explanation:"",start:"",end:"",words:[],visualName:"",visualType:"",visualData:""};
    project.verses.push(v); selectedId = v.id; render(); saveSoon();
    setTimeout(() => $("verseText")?.focus(), 50);
  }
  function fileAsDataURL(file) {
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  async function exportProject() {
    try {
      await writeProject();
      const blob = new Blob([JSON.stringify(project,null,2)], {type:"application/json;charset=utf-8"});
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = (project.title || "مشروع-المصور-الشعري").replace(/[\\/:*?"<>|]/g,"-") + ".json";
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      toast("تم تجهيز نسخة المشروع للتنزيل.");
    } catch(e) { toast("تعذّر إنشاء النسخة الاحتياطية."); console.error(e); }
  }
  async function importProject(file) {
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.verses)) throw new Error("invalid project");
      project = {version:2,title:String(parsed.title||""),poet:String(parsed.poet||""),audioName:String(parsed.audioName||""),audioData:String(parsed.audioData||""),verses:parsed.verses.map(v=>({id:String(v.id||makeId()),text:String(v.text||""),explanation:String(v.explanation||""),start:String(v.start??""),end:String(v.end??""),words:Array.isArray(v.words)?v.words.map(w=>({word:String(w.word||""),meaning:String(w.meaning||"")})):[],visualName:String(v.visualName||""),visualType:String(v.visualType||""),visualData:String(v.visualData||"")}))};
      selectedId = project.verses[0]?.id || null; await writeProject(); render(); toast("استُورد المشروع وحُفظ على هذا الجهاز.");
    } catch(e) { toast("تعذّر الاستيراد. تأكد أن الملف نسخة مشروع صحيحة."); console.error(e); }
    $("importInput").value = "";
  }

  $("poemTitle").addEventListener("input", e => { project.title=e.target.value; saveSoon(); });
  $("poetName").addEventListener("input", e => { project.poet=e.target.value; saveSoon(); });
  $("addVerseBtn").addEventListener("click", addVerse);
  $("newProjectBtn").addEventListener("click", async () => {
    if (project.verses.length && !confirm("إنشاء قصيدة جديدة؟ تأكد من تنزيل نسخة احتياطية أولاً إذا أردت الاحتفاظ بالمشروع الحالي.")) return;
    project=freshProject(); selectedId=null; await writeProject(); render(); toast("بدأت قصيدة جديدة.");
  });
  $("audioInput").addEventListener("change", async e => {
    const file=e.target.files[0]; if(!file)return;
    try { project.audioData=await fileAsDataURL(file); project.audioName=file.name; render(); saveSoon(); toast("أُضيف التسجيل الصوتي الأصلي."); }
    catch(err){toast("تعذّر قراءة الملف الصوتي.");}
  });
  $("versesList").addEventListener("click", e => {
    const b=e.target.closest("[data-action]"); if(!b)return;
    const {action,id}=b.dataset, v=project.verses.find(x=>x.id===id);
    if(action==="select"){selectedId=id;render();}
    if(action==="up")moveVerse(id,-1);
    if(action==="down")moveVerse(id,1);
    if(action==="delete" && v && confirm("حذف هذا البيت وبيانات مشهده؟")){project.verses=project.verses.filter(x=>x.id!==id);if(selectedId===id)selectedId=project.verses[0]?.id||null;render();saveSoon();}
  });
  $("sceneEditor").addEventListener("input", e => {
    const field=e.target.dataset.field; if(field)updateField(field,e.target.value,Number(e.target.dataset.index||0));
  });
  $("sceneEditor").addEventListener("change", async e => {
    if(e.target.id!=="visualInput")return;
    const file=e.target.files[0],v=selectedVerse();if(!file||!v)return;
    if(!file.type.startsWith("image/")&&!file.type.startsWith("video/")){toast("اختر صورة أو مقطع فيديو.");return;}
    try{v.visualData=await fileAsDataURL(file);v.visualName=file.name;v.visualType=file.type.startsWith("image/")?"image":"video";renderEditor();saveSoon();toast("أُضيف المشهد إلى البيت.");}
    catch(err){toast("تعذّر تحميل الملف. جرّب ملفاً أصغر حجماً.");}
  });
  $("sceneEditor").addEventListener("click", e => {
    const b=e.target.closest("[data-action]");if(!b)return;
    const v=selectedVerse();if(!v)return;
    if(b.dataset.action==="add-word"){v.words=v.words||[];v.words.push({word:"",meaning:""});renderEditor();saveSoon();}
    if(b.dataset.action==="remove-word"){v.words.splice(Number(b.dataset.index),1);renderEditor();saveSoon();}
    if(b.dataset.action==="remove-visual"){v.visualData="";v.visualName="";v.visualType="";renderEditor();saveSoon();}
  });
  $("exportBtn").addEventListener("click",exportProject);
  $("importInput").addEventListener("change",e=>{const f=e.target.files[0];if(f)importProject(f);});
  (async()=>{
    try{const saved=await readProject();if(saved&&Array.isArray(saved.verses)){project=saved;selectedId=project.verses[0]?.id||null;}}
    catch(e){toast("تعذّر فتح التخزين المحلي في هذا المتصفح.");console.error(e);}
    render();
    if("serviceWorker" in navigator && location.protocol!=="file:") navigator.serviceWorker.register("./sw.js").catch(()=>{});
  })();
})();