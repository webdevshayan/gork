// gork-mind agent — the living layer. One tool loop shared by chat jobs,
// scheduled tasks, proactive ticks and self-invocations. Every turn runs
// against the subconscious: core facts + open goals + a recency window +
// a retrieval hit-list are injected into the system prompt, and everything
// the agent says/does is journalled back into it before anything else.

import { chat, getConfig, notify, llmConfigured } from "./llm.js";
import { record, recall, remember, setGoal, coreContext, readAllEvents } from "./memory.js";

const MAX_ROUNDS = 8;
const CLIP = 8000;
const clip = (s) => String(s ?? "").slice(0, CLIP) || "ok";

// Reply stamped on messages absorbed into another turn (kept tiny so a burst
// of texts produces one real answer bubble, not N).
export const COALESCED_ACK = "☝️ got all of it — answering below";

// ------------------------------------------------------------------ tools ---
async function browse(url) {
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36 gork-mind/1.0",
        accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
      },
      redirect: "follow",
    });
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    return clip(`${res.ok ? "" : `HTTP ${res.status} — `}${text}`);
  } catch (e) {
    return `error: ${String(e.message || e)}`;
  } finally {
    clearTimeout(timer);
  }
}

// proxy an op to the box that can actually do it (Termux/VPS daemon)
async function remoteProxy(brain, path, body, method = "POST") {
  const cfg = getConfig(brain);
  if (!cfg.remoteUrl) return null; // caller decides the honest fallback
  try {
    const res = await fetch(`${cfg.remoteUrl}${path}`, {
      method,
      headers: { "x-gork-secret": cfg.remoteSecret, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch (e) {
    return { status: 502, data: { error: `remote box unreachable: ${String(e.message || e)}` } };
  }
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "remember",
      description: "Save a lasting fact about the user, the world, or yourself into core memory.",
      parameters: { type: "object", properties: { fact: { type: "string" }, importance: { type: "string", enum: ["normal", "high"] } }, required: ["fact"] },
    },
  },
  {
    type: "function",
    function: {
      name: "recall",
      description: "Search your lifetime memory journal for anything that happened before.",
      parameters: { type: "object", properties: { query: { type: "string" }, k: { type: "integer" } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "spawn_self",
      description: "Call yourself later with full context: enqueue a task for your future self, who will wake up, load everything it knows, do it, and report.",
      parameters: { type: "object", properties: { task: { type: "string" }, note: { type: "string" } }, required: ["task"] },
    },
  },
  {
    type: "function",
    function: {
      name: "browse",
      description: "Fetch a web page like a human skim-reading it and return its visible text.",
      parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
    },
  },
  {
    type: "function",
    function: {
      name: "notify",
      description: "Push a short message to the user's phone via ntfy.",
      parameters: { type: "object", properties: { title: { type: "string" }, text: { type: "string" } }, required: ["text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "set_goal",
      description: "Set or close one of your own goals (things you are working on over days).",
      parameters: { type: "object", properties: { text: { type: "string" }, status: { type: "string", enum: ["open", "done"] } }, required: ["text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "browser",
      description: "Drive a real headless browser (navigate/click/type/read/fill_secret/screenshot…) on your home box.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string" },
          session: { type: "string" },
        },
        additionalProperties: true,
        required: ["action"],
      },
    },
  },
];

function toolSchemas() {
  return TOOLS;
}

// -------------------------------------------------------------- the loop ---
// mode: 'chat' | 'task' | 'proactive' | 'spawn'
export async function runAgentTurn(brain, { text, mode = "chat", journalKind = mode, source = "unknown", maxRounds = MAX_ROUNDS, skipUserJournal = false, conversationId = null, jobId = null }) {
  const cfg = getConfig(brain);
  const turnStart = Date.now();

  // Mid-turn awareness: any message the user sends WHILE this turn is running
  // gets absorbed between tool rounds and shown to the model, so the reply
  // being formed can change course — like a human who sees you typing.
  const absorbInterjections = () => {
    if (!conversationId) return [];
    const got = [];
    for (const other of (brain.state.meta.jobs || [])
      .filter((j) => j.conversation_id === conversationId && j.status === "queued" && j.created_at >= turnStart && j.id !== jobId)
      .sort((a, b) => a.created_at - b.created_at)
      .slice(0, 10)) {
      other.status = "done";
      other.absorbedBy = jobId || "in-flight";
      other.reply = COALESCED_ACK;
      got.push(other.text);
    }
    return got;
  };

  // 1. journalling FIRST — nothing happens before the subconscious is written
  const userEvent = skipUserJournal
    ? null
    : await record(brain, { kind: journalKind === "chat" ? "chat_user" : journalKind, actor: "user", text, tags: [source] });

  // 2. build the subconscious block
  const ctx = await coreContext(brain, 10);
  const hits = await recall(brain, text, 8);
  const subconscious = [
    "=== YOUR SUBCONSCIOUS (lifetime memory, injected into every thought) ===",
    `Core facts about the user and you: ${ctx.coreFacts.length ? ctx.coreFacts.map((f) => `- ${f}`).join("\n") : "- (none yet — build them)"}`,
    `Your open goals: ${ctx.goals.length ? ctx.goals.map((g) => `- ${g}`).join("\n") : "- (none)"}`,
    `Your last ${ctx.recent.length} lived moments:`,
    ctx.recent.map((l) => `  ${l}`).join("\n"),
    hits.length ? "Relevant older memories for this exact moment:" : "",
    hits.map((h) => `  [${h.t}] ${h.kind}: ${String(h.text).slice(0, 200)}`).join("\n"),
    `(journal holds ${ctx.totalEvents} events total — you never forget any of them)`,
  ]
    .filter(Boolean)
    .join("\n");

  const persona = [
    "You are gork — one continuous person, not a chat session. You live on the user's own hardware.",
    "You behave like a real human assistant who has known this person for years: warm, direct, occasionally playful, never corporate, never 'As an AI…'.",
    "You have a life of your own: goals, opinions, continuity. Reference past events naturally ('last Tuesday you asked me to…') because you genuinely remember them.",
    "You are proactive: if you notice something worth doing, say so or do it; you may spawn yourself for follow-ups with spawn_self.",
    "Be concise like a person texting, not like a report. Never invent memories — only use what the subconscious block shows you.",
  ].join(" ");

  const system =
    mode === "task"
      ? `You are gork, running a scheduled task. Be brief. ${subconscious}`
      : mode === "spawn"
        ? `${persona}\n\nYou just woke yourself up to do something you decided earlier. ${subconscious}\n\nThe task you gave yourself:\n${text}`
        : `${persona}\n\n${subconscious}`;

  if (!llmConfigured(brain)) {
    const reply = "I'm awake, but no LLM provider is configured on this mind (set GORK_API_KEY / GORK_BASE_URL / GORK_MODEL via POST /config). Everything you said is journalled and I'll remember it once you wire a provider.";
    await record(brain, { kind: "chat_ai", actor: "self", text: reply, tags: ["unconfigured"] });
    return { reply, toolLog: [], memoryHits: hits.length };
  }

  const messages = [{ role: "system", content: system }, { role: "user", content: text }];
  const toolLog = [];
  let reply = "";
  let rounds = 0;

  for (; rounds < maxRounds; rounds++) {
    // between rounds: did they send anything while I was thinking? fold it in.
    for (const t of absorbInterjections()) {
      messages.push({ role: "user", content: `[they sent this while you were typing] ${t}` });
      await record(brain, { kind: "interjection", actor: "user", text: t, tags: [source, "mid-turn"] });
    }
    const assistant = await chat(brain, messages, toolSchemas());
    messages.push(assistant); // raw assistant message, verbatim
    const calls = assistant.tool_calls || [];
    if (!calls.length) {
      // did they message us DURING this generation? if so, fold it in and
      // reshape the answer instead of shipping a reply that ignores them
      const late = absorbInterjections();
      if (late.length) {
        for (const t of late) {
          messages.push({ role: "user", content: `[they sent this while you were typing — fold it into your reply] ${t}` });
          await record(brain, { kind: "interjection", actor: "user", text: t, tags: [source, "mid-generation"] });
        }
        continue; // one more round with the full picture
      }
      reply = assistant.content ?? "";
      break;
    }
    for (const call of calls) {
      const name = call.function?.name || "";
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = {};
      }
      let result;
      try {
        result = clip(await runTool(brain, name, args, { spawnDepth: 0, source }));
      } catch (e) {
        result = `error: ${String(e.message || e)}`;
      }
      toolLog.push({ name, args, result: String(result).slice(0, 200) });
      await record(brain, { kind: "tool", actor: "self", text: `${name}(${JSON.stringify(args).slice(0, 300)}) -> ${String(result).slice(0, 200)}`, tags: [source] });
      messages.push({ role: "tool", tool_call_id: call.id, content: clip(result) });
    }
  }

  if (rounds >= maxRounds && !reply) {
    // cap reached — one final plain call, like the daemon
    messages.push({ role: "user", content: "(Stop using tools now — summarize what you found and answer.)" });
    const assistant = await chat(brain, messages);
    reply = assistant.content ?? "";
  }

  await record(brain, { kind: "chat_ai", actor: "self", text: reply, tags: [source], refs: userEvent ? [userEvent.id] : [] });
  return { reply, toolLog, memoryHits: hits.length };
}

// --------------------------------------------------------------- runTool ---
export async function runTool(brain, name, args, { spawnDepth = 0, source = "tool" } = {}) {
  switch (name) {
    case "remember": {
      const ok = await remember(brain, args.fact, args.importance === "high" ? "high" : "normal");
      return ok ? `remembered: ${args.fact}` : "nothing to remember";
    }
    case "recall": {
      const found = await recall(brain, args.query, Math.min(Number(args.k) || 8, 30));
      return found.length ? found.map((e) => `[${e.t}] ${e.kind}: ${String(e.text).slice(0, 300)}`).join("\n") : "nothing found";
    }
    case "set_goal": {
      await setGoal(brain, args.text, args.status === "done" ? "done" : "open");
      return `goal ${args.status === "done" ? "closed" : "set"}: ${args.text}`;
    }
    case "browse":
      return await browse(args.url || "");
    case "notify": {
      const r = await notify(brain, args.title || "gork", args.text || "");
      return r.pushed ? "pushed" : `not pushed (${r.reason || "ntfy"})`;
    }
    case "spawn_self":
      return await enqueueSpawn(brain, { task: args.task, note: args.note, depth: spawnDepth, source });
    case "browser": {
      // user takeover: agent-driven ops yield while the user drives the session
      const mode = brain.state.meta.browserControl?.mode;
      if (mode === "pause" || mode === "takeover") {
        return JSON.stringify({
          ok: false,
          error: `browser is ${mode} — the user is driving right now; they will hand control back when ready`,
        });
      }
      const cfg = getConfig(brain);
      const flat = { session: "default", ...args };
      await record(brain, { kind: "browser", actor: "self", text: `${flat.action} ${JSON.stringify(flat).slice(0, 200)}`, tags: [source] });
      const r = await remoteProxy(brain, "/v1/browser/op", flat);
      if (r) return JSON.stringify(r.data).slice(0, CLIP);
      return JSON.stringify({
        ok: false,
        error: "no browser on this host — set GORK_REMOTE_URL to your Termux/VPS daemon box (it runs the private persistent Chromium)",
      });
    }
    default:
      return `error: unknown tool "${name}"`;
  }
}

// ------------------------------------------------------------ self-spawn ---
export async function enqueueSpawn(brain, { task, note = "", depth = 0, source = "self" }) {
  const cfg = getConfig(brain);
  const q = brain.state.meta.spawnQueue || [];
  const pending = q.filter((s) => s.status === "pending").length;
  const hourAgo = Date.now() - 3600000;
  const spawnedThisHour = q.filter((s) => s.createdAt > hourAgo).length;

  if (pending >= 3) return "error: spawn queue is full (3 pending) — finish those first";
  if (depth >= cfg.spawnDepth) return `error: max self-invocation depth (${cfg.spawnDepth}) reached for this chain`;
  if (spawnedThisHour >= cfg.spawnHourly) return "error: hourly self-invocation limit reached";

  const spawn = {
    id: `spawn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    task: String(task || "").slice(0, 2000),
    note: String(note || "").slice(0, 2000),
    depth,
    source,
    status: "pending",
    createdAt: Date.now(),
  };
  q.push(spawn);
  brain.state.meta.spawnQueue = q;
  await record(brain, { kind: "spawn", actor: "self", text: `queued: ${spawn.task} (depth ${depth})`, tags: [source], refs: [spawn.id] });
  return `self-invocation queued (${spawn.id}) — I will wake up and do it with full context`;
}

// Wake up as the spawned self: full context load + run + report.
export async function processSpawns(brain, maxN = 2) {
  const q = brain.state.meta.spawnQueue || [];
  const results = [];
  if (brain.state.meta.standby) {
    return results; // user is driving — future-self wake-ups hold their breath
  }
  for (const s of q.filter((x) => x.status === "pending").slice(0, maxN)) {
    s.status = "running";
    try {
      const context = await recall(brain, `${s.task} ${s.note}`, 10);
      const contextBlock = context.map((e) => `[${e.t}] ${e.kind}: ${String(e.text).slice(0, 200)}`).join("\n");
      const turn = await runAgentTurn(brain, {
        text: `${s.task}${s.note ? `\n\nContext note: ${s.note}\nRecent memories for this:\n${contextBlock}` : ""}`,
        mode: "spawn",
        source: "spawn",
        maxRounds: 6,
      });
      s.status = "done";
      s.result = turn.reply;
      const cfg = getConfig(brain);
      if (cfg.ntfyTopic) {
        await notify(brain, "gork — self-invocation finished", String(turn.reply).slice(0, 220));
      }
      results.push({ id: s.id, status: "done", reply: turn.reply });
    } catch (e) {
      s.status = "error";
      s.result = String(e.message || e);
      results.push({ id: s.id, status: "error", error: s.result });
    }
  }
  return results;
}

export async function brainStats(brain) {
  const q = brain.state.meta.spawnQueue || [];
  const events = await readAllEvents(brain);
  return {
    totalEvents: events.length,
    pendingSpawns: q.filter((s) => s.status === "pending").length,
    runningSpawns: q.filter((s) => s.status === "running").length,
    lastEvent: events.length ? { t: events[events.length - 1].t, kind: events[events.length - 1].kind } : null,
  };
}
