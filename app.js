(() => {
  "use strict";
  const DB="musawwir-intake-v1", STORE="projects", KEY="current";
  const $=id=>document.getElementById(id);
  let selectedFile=null, savedProject=null, worker=null, busy=false, mediaPreviewUrl=null;

  function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  async function storeValue(value){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(value,KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
  async function readValue(){const db=await openDB();return new Promise((resolve,reject)=>{const req=db.transaction(STORE,"readonly").objectStore(STORE).get(KEY);req.onsuccess=()=>{db.close();resolve(req.result||null);};req.onerror=()=>{db.close();reject(req.error);};});}
  async function clearValue(){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
  function toast(msg){$("toast").textContent=msg;}
  function validYoutube(value){try{const u=new URL(value);return ["youtube.com","www.youtube.com","m.youtube.com","youtu.be","www.youtu.be"].includes(u.hostname);}catch{return false;}}
  function refresh(){const link=$("youtubeUrl").value.trim();$("startBtn").disabled=!(selectedFile||validYoutube(link));}
  function setFile(file){selectedFile=file||null;$("fileName").textContent=file?file.name+" — "+(file.type||"نوع ملف غير معروف"):"لم يتم اختيار ملف بعد";if(file)$("youtubeUrl").value="";refresh();}
  $("sourceFile").addEventListener("change",e=>setFile(e.target.files[0]));
  $("youtubeUrl").addEventListener("input",()=>{if($("youtubeUrl").value.trim())setFile(null);refresh();});

  $("startBtn").addEventListener("click",async()=>{
    const link=$("youtubeUrl").value.trim();
    if(!selectedFile&&!validYoutube(link)){toast("اختر ملفاً أو أدخل رابط يوتيوب صحيحاً.");return;}
    const btn=$("startBtn");btn.disabled=true;btn.textContent="جارٍ حفظ المشروع…";
    try{
      const record={version:2,title:$("projectTitle").value.trim()||selectedFile?.name||"مشروع شعري جديد",createdAt:new Date().toISOString(),sourceType:selectedFile?(selectedFile.type.startsWith("video/")?"video":"audio"):"youtube",sourceName:selectedFile?.name||"",sourceMime:selectedFile?.type||"",sourceBlob:selectedFile||null,youtubeUrl:link,lyrics:$("lyricsText").value.trim(),transcriptText:$("lyricsText").value.trim(),segments:[],transcriptionStatus:"not_started"};
      await storeValue(record);savedProject=record;showProject(record);toast("");
    }catch(err){console.error(err);toast("تعذّر حفظ الملف. قد يكون حجمه أكبر من المساحة المتاحة في المتصفح.");}
    finally{btn.innerHTML='حفظ المصدر وبدء المشروع <span>←</span>';refresh();}
  });

  function showProject(p){
    $("projectPanel").hidden=false;
    const preview=$("mediaPreview");
    preview.replaceChildren();
    preview.hidden=!p.sourceBlob;
    if(mediaPreviewUrl){URL.revokeObjectURL(mediaPreviewUrl);mediaPreviewUrl=null;}
    if(p.sourceBlob){
      mediaPreviewUrl=URL.createObjectURL(p.sourceBlob);
      const media=document.createElement(p.sourceType==="video"?"video":"audio");
      media.controls=true;media.preload="metadata";media.src=mediaPreviewUrl;
      preview.append(media);
    }
    $("projectStatus").textContent="تم حفظ المصدر. "+(p.transcriptionStatus==="done"?"اكتمل التفريغ الأولي؛ النص يحتاج مراجعة.":"يمكنك بدء استخراج النص.");
    const source=p.sourceType==="youtube"?"رابط يوتيوب محفوظ: "+p.youtubeUrl:"الملف: "+p.sourceName+" ("+p.sourceType+")";
    $("savedSource").textContent=source;
    $("transcriptionSection").hidden=p.sourceType==="youtube"&&!p.lyrics;
    $("transcribeBtn").hidden=!p.sourceBlob;
    $("transcriptText").value=p.transcriptText||p.lyrics||"";
    if(p.sourceType==="youtube"){
      $("transcriptionNote").textContent="لأسباب تقنية وحقوقية، لا يستطيع هذا الموقع الثابت استخراج صوت فيديو يوتيوب مباشرة. ارفع ملف الصوت أو الفيديو نفسه لتشغيل التفريغ المحلي.";
    }else{
      $("transcriptionNote").textContent=p.transcriptionStatus==="done"?"تم حفظ التفريغ الأولي. راجع الأبيات وصحح ما يلزم.":"لم يُستخرج النص بعد.";
    }
    if(p.transcriptionStatus==="done")$("stageTranscript").classList.add("done");
    $("projectPanel").scrollIntoView({behavior:"smooth",block:"start"});
  }

  function updateEngineStatus(message,progress=null){
    $("engineProgress").hidden=false;$("engineStatus").textContent=message;
    $("progressFill").style.width=progress===null?"22%":Math.max(3,Math.min(100,progress*100))+"%";
    $("progressFill").classList.toggle("indeterminate",progress===null);
  }
  function setBusy(value){busy=value;$("transcribeBtn").disabled=value;$("transcribeBtn").textContent=value?"جارٍ تفريغ التسجيل…":"إعادة استخراج النص من التسجيل";}
  function getWorker(){
    if(worker)return worker;
    worker=new Worker("./transcriber.worker.js",{type:"module"});
    worker.addEventListener("message",handleWorkerMessage);
    worker.addEventListener("error",event=>{updateEngineStatus("حدث خطأ في محرك التفريغ: "+event.message);setBusy(false);});
    return worker;
  }

  async function decodeToWhisperPcm(file){
    if(!("AudioContext"in window)&&!("webkitAudioContext"in window))throw new Error("المتصفح لا يدعم معالجة الصوت المطلوبة.");
    if(file.size>350*1024*1024)throw new Error("حجم الملف أكبر من الحد الآمن لهذه النسخة (350 ميغابايت).");
    const Ctor=window.AudioContext||window.webkitAudioContext;
    const context=new Ctor();
    try{
      updateEngineStatus("قراءة الصوت من الملف…");
      const buffer=await file.arrayBuffer();
      const decoded=await context.decodeAudioData(buffer.slice(0));
      const duration=decoded.duration;
      if(duration>1800)throw new Error("مدة التسجيل تتجاوز 30 دقيقة في هذه النسخة التجريبية. نحتاج إلى تقسيمه قبل معالجته بأمان على الهاتف.");
      const frames=decoded.length;
      const mono=new Float32Array(frames);
      const channels=[];
      for(let c=0;c<decoded.numberOfChannels;c++)channels.push(decoded.getChannelData(c));
      for(let i=0;i<frames;i++){let sum=0;for(let c=0;c<channels.length;c++)sum+=channels[c][i]||0;mono[i]=sum/channels.length;}
      const inputRate=decoded.sampleRate, outputRate=16000;
      if(inputRate===outputRate)return mono;
      const outLength=Math.round(mono.length*outputRate/inputRate), output=new Float32Array(outLength), ratio=inputRate/outputRate;
      for(let i=0;i<outLength;i++){const pos=i*ratio, left=Math.floor(pos), right=Math.min(left+1,mono.length-1), fraction=pos-left;output[i]=mono[left]*(1-fraction)+mono[right]*fraction;}
      return output;
    }catch(error){
      if(error instanceof Error&&error.message.includes("مدة التسجيل"))throw error;
      throw new Error("لم أستطع استخراج الصوت من هذا الملف. جرّب ملف MP3 أو WAV أو M4A أو MP4 بصوت واضح.");
    }finally{await context.close().catch(()=>{});}
  }

  async function startTranscription(){
    if(busy||!savedProject?.sourceBlob)return;
    setBusy(true);updateEngineStatus("بدء تجهيز التسجيل…");
    try{
      const file=new File([savedProject.sourceBlob],savedProject.sourceName||"poem-audio",{type:savedProject.sourceMime||"audio/mpeg"});
      const pcm=await decodeToWhisperPcm(file);
      updateEngineStatus("إرسال الصوت إلى محرك Whisper المحلي…");
      getWorker().postMessage({type:"transcribe",audio:pcm},[pcm.buffer]);
    }catch(error){
      updateEngineStatus(error.message||"تعذّر تجهيز الصوت.");setBusy(false);
    }
  }

  async function handleWorkerMessage(event){
    const data=event.data||{};
    if(data.type==="status")updateEngineStatus(data.message);
    if(data.type==="model-progress"){
      const percent=Number.isFinite(data.progress)?data.progress:null;
      updateEngineStatus(percent===null?"تنزيل نموذج التعرف على الكلام…":"تنزيل نموذج التعرف على الكلام… "+Math.round(percent*100)+"%",percent);
    }
    if(data.type==="model-ready")updateEngineStatus("تم تجهيز النموذج. يجري الآن تفريغ التسجيل…");
    if(data.type==="done"){
      $("transcriptText").value=data.text||"";
      savedProject.transcriptText=data.text||"";
      savedProject.segments=Array.isArray(data.segments)?data.segments:[];
      savedProject.transcriptionStatus="done";
      savedProject.transcriptionModel=data.model||"onnx-community/whisper-tiny";
      try{
        await storeValue(savedProject);
        $("stageTranscript").classList.add("done");
        $("projectStatus").textContent="اكتمل التفريغ الآلي الأولي؛ راجع النص قبل اعتماده.";
        const words=(data.text||"").trim().split(/\s+/).filter(Boolean).length;
        $("transcriptionNote").textContent="اكتمل التفريغ الأولي — "+words+" كلمة، "+savedProject.segments.length+" مقطعاً زمنياً تقريبياً. هذا ليس ضماناً لاكتمال كل بيت.";
        updateEngineStatus("اكتمل التفريغ. راجع النص واحفظ تصحيحاتك.",1);
      }catch(error){updateEngineStatus("اكتمل التفريغ لكن تعذّر حفظ النص: "+error.message);}
      setBusy(false);
    }
    if(data.type==="error"){updateEngineStatus("تعذّر التفريغ: "+data.message);setBusy(false);}
  }

  $("transcribeBtn").addEventListener("click",startTranscription);
  $("saveTranscriptBtn").addEventListener("click",async()=>{
    if(!savedProject)return;
    savedProject.transcriptText=$("transcriptText").value.trim();
    savedProject.transcriptionStatus=savedProject.transcriptionStatus==="done"?"reviewed":"text_provided";
    try{
      await storeValue(savedProject);
      $("transcriptionNote").textContent="حُفظ النص على جهازك. ستظل مراجعة الأبيات ضرورية قبل التحليل.";
      $("projectStatus").textContent="تم حفظ نص القصيدة؛ التحليل الأدبي لم يبدأ بعد.";
      $("stageTranscript").classList.add("done");
      toast("تم حفظ النص.");
    }catch(error){toast("تعذّر حفظ النص: "+error.message);}
  });
  $("copyTranscriptBtn").addEventListener("click",async()=>{
    const value=$("transcriptText").value;
    if(!value){toast("لا يوجد نص لنسخه.");return;}
    try{await navigator.clipboard.writeText(value);toast("تم نسخ النص.");}
    catch(_){$("transcriptText").select();toast("حدّد النص وانسخه من القائمة.");}
  });
  $("newProjectBtn").addEventListener("click",async()=>{
    if(!confirm("إنشاء مشروع جديد؟ سيُحذف سجل المشروع الحالي من هذا المتصفح."))return;
    try{await clearValue();}catch(error){toast("تعذّر حذف المشروع السابق.");return;}
    savedProject=null;selectedFile=null;if(mediaPreviewUrl){URL.revokeObjectURL(mediaPreviewUrl);mediaPreviewUrl=null;}$("mediaPreview").replaceChildren();$("mediaPreview").hidden=true;$("sourceFile").value="";$("youtubeUrl").value="";$("lyricsText").value="";$("projectTitle").value="";$("fileName").textContent="لم يتم اختيار ملف بعد";$("projectPanel").hidden=true;$("engineProgress").hidden=true;refresh();window.scrollTo({top:0,behavior:"smooth"});
  });

  (async()=>{
    try{const p=await readValue();if(p){savedProject=p;showProject(p);}}
    catch(error){console.error(error);toast("تعذّر قراءة المشروع المحفوظ.");}
    if("serviceWorker"in navigator&&location.protocol!=="file:")navigator.serviceWorker.register("./sw.js").catch(()=>{});
  })();
})();