"use strict";

/*
 * Arabic speech transcription runs locally in the browser.
 * The audio file and transcript are never uploaded to a transcription server.
 * Model weights are downloaded from Hugging Face on first use and cached by
 * the browser. The user needs an internet connection for that first download.
 */
let transcriberPromise = null;
let activeModel = null;

function send(type, data = {}) {
  self.postMessage({ type, ...data });
}

async function getTranscriber() {
  if (transcriberPromise) return transcriberPromise;
  transcriberPromise = (async () => {
    send("status", { message: "تحميل محرك التفريغ لأول مرة…" });
    const { pipeline, env } = await import(
      "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2"
    );
    env.allowLocalModels = false;
    env.useBrowserCache = true;

    let device = "wasm";
    try {
      if (navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) device = "webgpu";
      }
    } catch (_) {
      device = "wasm";
    }

    send("status", {
      message: device === "webgpu"
        ? "جهازك يدعم التسريع الرسومي؛ جارٍ تجهيز المحرك…"
        : "جارٍ تجهيز محرك التفريغ على المعالج…"
    });

    const model = "onnx-community/whisper-tiny";
    activeModel = model;
    try {
      return await pipeline("automatic-speech-recognition", model, {
        device,
        dtype: device === "webgpu" ? "fp16" : "q8",
        progress_callback(info) {
          if (info.status === "progress") {
            send("model-progress", {
              file: info.file || "",
              progress: info.total ? info.loaded / info.total : null
            });
          } else if (info.status === "initiate") {
            send("status", { message: "تنزيل نموذج التفريغ: " + (info.file || "ملفات النموذج") });
          }
        }
      });
    } catch (firstError) {
      if (device !== "webgpu") throw firstError;
      send("status", { message: "تعذّر التسريع الرسومي؛ سنحاول بالمعالج…" });
      return await pipeline("automatic-speech-recognition", model, {
        device: "wasm",
        dtype: "q8",
        progress_callback(info) {
          if (info.status === "progress") {
            send("model-progress", {
              file: info.file || "",
              progress: info.total ? info.loaded / info.total : null
            });
          }
        }
      });
    }
  })();
  try {
    return await transcriberPromise;
  } catch (error) {
    transcriberPromise = null;
    activeModel = null;
    throw error;
  }
}

self.addEventListener("message", async (event) => {
  const data = event.data || {};
  if (data.type !== "transcribe") return;
  try {
    const audio = data.audio;
    if (!(audio instanceof Float32Array) || audio.length === 0) {
      throw new Error("لم يصل صوت صالح إلى محرك التفريغ.");
    }
    send("status", { message: "تجهيز نموذج التعرف على الكلام…" });
    const asr = await getTranscriber();
    send("model-ready", { model: activeModel });
    send("status", { message: "يجري الآن الاستماع إلى التسجيل واستخراج الكلام…" });
    const result = await asr(audio, {
      language: "arabic",
      task: "transcribe",
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true
    });
    const chunks = Array.isArray(result.chunks) ? result.chunks : [];
    const segments = chunks.map((chunk) => ({
      start: Array.isArray(chunk.timestamp) && Number.isFinite(chunk.timestamp[0]) ? chunk.timestamp[0] : 0,
      end: Array.isArray(chunk.timestamp) && Number.isFinite(chunk.timestamp[1]) ? chunk.timestamp[1] : 0,
      text: String(chunk.text || "").trim()
    })).filter((chunk) => chunk.text);
    send("done", {
      text: String(result.text || "").trim(),
      segments,
      model: activeModel
    });
  } catch (error) {
    send("error", {
      message: error instanceof Error ? error.message : String(error)
    });
  }
});
