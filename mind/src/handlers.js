// gork-mind contract handlers — speaks the ENTIRE daemon REST contract so the
// phone pairs with this host exactly like it pairs with a VPS daemon, plus the
// mind-only /api/* layer (agent, spawn, tick, memory, journal).
//
// Honest errors, never {ok:true} lies. Secrets: sealed AES-256-GCM, listed by
// label only, never returned by any endpoint, never logged.

import crypto from "node:crypto";
import { getConfig, llmConfigured, notify } from "./llm.js";
import { runAgentTurn, enqueueSpawn, processSpawns, brainStats } from "./agent.js";
import { runDueTasks, processQueuedJobs, proactiveReview } from "./proactive.js";
import { record, recall, remember, setGoal, readAllEvents, journalSummary } from "./memory.js";

const VERSION = "1.0.0";
const CONFIG_KEYS = ["GORK_API_KEY", "GORK_BASE_URL", "GORK_MODEL", "NTFY_TOPIC", "GORK_PORT"];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ------------------------------------------------------------- sealing ---
function sealKey(brain) {
  const secret = process.env.GORK_SEAL_KEY || process.env.GORK_SECRET || "gork-mind-dev-seal";
  return crypto.scryptSync(secret, "gork-mind-seal", 32);
}
function seal(brain, text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", sealKey(brain), iv);
  const s = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  return { s: s.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}
function open(brain, obj) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", sealKey(brain), Buffer.from(obj.iv, "base64"));
  decipher.setAuthTag(Buffer.from(obj.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(obj.s, "base64")), decipher.final()]).toString("utf8");
}

// ---------------------------------------------------------------- state ---
async function saveState(brain) {
  await brain.store.writeJSON("state.json", brain.state);
}

function jobPreview(reply) {
  return String(reply || "")
    .split("\n")
    .filter((l) => l.trim())
    .slice(0, 3)
    .join("\n")
    .slice(0, 220);
}

// ---------------------------------------------------------------- health ---
export function health(brain) {
  return {
    status: "ok",
    service: "gork-mind",
    version: VERSION,
    time: new Date().toISOString(),
    backend: brain.backend,
    persistent: brain.backend !== "mem",
    providerConfigured: llmConfigured(brain),
  };
}

// ----------------------------------------------------------------- tasks ---
export function listTasks(brain) {
  return { tasks: brain.state.tasks.map((t) => ({ ...t })) };
}

export async function saveTask(brain, body) {
  if (!body || typeof body !== "object") throw new HttpError(400, "body must be JSON");
  if (!String(body.prompt ?? "").trim()) throw new HttpError(400, "prompt is required");
  const tasks = brain.state.tasks;
  const existing = body.id ? tasks.find((t) => t.id === String(body.id)) : null;
  const task = {
    id: existing?.id ?? String(Date.now()),
    title: String(body.title ?? existing?.title ?? "Untitled"),
    prompt: String(body.prompt),
    repeatMinutes: Number.isFinite(Number(body.repeatMinutes)) ? Math.max(0, Math.round(Number(body.repeatMinutes))) : (existing?.repeatMinutes ?? 60),
    enabled: body.enabled === undefined ? (existing?.enabled ?? true) : Boolean(body.enabled),
    lastRun: body.lastRun !== undefined ? (body.lastRun == null ? null : Number(body.lastRun)) : (existing?.lastRun ?? null),
  };
  if (existing) Object.assign(existing, task);
  else tasks.push(task);
  await saveState(brain);
  return { status: 201, body: { saved: { ...task } } };
}

export async function deleteTask(brain, id) {
  const tasks = brain.state.tasks;
  const i = tasks.findIndex((t) => t.id === id);
  if (i === -1) throw new HttpError(404, "no such task");
  tasks.splice(i, 1);
  await saveState(brain);
  return { deleted: id };
}

export async function runNow(brain) {
  const ran = await runDueTasks(brain);
  await saveState(brain);
  return { ran };
}

// ---------------------------------------------------------------- skills ---
export function listSkills(brain) {
  return { skills: (brain.state.meta.skills || []).map((s) => ({ id: s.id, markdown: s.markdown })) };
}

export async function saveSkill(brain, body) {
  if (!body?.id || !String(body.markdown ?? "").trim()) throw new HttpError(400, "id and markdown are required");
  const skills = brain.state.meta.skills || (brain.state.meta.skills = []);
  const clean = String(body.id).replace(/\.md$/, "").replace(/[^\w.-]+/g, "-");
  const existing = skills.find((s) => s.id === clean);
  const entry = { id: clean, title: String(body.title ?? clean), markdown: String(body.markdown), t: Date.now() };
  if (existing) Object.assign(existing, entry);
  else skills.push(entry);
  await saveState(brain);
  return { saved: `skills/${clean}.md` };
}

