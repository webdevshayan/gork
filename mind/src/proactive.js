// gork-mind proactive layer — the heartbeat. On Termux this runs every 30s
// from the internal loop; on Vercel it runs whenever /api/tick is hit
// (Vercel cron floor + a GitHub Actions heartbeat every 15 min). The tick:
//   1. process queued chat jobs (the phone's POST /v1/messages backlog)
//   2. run due scheduled tasks (daemon due-ness semantics)
//   3. process self-invocations (the agent waking itself up)
//   4. proactive review — decide whether to speak up like a person would

import { chat, getConfig, notify, llmConfigured } from "./llm.js";
import { runAgentTurn, processSpawns, enqueueSpawn, COALESCED_ACK } from "./agent.js";
import { record, remember } from "./memory.js";

function isQuietHours(cfg, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(cfg.quietHours || "");
  if (!m) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const from = Number(m[1]) * 60 + Number(m[2]);
  const to = Number(m[3]) * 60 + Number(m[4]);
  return from <= to ? mins >= from && mins < to : mins >= from || mins < to; // overnight window
}

function isDue(task, nowMs = Date.now()) {
  if (task.enabled === false) return false;
  if (task.lastRun == null) return true;
  return nowMs - task.lastRun >= (task.repeatMinutes || 60) * 60000;
}

// ------------------------------------------------------------- chat jobs ---
// One job, end to end. Exported so poll-driven handlers (serverless) can kick
// a queued job inline the moment the phone asks for it.
//
// COALESCING (fewer provider calls, human-like single replies): when several
// messages land in one conversation, only the LAST one gets a generation turn —
// the earlier ones are absorbed into that same turn (visible to the model) and
// marked done without their own reply. One burst of texts -> one provider call
// -> one bubble, exactly like a person answering a stack of messages at once.
export async function processOneJob(brain, job) {
  try {
    // absorb the WHOLE burst of this conversation, whichever end we anchored on
    // (the phone polls its newest message first, so the anchor may be the LAST
    // message — earlier ones are folded in chronologically around it)
    const others = (brain.state.meta.jobs || [])
      .filter((j) => j.conversation_id === job.conversation_id && j.status === "queued" && j.id !== job.id)
      .sort((a, b) => a.created_at - b.created_at)
      .slice(0, 10);
    const transcript = [{ created_at: job.created_at, text: job.text, self: true }]
      .concat(others.map((o) => ({ created_at: o.created_at, text: o.text, self: false })))
      .sort((a, b) => a.created_at - b.created_at);
    for (const other of others) {
      other.status = "done";
      other.absorbedBy = job.id;
      other.reply = COALESCED_ACK; // phone pollers unstick; the real answer is the one bubble below
    }
    const text =
      transcript.length > 1
        ? transcript.map((p) => (p.self ? p.text : `[they also sent this while you were typing]\n${p.text}`)).join("\n\n")
        : job.text;
    const turn = await runAgentTurn(brain, {
      text,
      mode: "chat",
      source: `conv:${job.conversation_id}`,
      skipUserJournal: true,
      conversationId: job.conversation_id,
      jobId: job.id,
    });
    job.status = "done";
    job.reply = turn.reply;
    job.finished_at = Date.now();
    const cfg = getConfig(brain);
    const seen = brain.state.meta.seen?.[job.conversation_id];
    const alreadyRead = seen && seen.lastSeenAtMs > job.created_at;
    if (cfg.ntfyTopic && !alreadyRead) {
      const preview = String(turn.reply)
        .split("\n")
        .filter((l) => l.trim())
        .slice(0, 3)
        .join("\n")
        .slice(0, 220);
      await notify(brain, "gork — response ready", preview || "…");
    }
    return { id: job.id, status: "done" };
  } catch (e) {
    job.status = "error";
    job.reply = `Task failed: ${String(e.message || e)}`;
    job.finished_at = Date.now();
    return { id: job.id, status: "error" };
  }
}

