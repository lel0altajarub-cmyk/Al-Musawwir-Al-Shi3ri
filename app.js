(() => {
  "use strict";
  const DB="musawwir-intake-v1", STORE="projects", KEY="current";
  const $=id=>document.getElementById(id);
  let selectedFile=null, previewUrl=null, savedProject=null;
  function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  async function saveProject(value){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(value,KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
  async function readProject(){const db=await openDB();return new Promise((resolve,reject)=>{const req=db.transaction(STORE,"readonly").objectStore(STORE).get(KEY);req.onsuccess=()=>{db.close();resolve(req.result||null);};req.onerror=()=>{db.close();reject(req.error);};});}
  function toast(msg){$("toast").textContent=msg;}
  function validYoutube(value){try{const u=new URL(value);return ["youtube.com","www.youtube.com","m.youtube.com","youtu.be","www.youtu.be"].includes(u.hostname);}catch{return false;}}
  function refresh(){const link=$("youtubeUrl").value.trim();$("startBtn").disabled=!(selectedFile||validYoutube(link));}
  function setFile(file){selectedFile=file||null;if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}$("fileName").textContent=file?file.name+" — "+(file.type||"نوع ملف غير معروف"):"لم يتم اختيار ملف بعد";$("uploadZone").classList.toggle("has-file",!!file);if(file)$("youtubeUrl").value="";refresh();}
  $("sourceFile").addEventListener("change",e=>setFile(e.target.files[0]));
  $("youtubeUrl").addEventListener("input",()=>{if($("youtubeUrl").value.trim())setFile(null);refresh();});
  $("startBtn").addEventListener("click",async()=>{
    const link=$("youtubeUrl").value.trim();
    if(!selectedFile&&!validYoutube(link)){toast("اختر ملفاً أو أدخل رابط يوتيوب صحيحاً.");return;}
    const btn=$("startBtn");btn.disabled=true;btn.textContent="جارٍ حفظ المشروع…";
    try{
      const record={version:1,title:$("projectTitle").value.trim()||selectedFile?.name||"مشروع شعري جديد",createdAt:new Date().toISOString(),sourceType:selectedFile?(selectedFile.type.startsWith("video/")?"video":"audio"):"youtube",sourceName:selectedFile?.name||"",sourceMime:selectedFile?.type||"",sourceBlob:selectedFile||null,youtubeUrl:link,lyrics:$("lyricsText").value.trim()};
      await saveProject(record);savedProject=record;showProject(record);toast("");
    }catch(err){console.error(err);toast("تعذّر حفظ الملف. قد يكون حجمه أكبر من المساحة المتاحة في المتصفح.");}
    finally{btn.innerHTML='حفظ المصدر وبدء المشروع <span>←</span>';refresh();}
  });
  function showProject(p){
    $("projectPanel").hidden=false;
    $("projectStatus").textContent="تم حفظ المصدر. لم تبدأ المعالجة الآلية بعد.";
    const source=p.sourceType==="youtube"?"رابط يوتيوب: "+p.youtubeUrl:"الملف: "+p.sourceName+" ("+p.sourceType+")";
    $("savedSource").textContent=source+(p.lyrics?" — أُرفقت كلمات القصيدة.":" — لم تُرفق كلمات؛ يمكن إضافتها لاحقاً.");
    $("projectPanel").scrollIntoView({behavior:"smooth",block:"start"});
  }
  $("newProjectBtn").addEventListener("click",()=>{
    if(!confirm("إنشاء مشروع جديد؟ سيحلّ محل سجل المشروع الحالي في هذا المتصفح."))return;
    savedProject=null;selectedFile=null;$("sourceFile").value="";$("youtubeUrl").value="";$("lyricsText").value="";$("projectTitle").value="";$("fileName").textContent="لم يتم اختيار ملف بعد";$("projectPanel").hidden=true;refresh();window.scrollTo({top:0,behavior:"smooth"});
  });
  (async()=>{try{const p=await readProject();if(p){savedProject=p;showProject(p);}}catch(e){console.error(e);toast("تعذّر قراءة المشروع المحفوظ.");}if("serviceWorker"in navigator&&location.protocol!=="file:")navigator.serviceWorker.register("./sw.js").catch(()=>{});})();
})();