// ---------------------------------------------------------------- config ---
function configOverlay(brain) {
  return brain.state.meta.configOverlay || (brain.state.meta.configOverlay = {});
}

export function getConfigView(brain) {
  const overlay = configOverlay(brain);
  const config = {};
  for (const [k, v] of Object.entries(overlay)) {
    if (k === "GORK_API_KEY" || k.startsWith("GORK_CONNECTOR_")) continue;
    config[k] = v;
  }
  for (const k of CONFIG_KEYS) {
    if (!(k in config) && process.env[k] && k !== "GORK_API_KEY") config[k] = process.env[k];
  }
  const connectors = {};
  for (const [k, v] of Object.entries({ ...envConnectors(), ...overlay })) {
    if (k.startsWith("GORK_CONNECTOR_") && v) connectors[k.replace("GORK_CONNECTOR_", "").toLowerCase()] = "connected";
  }
  return { config, connectors, apiKeyConfigured: llmConfigured(brain) };
}

function envConnectors() {
  const out = {};
  for (const k of Object.keys(process.env)) if (k.startsWith("GORK_CONNECTOR_")) out[k] = process.env[k];
  return out;
}

export async function postConfig(brain, body) {
  const overlay = configOverlay(brain);
  const saved = [];
  for (const [k, v] of Object.entries(body?.config || {})) {
    if (!CONFIG_KEYS.includes(k)) continue;
    if (String(v).trim() === "") continue;
    overlay[k] = String(v);
    saved.push(k);
  }
  for (const [id, token] of Object.entries(body?.connectors || {})) {
    if (!String(token).trim()) continue;
    const key = `GORK_CONNECTOR_${String(id).toUpperCase()}`;
    overlay[key] = String(token);
    saved.push(key);
  }
  await saveState(brain);
  let llm = "not configured";
  if (llmConfigured(brain)) {
    const cfg = getConfig(brain);
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`${cfg.baseUrl}/models`, { headers: { authorization: `Bearer ${cfg.apiKey}` }, signal: ctrl.signal });
      llm = res.ok ? "live" : "unreachable";
    } catch {
      llm = "unreachable";
    }
  }
  return { saved, needsRestart: [], llm };
}

// ----------------------------------------------------------------- vault ---
export function vaultList(brain) {
  const labels = Object.keys(brain.state.meta.vault || {});
  return { entries: labels.map((label) => ({ label })), count: labels.length };
}

export async function saveGoogleClient(brain, body) {
  const c = body?.client_json;
  const okInstalled = c && typeof c === "object" && (c.installed || c.web);
  const okService = c && typeof c === "object" && c.private_key && c.client_email;
  if (!okInstalled && !okService) throw new HttpError(400, "client_json must be an OAuth installed/web client or a service account");
  brain.state.meta.vault = brain.state.meta.vault || {};
  brain.state.meta.vault["google_credentials"] = seal(brain, JSON.stringify(c));
  await saveState(brain);
  return { status: 201, body: { stored: true, sealed: true } };
}

export function googleClientStatus(brain) {
  return { has_client_json: Boolean(brain.state.meta.vault?.["google_credentials"]) };
}

function getGoogleClient(brain) {
  const sealed = brain.state.meta.vault?.["google_credentials"];
  if (!sealed) return null;
  try {
    return JSON.parse(open(brain, sealed));
  } catch {
    return null;
  }
}

export async function googleConsentStart(brain, body) {
  const client = getGoogleClient(brain);
  const c = client?.installed || client?.web;
  if (!c?.client_id || !c?.auth_uri) throw new HttpError(400, "no usable OAuth client stored — POST /v1/credentials/google first");
  const redirect = String(body?.redirect_uri || "").trim();
  if (!redirect) throw new HttpError(400, "redirect_uri is required");
  const url = new URL(c.auth_uri);
  url.searchParams.set("client_id", c.client_id);
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile https://www.googleapis.com/auth/gmail.readonly");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  return { url: url.toString() };
}

export async function googleExchange(brain, body) {
  const client = getGoogleClient(brain);
  const c = client?.installed || client?.web;
  const code = String(body?.code || "").trim();
  const redirect = String(body?.redirect_uri || "").trim();
  if (!c?.client_id || !c?.token_uri) throw new HttpError(400, "no usable OAuth client stored");
  if (!code || !redirect) throw new HttpError(400, "code and redirect_uri are required");
  const res = await fetch(c.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret || "", redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new HttpError(400, `token exchange failed: ${(await res.text()).slice(0, 200)}`);
  const tokens = await res.json();
  const info = {};
  if (tokens.access_token) {
    const ui = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { authorization: `Bearer ${tokens.access_token}` } });
    if (ui.ok) Object.assign(info, await ui.json());
  }
  const email = info.email || "unknown-account";
  brain.state.meta.vault = brain.state.meta.vault || {};
  brain.state.meta.vault[`google_profile:${email}`] = seal(brain, JSON.stringify({ email, name: info.name || email, tokens, t: Date.now() }));
  await saveState(brain);
  return { status: 201, body: { email, name: info.name || email, tools: ["gmail"] } };
}