export async function processQueuedJobs(brain, maxN = 3) {
  const results = [];
  const jobs = brain.state.meta.jobs || [];
  // a conversation with a turn IN FLIGHT owns its new messages — the live turn
  // absorbs them between rounds; starting a second turn here would race it
  const runningConvs = new Set(jobs.filter((j) => j.status === "running").map((j) => j.conversation_id));
  for (const job of jobs.filter((j) => j.status === "queued").slice(0, maxN)) {
    if (job.status !== "queued") continue; // absorbed into an earlier turn while we walked the list
    if (runningConvs.has(job.conversation_id)) continue;
    job.status = "running";
    results.push(await processOneJob(brain, job));
  }
  return results;
}

// ---------------------------------------------------------- scheduled run ---
export async function runDueTasks(brain) {
  const cfg = getConfig(brain);
  const now = Date.now();
  const due = brain.state.tasks.filter((t) => isDue(t, now));
  let ran = 0;
  for (const task of due) {
    let result;
    try {
      const turn = await runAgentTurn(brain, { text: task.prompt, mode: "task", source: `task:${task.id}` });
      result = turn.reply;
    } catch (e) {
      result = `Task failed: ${String(e.message || e)}`;
    }
    task.lastRun = now; // marked ran even on failure — daemon semantics
    ran += 1;
    if (cfg.ntfyTopic) await notify(brain, `gork: ${task.title || "task"}`, String(result).slice(0, 4000));
    await record(brain, { kind: "task_run", actor: "self", text: `${task.title || task.id}: ${String(result).slice(0, 300)}`, tags: ["task"] });
  }
  return ran;
}

// ------------------------------------------------------- proactive review ---
export async function proactiveReview(brain) {
  const cfg = getConfig(brain);
  const meta = brain.state.meta;
  const now = Date.now();
  const last = meta.lastProactive || 0;
  if (meta.standby) return { spoke: false, reason: "standby — user is driving" };
  if (now - last < cfg.proactiveMinutes * 60000) return { spoke: false, reason: "too soon" };
  if (isQuietHours(cfg)) return { spoke: false, reason: "quiet hours" };
  if (!llmConfigured(brain)) return { spoke: false, reason: "no provider" };

  meta.lastProactive = now;
  const prompt = [
    "You are gork, reviewing your own life for a moment. Look at your subconscious: recent events, goals, facts.",
    "Decide whether a real human assistant who genuinely cares would reach out right now.",
    "Rules: at most ONE short message (1-2 sentences, like a person texting). It must reference something real from memory or make a concrete useful offer — never generic 'how are you?'.",
    "If nothing genuinely worth saying, stay quiet.",
    'Reply with STRICT JSON only: {"say": "message or null", "spawn": "task to wake yourself for, or null", "remember": "fact worth keeping, or null"}',
  ].join(" ");

  try {
    const assistant = await chat(brain, [
      { role: "system", content: "You are gork's self-review loop. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ]);
    const content = String(assistant.content || "");
    const match = /\{[\s\S]*\}/.exec(content);
    const parsed = match ? JSON.parse(match[0]) : {};
    const say = typeof parsed.say === "string" && parsed.say.trim() ? parsed.say.trim() : null;
    const spawn = typeof parsed.spawn === "string" && parsed.spawn.trim() ? parsed.spawn.trim() : null;
    const fact = typeof parsed.remember === "string" && parsed.remember.trim() ? parsed.remember.trim() : null;

    if (fact) await remember(brain, fact);
    let spawnResult = null;
    if (spawn) spawnResult = await enqueueSpawn(brain, { task: spawn, note: "proactive self-review", source: "proactive" });
    if (say) {
      await notify(brain, "gork", say);
      await record(brain, { kind: "proactive", actor: "self", text: say, tags: ["spoke"] });
      return { spoke: true, say, spawnResult };
    }
    await record(brain, { kind: "proactive", actor: "self", text: "reviewed my life, stayed quiet", tags: ["quiet"] });
    return { spoke: false, reason: "nothing worth saying", spawnResult };
  } catch (e) {
    await record(brain, { kind: "proactive", actor: "self", text: `review failed: ${String(e.message || e)}`, tags: ["error"] });
    return { spoke: false, reason: "error" };
  }
}

// ------------------------------------------------------------------ tick ---
export async function tick(brain) {
  const jobs = await processQueuedJobs(brain, 3);
  const spawns = await processSpawns(brain, 2);
  const ran = await runDueTasks(brain);
  const review = await proactiveReview(brain);
  return { jobs, spawns, ran, review };
}
