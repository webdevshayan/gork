// gork-mind LLM client — daemon-identical OpenAI-compatible semantics.
// POST <GORK_BASE_URL>/chat/completions with {model, max_tokens:1024,
// messages, tools?}; 60s timeout; on a 4xx complaining about tools, retry
// once without tools (text-only providers). Overlay beats env, like the
// daemon's configOverlay.

const TIMEOUT_MS = 60000;
const MAX_TOKENS = 1024;

export function getConfig(brain) {
  const overlay = brain.state.meta.configOverlay || {};
  const pick = (key, dflt) => overlay[key] ?? process.env[key] ?? dflt;
  return {
    apiKey: pick("GORK_API_KEY", ""),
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

async function rawChat(cfg, body, timeoutMs = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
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
export async function chat(brain, messages, tools) {
  const cfg = getConfig(brain);
  if (!llmConfigured(brain)) {
    throw new Error("GORK_API_KEY is not set on the mind");
  }
  const body = { model: cfg.model, max_tokens: MAX_TOKENS, messages };
  if (Array.isArray(tools) && tools.length) body.tools = tools;
  try {
    return await rawChat(cfg, body);
  } catch (e) {
    // text-only provider fallback — daemon does the same one-shot retry
    if (body.tools && e.status && e.status >= 400 && e.status < 500 &&
        /tool|function|unsupported|unknown/i.test(e.body || "")) {
      delete body.tools;
      return await rawChat(cfg, body);
    }
    throw e;
  }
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