export function googleAccounts(brain) {
  const accounts = [];
  for (const label of Object.keys(brain.state.meta.vault || {})) {
    if (!label.startsWith("google_profile:")) continue;
    try {
      const p = JSON.parse(open(brain, brain.state.meta.vault[label]));
      accounts.push({ email: p.email, name: p.name, tools: ["gmail"] });
    } catch {
      /* skip unreadable */
    }
  }
  return { accounts };
}

export async function googleRevoke(brain, body) {
  const label = `google_profile:${String(body?.email || "")}`;
  if (brain.state.meta.vault?.[label]) {
    delete brain.state.meta.vault[label];
    await saveState(brain);
    return { removed: true };
  }
  return { removed: false };
}

// ------------------------------------------------- chat jobs (the core) ---
function newJobId() {
  return `job-${Date.now() * 1000}-${Math.floor(Math.random() * 1e12).toString(36)}`;
}

export async function enqueueMessage(brain, body) {
  const conv = String(body?.conversation_id ?? "").trim();
  const text = String(body?.text ?? "").trim();
  if (!conv || !text) throw new HttpError(400, "conversation_id and text are required");
  const jobs = brain.state.meta.jobs || (brain.state.meta.jobs = []);
  const job = { id: newJobId(), conversation_id: conv, text, status: "queued", created_at: Date.now() };
  jobs.push(job);
  if (jobs.length > 200) brain.state.meta.jobs = jobs.slice(-200); // operational only — the journal keeps everything
  await saveState(brain);
  await record(brain, { kind: "chat_user", actor: "user", text, tags: ["phone", `conv:${conv}`], refs: [job.id] });
  return { status: 201, body: { id: job.id, status: "queued" } };
}

export function jobView(job) {
  const out = { id: job.id, conversation_id: job.conversation_id, status: job.status, created_at: job.created_at };
  if (job.finished_at) out.finished_at = job.finished_at;
  if (job.reply) out.result = { reply: job.reply };
  return out;
}

export async function getJob(brain, id, seen) {
  const job = (brain.state.meta.jobs || []).find((j) => j.id === id);
  if (!job) throw new HttpError(404, "no such job");
  if (seen) {
    const s = brain.state.meta.seen || (brain.state.meta.seen = {});
    s[job.conversation_id] = { lastSeenAtMs: Date.now(), lastSeenJobId: job.id };
    await saveState(brain);
  }
  // poll-kick: on serverless there is no worker loop, so the phone's own poll
  // drives processing. First poll flips queued -> running (single-writer),
  // later polls just read the result.
  if (job.status === "queued") {
    job.status = "running";
    await saveState(brain);
    const { processOneJob } = await import("./proactive.js");
    await processOneJob(brain, job);
    await saveState(brain);
  }
  return jobView(job);
}

export async function conversationMessages(brain, convId) {
  const jobs = (brain.state.meta.jobs || []).filter((j) => j.conversation_id === convId).sort((a, b) => a.created_at - b.created_at);
  // kick any queued jobs of this thread so the thread view is always current
  const { processOneJob } = await import("./proactive.js");
  for (const job of jobs.filter((j) => j.status === "queued")) {
    job.status = "running";
    await processOneJob(brain, job);
  }
  if (jobs.some((j) => j.status === "running" && j.finished_at)) await saveState(brain);
  const messages = [];
  for (const j of jobs) {
    messages.push({ role: "user", content: j.text });
    if (j.status === "done" && j.reply) messages.push({ role: "assistant", content: j.reply });
  }
  return { messages };
}

// ------------------------------------------------- browser / shell proxy ---
function remoteCfg(brain) {
  const cfg = getConfig(brain);
  if (!cfg.remoteUrl) return null;
  return { base: cfg.remoteUrl, secret: cfg.remoteSecret };
}

