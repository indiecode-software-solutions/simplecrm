import {
  corsHeaders,
  createServiceClients,
  getAuthenticatedCrmCaller,
  jsonResponse,
} from "../_shared/authBridge.ts";

const OPENROUTER_MODELS = [
  "google/gemini-2.5-flash",
  "openai/gpt-4o-mini",
  "google/gemini-2.0-flash-exp:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "minimax/minimax-m3.1-flash:free",
];

async function callWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 11000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const { adminClient } = createServiceClients();
    const caller = await getAuthenticatedCrmCaller(req, adminClient);
    if (!caller) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const systemPrompt = typeof body?.systemPrompt === "string" ? body.systemPrompt : "";
    const temperature = typeof body?.temperature === "number" ? body.temperature : 0.25;

    const geminiKey = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
    const openRouterKey = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();

    if (!geminiKey && !openRouterKey) {
      return jsonResponse({ fallback: true, reason: "NO_SERVER_AI_KEY" }, 200);
    }

    const formattedMessages = [
      ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
      ...rawMessages
        .filter((m: any) => m && typeof m.content === "string" && m.content.trim())
        .map((m: any) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
    ];

    if (formattedMessages.length === 0) {
      return jsonResponse({ error: "Missing messages payload" }, 400);
    }

    // Prefer direct Gemini OpenAI-compatible endpoint when GEMINI_API_KEY is configured
    if (geminiKey) {
      try {
        const res = await callWithTimeout(
          "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${geminiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "gemini-2.5-flash",
              messages: formattedMessages,
              temperature,
              max_tokens: 1800,
            }),
          },
          12000
        );

        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content?.trim() || "";
          if (text) {
            return jsonResponse({ text, model: "gemini-2.5-flash" }, 200);
          }
        }
      } catch (err) {
        console.warn("[ai-assistant] Gemini direct call failed, checking fallback:", err);
      }
    }

    if (openRouterKey) {
      for (const model of OPENROUTER_MODELS) {
        try {
          const res = await callWithTimeout(
            "https://openrouter.ai/api/v1/chat/completions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${openRouterKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://crm.indiecode.in",
                "X-Title": "simplecrm AI Co-Pilot",
              },
              body: JSON.stringify({
                model,
                messages: formattedMessages,
                temperature,
                max_tokens: 1600,
              }),
            },
            9500
          );

          if (!res.ok) {
            if ([401, 402, 429, 500, 502, 503, 504].includes(res.status)) {
              continue;
            }
            continue;
          }

          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content?.trim() || "";
          if (text) {
            return jsonResponse({ text, model }, 200);
          }
        } catch {
          // Try next model on network/timeout
          continue;
        }
      }
    }

    return jsonResponse({ fallback: true, reason: "UPSTREAM_UNAVAILABLE" }, 200);
  } catch (err: any) {
    console.error("[ai-assistant] Unhandled error:", err);
    return jsonResponse(
      { fallback: true, reason: err?.message || "INTERNAL_ERROR" },
      200
    );
  }
});
