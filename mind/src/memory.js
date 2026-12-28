// gork-mind memory — the subconscious. Append-only lifetime journal + curated
// core (facts/goals) + keyword-overlap retrieval (no external embedding API —
// pure JS so the exact same code runs on Termux and on Vercel).
//
// "Never forget" rules:
//  - every chat turn, task run, browser op, proactive decision, spawn and note
//    is journalled with a timestamp BEFORE anything else happens
//  - the journal is append-only: compaction never deletes events, it only
//    rolls new chunk files
//  - retrieval always injects: core facts + open goals + a recency window,
//    regardless of the query

import { CHUNK_SIZE } from "./store.js";

const STOP = new Set(
  "a an the and or of to in on for with is are was were be been i you he she it we they my your this that at as by from about".split(
    " "
  )
);

function tokenize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

function journalFile(n) {
  return `journal-${String(n).padStart(5, "0")}.json`;
}

export async function record(brain, event) {
  const ev = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    t: new Date().toISOString(),
    ...event,
  };
  const { store, manifest } = brain;

  // pick / roll the target chunk
  let target = manifest.chunks[manifest.chunks.length - 1];
  if (!target || target.count >= CHUNK_SIZE) {
    target = { file: journalFile(manifest.nextChunk), count: 0 };
    manifest.chunks.push(target);
    manifest.nextChunk += 1;
  }

  const chunk = (await store.readJSON(target.file)) || { chunkId: target.file, events: [] };
  chunk.events.push(ev);
  target.count = chunk.events.length;
  manifest.totalEvents = (manifest.totalEvents || 0) + 1;

  await store.writeJSON(target.file, chunk);
  await store.writeJSON("manifest.json", manifest);
  if (brain.state.memory?.stats) brain.state.memory.stats.events = manifest.totalEvents;
  return ev;
}

export async function readAllEvents(brain) {
  const { store, manifest } = brain;
  const out = [];
  for (const c of manifest.chunks) {
    const chunk = await store.readJSON(c.file);
    if (chunk?.events) out.push(...chunk.events);
  }
  out.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return out;
}

// TF-IDF-lite retrieval: rare tokens weigh more, recent events get a boost.
export async function recall(brain, query, k = 12) {
  const events = await readAllEvents(brain);
  const qTokens = [...new Set(tokenize(query))];
  if (!qTokens.length) return events.slice(-k);

  const df = new Map();
  const tokenized = events.map((e) => {
    const toks = [...new Set(tokenize(`${e.text ?? ""} ${e.kind ?? ""} ${(e.tags || []).join(" ")}`))];
    for (const t of toks) df.set(t, (df.get(t) || 0) + 1);
    return toks;
  });
  const N = Math.max(events.length, 1);

  const scored = events.map((e, i) => {
    let score = 0;
    for (const t of qTokens) {
      const hits = tokenized[i].includes(t) ? 1 : 0;
      if (hits) score += Math.log(N / (1 + (df.get(t) || 0))) + 0.5;
    }
    const ageDays = (Date.now() - new Date(e.t).getTime()) / 86400000;
    score += Math.max(0, 1.5 - ageDays / 30); // recency boost decaying over a month
    return { event: e, score };
  });
  return scored
    .filter((s) => s.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((s) => s.event);
}

export async function remember(brain, fact, importance = "normal") {
  const mem = brain.state.memory;
  const clean = String(fact || "").trim();
  if (!clean) return false;
  if (!mem.coreFacts.some((f) => f.text.toLowerCase() === clean.toLowerCase())) {
    mem.coreFacts.push({ text: clean, importance, t: new Date().toISOString() });
    // keep core focused: most important first, cap at 40 entries
    mem.coreFacts.sort((a, b) => (b.importance === "high") - (a.importance === "high"));
    if (mem.coreFacts.length > 40) mem.coreFacts = mem.coreFacts.slice(0, 40);
  }
  await record(brain, { kind: "fact", actor: "self", text: clean, tags: ["core"] });
  return true;
}

export async function setGoal(brain, text, status = "open") {
  const goals = brain.state.memory.goals;
  const clean = String(text || "").trim();
  const existing = goals.find((g) => g.text.toLowerCase() === clean.toLowerCase());
  if (existing) {
    existing.status = status;
    existing.t = new Date().toISOString();
  } else {
    goals.push({ text: clean, status, t: new Date().toISOString() });
  }
  await record(brain, { kind: "goal", actor: "self", text: `${status}: ${clean}` });
}

// The always-present context injected into every single LLM call.
export async function coreContext(brain, k = 10) {
  const mem = brain.state.memory;
  const all = await readAllEvents(brain);
  const recent = all.slice(-k);
  const fmt = (e) => `[${e.t}] ${e.kind}: ${String(e.text).slice(0, 300)}`;
  return {
    coreFacts: mem.coreFacts.map((f) => f.text),
    goals: mem.goals.filter((g) => g.status === "open").map((g) => g.text),
    recent: recent.map(fmt),
    totalEvents: all.length,
  };
}

export function journalSummary(brain) {
  const m = brain.manifest;
  return {
    totalEvents: m.totalEvents,
    chunks: m.chunks.length,
    since: m.createdAt,
    coreFacts: brain.state.memory.coreFacts.length,
    openGoals: brain.state.memory.goals.filter((g) => g.status === "open").length,
  };
}