async function proxy(brain, path, body, method = "POST") {
  const r = remoteCfg(brain);
  if (!r) return null;
  try {
    const res = await fetch(`${r.base}${path}`, {
      method,
      headers: { "x-gork-secret": r.secret, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, body: data };
  } catch (e) {
    return { status: 502, body: { ok: false, error: `remote box unreachable: ${String(e.message || e)}` } };
  }
}

export async function browserStatus(brain) {
  const r = await proxy(brain, "/v1/browser/status", {}, "GET");
  if (r && r.status === 200 && r.body && typeof r.body.running === "boolean") return { status: 200, body: r.body };
  return {
    status: 200,
    body: {
      running: false,
      binary: null,
      profile: null,
      sessions: [],
      actions: ["navigate", "click", "drag", "wait", "press", "type", "read", "back", "scroll", "screenshot", "fill_secret", "close", "eval"],
      hint: r
        ? `remote box answered ${r.status} — check it`
        : "no browser on this host — run the daemon on Termux/VPS and set GORK_REMOTE_URL + GORK_REMOTE_SECRET here to drive that box's private persistent Chromium",
    },
  };
}

export async function browserOp(brain, body) {
  await record(brain, { kind: "browser", actor: "user", text: `${body?.action || "?"} ${JSON.stringify(body).slice(0, 200)}`, tags: ["phone"] });
  const r = await proxy(brain, "/v1/browser/op", body);
  if (r) return { status: r.status === 200 ? 200 : r.status, body: r.body };
  return {
    status: 200,
    body: { ok: false, error: "no browser on this host — set GORK_REMOTE_URL/GORK_REMOTE_SECRET to your Termux/VPS daemon box, or run the mind there" },
  };
}

export async function shell(brain, body) {
  const command = String(body?.command ?? "").trim();
  if (!command) throw new HttpError(400, "command is required");
  const timeout = Math.min(Math.max(Number(body?.timeout) || 60, 1), 300);
  const r = await proxy(brain, "/v1/shell", { command, timeout });
  if (r) return { status: r.status, body: r.body };
  return { status: 200, body: { ok: false, error: "no shell on this host — set GORK_REMOTE_URL/GORK_REMOTE_SECRET to your Termux/VPS daemon box" } };
}

// ------------------------------------------------------------- mind API ---
export async function apiAgent(brain, body) {
  const text = String(body?.text ?? "").trim();
  if (!text) throw new HttpError(400, "text is required");
  const mode = ["chat", "task", "proactive", "spawn"].includes(body?.mode) ? body.mode : "chat";
  const turn = await runAgentTurn(brain, { text, mode, source: "api" });
  await saveState(brain);
  return { reply: turn.reply, toolLog: turn.toolLog, memoryHits: turn.memoryHits };
}

export async function apiSpawn(brain, body) {
  const task = String(body?.task ?? "").trim();
  if (!task) throw new HttpError(400, "task is required");
  const msg = await enqueueSpawn(brain, { task, note: body?.note || "", depth: Number(body?.depth) || 0, source: "api" });
  await saveState(brain);
  const spawns = brain.state.meta.spawnQueue || [];
  return { id: spawns[spawns.length - 1]?.id ?? null, message: msg };
}

export async function apiTick(brain) {
  const jobs = await processQueuedJobs(brain, 3);
  const spawns = await processSpawns(brain, 2);
  const ran = await runDueTasks(brain);
  const review = await proactiveReview(brain);
  await saveState(brain);
  return { jobs, spawns, ran, review };
}

export async function apiMemoryGet(brain, q, k) {
  const results = q ? await recall(brain, q, Math.min(Number(k) || 12, 40)) : await readAllEvents(brain).then((e) => e.slice(-20));
  return {
    summary: journalSummary(brain),
    results: results.map((e) => ({ id: e.id, t: e.t, kind: e.kind, actor: e.actor, text: e.text })),
  };
}

export async function apiMemoryPost(brain, body) {
  const out = {};
  if (body?.fact) out.remembered = await remember(brain, body.fact, body.importance === "high" ? "high" : "normal");
  if (body?.goal) {
    await setGoal(brain, body.goal, body.status === "done" ? "done" : "open");
    out.goal = body.goal;
    out.status = body.status === "done" ? "done" : "open";
  }
  if (!body?.fact && !body?.goal) throw new HttpError(400, "fact or goal is required");
  await saveState(brain);
  return out;
}

export async function apiJournal(brain, limit) {
  const events = await readAllEvents(brain);
  const n = Math.min(Number(limit) || 100, 300);
  return { total: events.length, events: events.slice(-n) };
}

export async function apiBrain(brain) {
  const cfg = getConfig(brain);
  const jobs = brain.state.meta.jobs || [];
  return {
    health: health(brain),
    memory: journalSummary(brain),
    agent: await brainStats(brain),
    jobs: { total: jobs.length, queued: jobs.filter((j) => j.status === "queued").length, running: jobs.filter((j) => j.status === "running").length },
    config: getConfigView(brain),
    provider: { model: cfg.model, baseUrl: cfg.baseUrl, proactiveMinutes: cfg.proactiveMinutes, quietHours: cfg.quietHours, remote: cfg.remoteUrl || null },
  };
}

export { saveState };
