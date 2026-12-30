"use strict";

/* Text answers from the existing GEMINI_API_KEY. If a model is busy, slow or
   returns nothing, the next one is tried within the same time budget. */

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
const FINAL = new Set(["AUTH_FAILED", "BILLING", "REGION_UNSUPPORTED", "INVALID_REQUEST"]);

function reasonFor(status, message) {
  if ([401, 403].includes(status) || /api.key.*(invalid|expired|not valid|leaked)/i.test(message)) return "AUTH_FAILED";
  if (/location is not supported/i.test(message)) return "REGION_UNSUPPORTED";
  if (/billing/i.test(message) && status !== 429) return "BILLING";
  if (status === 429) return "RATE_LIMIT";
  if (status === 404) return "MODEL_UNAVAILABLE";
  if (status === 400) return "INVALID_REQUEST";
  return "UNAVAILABLE";
}

/* Netlify sets the base URL together with its own key; an owner's key goes to Google. */
const base = () =>
  (process.env.GOOGLE_GEMINI_BASE_URL?.trim() || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");

async function attempt(model, key, body, ms) {
  try {
    const r = await fetch(`${base()}/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body,
      signal: AbortSignal.timeout(ms)
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) return { reason: reasonFor(r.status, String(data?.error?.message || "")), status: r.status };
    const candidate = data?.candidates?.[0];
    const answer = (candidate?.content?.parts || [])
      .filter(part => !part?.thought).map(part => part?.text || "").join("").trim();
    if (!answer) return { reason: "NO_TEXT", status: 502 };
    return { answer, model, truncated: candidate.finishReason === "MAX_TOKENS" };
  } catch (e) {
    return ["TimeoutError", "AbortError"].includes(e?.name)
      ? { reason: "TIMEOUT", status: 504 }
      : { reason: "UNAVAILABLE", status: 502 };
  }
}

/* Resolves to {answer, model, truncated} or {reason, status}; never throws. */
async function generate({ message, instruction, budget = 40000 }) {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return { reason: "NOT_CONFIGURED", status: 503 };
  const body = JSON.stringify({
    system_instruction: { parts: [{ text: instruction }] },
    contents: [{ role: "user", parts: [{ text: message }] }],
    generationConfig: { temperature: 0.6, topP: 0.9, maxOutputTokens: 2048 }
  });
  const end = Date.now() + budget;
  let result = { reason: "TIMEOUT", status: 504 };
  for (const [i, model] of MODELS.entries()) {
    const left = end - Date.now();
    if (left < 1000) break;
    result = await attempt(model, key, body, i < MODELS.length - 1 ? Math.min(18000, left) : left);
    if (result.answer) return result;
    console.error("BSS1815 GEMINI:", model, result.reason, result.status);
    if (FINAL.has(result.reason)) break;
  }
  return result;
}

module.exports = { generate, MODELS };
