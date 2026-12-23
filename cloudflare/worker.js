/**
 * Cloudflare Worker proxy for Al-Musawwir Al-Shi3ri.
 * Deploy this file as the Worker entry point.
 * Add AGNES_API_KEY and APP_ACCESS_CODE as Cloudflare Secrets.
 * Never place either secret in GitHub or the website's JavaScript.
 */
const ALLOWED_ORIGIN = "https://lel0altajarub-cmyk.github.io";
const API = "https://apihub.agnes-ai.com";

function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type, x-app-access-code",
      "vary": "Origin",
      "cache-control": "no-store"
    }
  });
}

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": ALLOWED_ORIGIN,
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type, x-app-access-code",
          "access-control-max-age": "86400",
          "vary": "Origin"
        }
      });
    }
    if (!env.AGNES_API_KEY || !env.APP_ACCESS_CODE) return json({ error: "لم تُضبط أسرار الخدمة بعد في Cloudflare." }, 503);
    if (!sameSecret(request.headers.get("x-app-access-code") || "", env.APP_ACCESS_CODE)) {
      return json({ error: "رمز الوصول غير صحيح." }, 401);
    }

    const url = new URL(request.url);
    let upstreamUrl, method = "POST", body = null;

    if (url.pathname === "/analyze" && request.method === "POST") {
      const input = await request.json().catch(() => null);
      if (!input || typeof input.poem !== "string" || input.poem.trim().length < 3 || input.poem.length > 30000) {
        return json({ error: "نص القصيدة غير صالح أو يتجاوز الحد المسموح." }, 400);
      }
      body = {
        model: "agnes-2.5-flash",
        temperature: 0.25,
        messages: [
          { role: "system", content: "أنت محقق أدبي متخصص في الشعر العربي. حلل النص المقدم فقط ولا تخترع أبياتاً أو تنسب معلومات غير مؤكدة. أخرج JSON صالحاً فقط بالمفاتيح: poem_title, poet_if_known, general_context, verses (مصفوفة مرتبة، لكل عنصر: verse, vocabulary (مصفوفة word/meaning), explanation, rhetoric, visual_prompt). حافظ على ترتيب كل الأسطر الشعرية ولا تسقط أي بيت. إذا كان الشطران في سطر واحد فاحتفظ بهما معاً. اجعل visual_prompt وصفاً سينمائياً بصرياً لا يتضمن كتابة عربية داخل الصورة. ميّز بين المعلومة المؤكدة والتفسير المحتمل." },
          { role: "user", content: "حلل القصيدة التالية تحليلاً أدبياً دقيقاً، مع المحافظة على جميع أبياتها وترتيبها:\n\n" + input.poem }
        ],
        response_format: { type: "json_object" }
      };
      upstreamUrl = API + "/v1/chat/completions";
    } else if (url.pathname === "/image" && request.method === "POST") {
      if (env.ENABLE_IMAGE !== "true") return json({ error: "توليد الصور متوقف احترازياً حتى نتأكد من أن حسابك يتيحه مجاناً." }, 402);
      const input = await request.json().catch(() => null);
      if (!input || typeof input.prompt !== "string" || input.prompt.length < 5 || input.prompt.length > 4000) {
        return json({ error: "وصف الصورة غير صالح." }, 400);
      }
      body = { model: "agnes-image-2.5-flash", prompt: input.prompt, n: 1, size: "2K", ratio: "16:9", response_format: "url" };
      upstreamUrl = API + "/v1/images/generations";
    } else if (url.pathname === "/video" && request.method === "POST") {
      if (env.ENABLE_VIDEO !== "true") return json({ error: "توليد الفيديو متوقف احترازياً حتى نتأكد من أن حسابك يتيحه مجاناً." }, 402);
      const input = await request.json().catch(() => null);
      if (!input || typeof input.prompt !== "string" || input.prompt.length < 5 || input.prompt.length > 4000) {
        return json({ error: "وصف الفيديو غير صالح." }, 400);
      }
      body = { model: "agnes-video-2.5-flash", prompt: input.prompt, mode: "text", seconds: "5", size: "720P", aspect_ratio: "16:9", n: 1 };
      upstreamUrl = API + "/v1/videos";
    } else if (url.pathname === "/video/status" && request.method === "GET") {
      const videoId = url.searchParams.get("video_id") || "";
      if (!/^[A-Za-z0-9_-]{4,200}$/.test(videoId)) return json({ error: "معرّف الفيديو غير صالح." }, 400);
      method = "GET";
      upstreamUrl = API + "/agnesapi?video_id=" + encodeURIComponent(videoId) + "&model_name=agnes-video-2.5-flash";
    } else {
      return json({ error: "المسار غير معروف." }, 404);
    }

    try {
      const upstream = await fetch(upstreamUrl, {
        method,
        headers: {
          "authorization": "Bearer " + env.AGNES_API_KEY,
          ...(body ? { "content-type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 5000) }; }
      return json(data, upstream.status);
    } catch (error) {
      return json({ error: "تعذر الاتصال بخدمة الذكاء الاصطناعي.", detail: String(error).slice(0, 300) }, 502);
    }
  }
};
