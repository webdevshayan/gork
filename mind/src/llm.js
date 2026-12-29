// gork-mind LLM client — daemon-identical OpenAI-compatible semantics,
// plus a key pool with automatic rotation: GORK_API_KEY + GORK_API_KEYS
// (comma-separated). On 429/401/402/403/5xx the next key is tried
// (persisted round-robin in state), so one rate-limited key never stalls
// the brain. Overlay beats env, like the daemon's configOverlay.

const TIMEOUT_MS = 60000;
const MAX_TOKENS = 1024;
const ROTATE_ON = new Set([429, 401, 402, 403]);

import { isSealed, openText } from "./seal.js";

function unseal(brain, v) {
  if (v == null) return "";
  if (isSealed(v)) return openText(brain, v) ?? "";
  return typeof v === "string" ? v : "";
}

export function getConfig(brain) {
  const overlay = brain.state.meta.configOverlay || {};
  const pick = (key, dflt) => {
    const v = key in overlay ? unseal(brain, overlay[key]) : (process.env[key] ?? dflt);
    return v == null ? dflt : v;
  };
  const keys = [
    ...new Set(
      [pick("GORK_API_KEY", ""), ...String(pick("GORK_API_KEYS", "")).split(",")]
        .map((k) => String(k).trim())
        .filter(Boolean)
    ),
  ];
  return {
    keys,
    apiKey: keys[0] || "",
    baseUrl: pick("GORK_BASE_URL", "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: pick("GORK_MODEL", "gpt-4o-mini"),
    ntfyTopic: pick("NTFY_TOPIC", ""),
    proactiveMinutes: Number(pick("GORK_PROACTIVE_MINUTES", 180)),
    quietHours: String(pick("GORK_QUIET_HOURS", "")), // "23:00-08:00" or empty
    spawnDepth: Number(pick("GORK_SPAWN_DEPTH", 3)),
    spawnHourly: Number(pick("GORK_SPAWN_HOURLY", 6)),
    remoteUrl: String(pick("GORK_REMOTE_URL", "")).replace(/\/+$/, ""), // daemon box (browser/shell/vault)
    remoteSecret: pick("GORK_REMOTE_SECRET", process.env.GORK_SECRET || ""),
  };
}

export function llmConfigured(brain) {
  const c = getConfig(brain);
  return Boolean(c.apiKey && c.baseUrl && c.model);
}

async function rawChat(cfg, body, key, timeoutMs = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const text = (await res.text()).slice(0, 500);
      const err = new Error(`provider ${res.status}: ${text}`);
      err.status = res.status;
      err.body = text;
      throw err;
    }
    return (await res.json())?.choices?.[0]?.message ?? { content: "" };
  } finally {
    clearTimeout(timer);
  }
}

// chat(messages, tools?) -> assistant message object
// { content?, tool_calls?: [{id, type:'function', function:{name, arguments(string)}}] }
// Rotates through the key pool on retryable failures, persisting the index.
export async function chat(brain, messages, tools) {
  const cfg = getConfig(brain);
  if (!llmConfigured(brain)) {
    throw new Error("GORK_API_KEY is not set on the mind");
  }
  const body = { model: cfg.model, max_tokens: MAX_TOKENS, messages };
  if (Array.isArray(tools) && tools.length) body.tools = tools;

  const n = cfg.keys.length;
  let idx = ((brain.state.meta.llmKeyIdx | 0) % n + n) % n;
  let lastErr = null;

  for (let attempt = 0; attempt < n; attempt++) {
    const key = cfg.keys[(idx + attempt) % n];
    try {
      const out = await rawChat(cfg, body, key);
      brain.state.meta.llmKeyIdx = (idx + attempt) % n; // stick with the working key
      return out;
    } catch (e) {
      lastErr = e;
      const retryable = ROTATE_ON.has(e.status) || (e.status >= 500 && e.status < 600);
      if (!retryable) {
        // 4xx that complains about tools → one retry WITHOUT tools (same key),
        // daemon parity for text-only providers
        if (body.tools && e.status && e.status >= 400 && e.status < 500 &&
            /tool|function|unsupported|unknown/i.test(e.body || "")) {
          delete body.tools;
          const out = await rawChat(cfg, body, key);
          brain.state.meta.llmKeyIdx = (idx + attempt) % n;
          return out;
        }
        throw e; // 400/404 provider-level problem — rotating keys won't help
      }
      // rotate to the next key
    }
  }
  throw lastErr ?? new Error("all provider keys failed");
}

// ntfy push — POST https://ntfy.sh/<topic>, title header, raw text body
export async function notify(brain, title, text) {
  const cfg = getConfig(brain);
  if (!cfg.ntfyTopic) return { pushed: false, reason: "no NTFY_TOPIC" };
  try {
    const res = await fetch(`https://ntfy.sh/${cfg.ntfyTopic}`, {
      method: "POST",
      headers: { title },
      body: String(text ?? "").slice(0, 4000),
    });
    return { pushed: res.ok };
  } catch (e) {
    return { pushed: false, reason: String(e.message || e) };
  }
}
