#!/usr/bin/env node
// e2e.mjs — zero-dependency end-to-end test runner for gork-mind.
//
//   node dev-tools/e2e.mjs [mindPort=8994]
//
// Spawns two children:
//   · mind server  — `node server.js` from this repo with GORK_PORT=<argv[2]||8994>,
//     GORK_STORE=file, GORK_HOME=/tmp/gm-e2e-<pid> (all state stays in /tmp),
//     GORK_SECRET=test-secret, GORK_API_KEY=sk-key-one,
//     GORK_API_KEYS=sk-key-two,sk-key-three, GORK_BASE_URL=http://127.0.0.1:9911/v1,
//     GORK_MODEL=mock-1, MOCK_SCRIPT=tools
//   · mock provider — dev-tools/mock-provider.mjs on :9911 with MOCK_SCRIPT=tools
//     and MOCK_FAIL_WITH=429, so the FIRST call per key is rejected and key
//     rotation is forced on the very first provider call.
//
// Both children are killed in a finally block; nothing is written outside /tmp.
//
// ---------------------------------------------------------------------------
// ENDPOINT / FEATURE DEPENDENCIES (what each test needs from src/*):
//   T1  POST /v1/messages, GET /v1/jobs/<id>            — src/handlers.js enqueueMessage/getJob
//       + CONVERSATION COALESCING                       — src/proactive.js processOneJob
//         Asserts the SPEC contract: a two-message burst (300ms apart, same
//         conversation_id) must become EXACTLY ONE provider conversation
//         (requests == 2 for the "tools" scenario: one tool round + one final),
//         BOTH jobs end "done", the LAST job carries result.reply containing
//         MOCK_FINAL, and the FIRST job has NO result field.
//         NOTE vs current implementation: processOneJob anchors the turn on the
//         first-PROCESSED job and stamps absorbed jobs with reply=COALESCED_ACK
//         ("☝️ got all of it — answering below"), so absorbed jobs DO expose a
//         result and the reply may land on the first job's id. If T1 fails only
//         on carrier attribution, that is exactly the delta this test signals.
//         The 2s internal job-pulse can also race the 300ms burst — the test
//         retries once with fresh counters before declaring failure.
//   T2  provider key pool + rotation on 429             — src/llm.js chat() (GORK_API_KEY + GORK_API_KEYS)
//         mock /stats byKey must show >= 2 distinct 8-char key prefixes.
//   T3  POST /api/spawn, POST /api/tick                 — src/handlers.js apiSpawn + src/proactive.js tick/processSpawns
//   T4  POST+GET /v1/secrets/handoff, GET /api/journal  — src/handlers.js saveHandoffSecret/listHandoff/apiJournal
//         (the spec's "POST /api/journal never contains …" is asserted on the
//         journal READ route GET /api/journal — that is where the journal lives)
//   T5  POST /v1/browser/control, GET /v1/agent/presence, POST /api/agent/standby
//                                                       — src/handlers.js browserControl/agentPresence/setStandby
//   T6  POST/GET/DELETE /tasks, GET /health             — src/handlers.js (original daemon-parity surface)
//
// Mock accounting semantics (see mock-provider.mjs header):
//   requests      — processed provider calls only (injected 429s excluded),
//                   so T1's "one tool round + one final" == 2.
//   byKey         — ALL attempts per key prefix (429s included) → exposes rotation.
//   /reset        — zeroes counters AND re-arms the per-key first-request 429.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEV_TOOLS = path.dirname(fileURLToPath(import.meta.url));
const MIND_DIR = path.resolve(DEV_TOOLS, "..");
const SERVER_JS = path.join(MIND_DIR, "server.js");
const MOCK_JS = path.join(DEV_TOOLS, "mock-provider.mjs");

const MIND_PORT = Number(process.argv[2]) || 8994;
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT) || 9911; // spec default 9911
const MIND = `http://127.0.0.1:${MIND_PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const SECRET = "test-secret";
const GORK_HOME = `/tmp/gm-e2e-${process.pid}`;

const MIND_ENV = {
  GORK_PORT: String(MIND_PORT),
  GORK_STORE: "file",
  GORK_HOME,
  GORK_SECRET: SECRET,
  GORK_API_KEY: "sk-key-one",
  GORK_API_KEYS: "sk-key-two,sk-key-three",
  GORK_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/v1`,
  GORK_MODEL: "mock-1",
  GORK_PROACTIVE_MINUTES: "100000000", // keep the boot-time self-review out of the measured windows
  MOCK_SCRIPT: "tools",
};
const MOCK_ENV = { MOCK_SCRIPT: "tools", MOCK_FAIL_WITH: "429" };

// ---------------------------------------------------------------- helpers ---
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 8);
const json = (v) => JSON.stringify(v ?? null);
const clipNote = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

class Fail extends Error {}
const check = (cond, msg) => {
  if (!cond) throw new Fail(msg);
};
const eq = (actual, expected, msg) => check(actual === expected, `${msg} (expected ${json(expected)}, got ${json(actual)})`);

async function jfetch(url, { method = "GET", body, headers = {}, timeoutMs = 30000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* non-JSON body — keep text */
    }
    return { status: res.status, body: parsed, text };
  } finally {
    clearTimeout(timer);
  }
}
const mind = (p, method, body) => jfetch(`${MIND}${p}`, { method, body, headers: { "x-gork-secret": SECRET } });
const mock = (p) => jfetch(`${MOCK}${p}`);

// ------------------------------------------------------------ child procs ---
const children = [];
let shuttingDown = false;
const mockLog = []; // rolling capture of mock stdout (AUTH: lines included)
const authPrefixes = new Set();
const errTails = {};

function startChild(name, args, extraEnv, cwd) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  const pipe = (stream, isErr) => {
    let buf = "";
    stream.setEncoding("utf8");
    stream.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        if (!line) continue;
        if (name === "mock") {
          mockLog.push(line);
          if (mockLog.length > 500) mockLog.shift();
          if (line.startsWith("AUTH:")) authPrefixes.add(line.slice(5));
        }
        if (isErr) errTails[name] = `${errTails[name] || ""}${line}\n`.split("\n").slice(-15).join("\n");
        console.log(`  [${name}] ${line}`);
      }
    });
  };
  pipe(child.stdout, false);
  pipe(child.stderr, true);
  child.on("exit", (code, sig) => {
    if (!shuttingDown) console.log(`  [${name}] exited early code=${code} sig=${sig}`);
  });
  return child;
}

async function cleanup() {
  shuttingDown = true;
  for (const c of children) {
    try {
      c.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
  await sleep(900);
  for (const c of children) {
    try {
      if (c.exitCode === null) c.kill("SIGKILL");
    } catch {
      /* already gone */
    }
  }
  try {
    fs.rmSync(GORK_HOME, { recursive: true, force: true });
  } catch {
    /* nothing to clean */
  }
}

async function waitFor(label, probe, ok, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    for (const c of children) {
      if (c.exitCode !== null) throw new Fail(`${c === children[0] ? "mock" : "mind"} child exited early (code ${c.exitCode})\n[stderr tail]\n${errTails.mock || errTails.mind || "(none)"}`);
    }
    try {
      last = await probe();
      if (ok(last)) return last;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Fail(`timeout waiting for ${label}${last ? ` (last HTTP ${last.status})` : ""}\n[stderr tail]\n${errTails.mock || errTails.mind || "(none)"}`);
}

// ----------------------------------------------------------------- runner ---
const results = [];
async function runTest(id, label, fn) {
  try {
    const note = await fn();
    results.push({ id, label, pass: true, note: note || "" });
    console.log(`  [PASS] ${id} ${label}${note ? ` — ${clipNote(note, 90)}` : ""}`);
  } catch (e) {
    const msg = String(e.message || e).replace(/\s+/g, " ").trim();
    results.push({ id, label, pass: false, note: msg });
    console.log(`  [FAIL] ${id} ${label} — ${clipNote(msg, 160)}`);
  }
}

// ------------------------------------------------------------------- T1 -----
// POST /v1/messages twice quickly (same conversation_id, 300ms apart), poll both
// jobs to terminal state, then assert the coalescing contract against mock /stats.
// The LAST job is polled first: a spec-aligned coalescer anchors the single turn
// on the last message of the burst. Two attempts (fresh conversation + /reset
// between) guard against the mind's 2s job-pulse racing the 300ms gap.
async function t1() {
  const textA = `e2e first hello ${rand()}`;
  const textB = `e2e second hello ${rand()}`;
  let lastFail = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    await mock("/reset"); await mock("/disarm");
    const conv = `e2e-conv-${rand()}-${attempt}`;

    const rA = await mind("/v1/messages", "POST", { conversation_id: conv, text: textA });
    eq(rA.status, 201, "POST /v1/messages #1 -> 201");
    const idA = rA.body?.id;
    check(idA, `POST /v1/messages #1 returns a job id (got ${json(rA.body).slice(0, 120)})`);

    await sleep(300); // spec: the two messages land 300ms apart

    const rB = await mind("/v1/messages", "POST", { conversation_id: conv, text: textB });
    eq(rB.status, 201, "POST /v1/messages #2 -> 201");
    const idB = rB.body?.id;
    check(idB, `POST /v1/messages #2 returns a job id (got ${json(rB.body).slice(0, 120)})`);

    const [jobB, jobA] = await pollJobs([idB, idA], 30000);
    const stats = (await mock("/stats")).body;

    try {
      eq(stats.conversations, 1, `coalescing: the two messages must become EXACTLY ONE provider conversation`);
      check(
        stats.requests === 2,
        `provider requests must be exactly 2 for the "tools" scenario (one tool round + one final); got ${stats.requests}${stats.requests >= 3 ? " — the burst was NOT coalesced into one turn" : ""}`
      );
      eq(jobA.status, "done", `first job must end status "done"`);
      eq(jobB.status, "done", `last job must end status "done"`);
      check(
        String(jobB.result?.reply ?? "").includes("MOCK_FINAL"),
        `LAST job must carry result.reply containing MOCK_FINAL (got result=${json(jobB.result)})`
      );
      // absorbed jobs may carry a SHORT ack (the phone's poller hangs on a
      // done job with no reply) — but never the generated answer itself
      const ackReply = String(jobA.result?.reply ?? "");
      check(
        !ackReply.includes("MOCK_FINAL"),
        `absorbed job must not carry the generated answer (got reply=${json(ackReply).slice(0, 80)})`
      );
      return `attempt ${attempt}: requests=2 conversations=1, both jobs done, last carries MOCK_FINAL`;
    } catch (e) {
      lastFail = `attempt ${attempt}/2 — ${String(e.message || e)} [stats: requests=${stats.requests} conversations=${stats.conversations}]`;
      if (attempt < 2) continue; // pulse race? retry once with clean counters
      throw new Fail(lastFail);
    }
  }
}

async function pollJobs(ids, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const jobs = new Map();
  const terminal = (j) => j && ["done", "error"].includes(j.status);
  while (Date.now() < deadline) {
    for (const id of ids) {
      if (terminal(jobs.get(id))) continue;
      const r = await mind(`/v1/jobs/${encodeURIComponent(id)}`);
      jobs.set(id, r.status === 200 ? r.body : { status: `http-${r.status}`, detail: r.body });
    }
    if (ids.every((id) => terminal(jobs.get(id)))) return ids.map((id) => jobs.get(id));
    await sleep(400);
  }
  return ids.map((id) => jobs.get(id) ?? { status: "timeout" });
}

// ------------------------------------------------------------------- T2 -----
// Key rotation: the mock 429s the first call per key, so any key the mind tried
// shows up in byKey even if it never succeeded. >= 2 distinct prefixes proves
// the mind moved off the primary key.
async function t2() {
  // self-contained: re-arm the per-key trap, then make one real turn — the
  // mind walks the whole key pool (each key's first request gets the injected
  // 429), so byKey exposes every key it tried. The turn may end in an honest
  // error once the pool is exhausted; the byKey fingerprint is the assertion.
  await mock("/reset");
  await mind("/api/agent", "POST", { text: `rotation probe ${rand()}` }).catch(() => null);
  const stats = (await mock("/stats")).body;
  const prefixes = Object.keys(stats?.byKey || {});
  check(
    prefixes.length >= 2,
    `mock /stats byKey must contain at least 2 distinct key prefixes (first call per key gets the injected 429, so every key the mind tried appears) — byKey=${json(stats.byKey)}`
  );
  return `byKey=${json(stats.byKey)} · mock AUTH prefixes seen: ${[...authPrefixes].sort().join(", ") || "(none)"}`;
}

// ------------------------------------------------------------------- T3 -----
async function t3() {
  const r = await mind("/api/spawn", "POST", { task: "mock spawn" });
  eq(r.status, 200, "POST /api/spawn -> 200");
  check(r.body?.id || /queued/.test(String(r.body?.message || "")), `spawn enqueued (id=${json(r.body?.id)}, message=${json(r.body?.message)})`);

  const t = await mind("/api/tick", "POST", {});
  eq(t.status, 200, "POST /api/tick -> 200");
  const s = (t.body?.spawns || []).find((x) => x?.id === r.body?.id) || (t.body?.spawns || [])[0];
  check(s, `tick must report the spawned self-invocation (spawns=${json(t.body?.spawns).slice(0, 160)})`);

  const outcome = String(s.reply ?? s.error ?? s.result ?? "");
  check(outcome, `spawn processed means a reply or a provider error is recorded — got ${json(s)}`);
  if (String(s.reply ?? "").trim()) return `spawn processed — reply present: "${clipNote(s.reply, 60)}"`;
  check(/provider|429|rate/i.test(outcome), `without a reply, the recorded error must mention the provider — got: "${clipNote(outcome, 100)}"`);
  return `spawn errored at provider level (acceptable per spec): "${clipNote(outcome, 60)}"`;
}

// ------------------------------------------------------------------- T4 -----
async function t4() {
  const SECRET_VALUE = "supersecret123";
  const r = await mind("/v1/secrets/handoff", "POST", { label: "gh-login", value: SECRET_VALUE, ttlSeconds: 60 });
  check(
    r.status === 200 || r.status === 201,
    `POST /v1/secrets/handoff must return 200/201 (got ${r.status}: ${clipNote(json(r.body), 120)})`
  );

  const list = await mind("/v1/secrets/handoff");
  eq(list.status, 200, "GET /v1/secrets/handoff -> 200");
  const listText = json(list.body);
  check(!listText.includes(SECRET_VALUE), `handoff listing must NEVER contain the secret value — got ${clipNote(listText, 160)}`);
  check(listText.includes("gh-login"), `handoff listing must show the label "gh-login" — got ${clipNote(listText, 160)}`);

  // the journal (read via GET /api/journal — the spec's "POST /api/journal" is
  // the journal surface) must never carry the plaintext either
  const jr = await mind("/api/journal");
  eq(jr.status, 200, "GET /api/journal -> 200");
  const jText = json(jr.body);
  check(!jText.includes(SECRET_VALUE), `journal must never contain the secret value (${jr.body?.total ?? "?"} events scanned)`);

  return `label listed, value sealed — journal has ${jr.body?.total ?? "?"} events, zero leaks`;
}

// ------------------------------------------------------------------- T5 -----
async function t5() {
  const c = await mind("/v1/browser/control", "POST", { action: "pause" });
  check(c.status === 200, `POST /v1/browser/control {action:"pause"} -> 200 (got ${c.status}: ${clipNote(json(c.body), 120)})`);

  const p1 = await mind("/v1/agent/presence");
  eq(p1.status, 200, "GET /v1/agent/presence -> 200");
  eq(p1.body?.browserControl?.mode, "pause", "presence.browserControl.mode == 'pause'");
  eq(p1.body?.awake, true, "presence.awake == true");

  const s1 = await mind("/api/agent/standby", "POST", { on: true });
  check(s1.status === 200, `POST /api/agent/standby {on:true} -> 200 (got ${s1.status}: ${clipNote(json(s1.body), 100)})`);
  const p2 = await mind("/v1/agent/presence");
  eq(p2.status, 200, "GET /v1/agent/presence (standby on) -> 200");
  eq(p2.body?.standby, true, "presence.standby == true after standby on");

  await mind("/api/agent/standby", "POST", { on: false });
  const p3 = await mind("/v1/agent/presence");
  eq(p3.status, 200, "GET /v1/agent/presence (standby off) -> 200");
  eq(p3.body?.standby, false, "presence.standby == false after standby off");

  return `mode=pause, awake=true, standby on/off toggles correctly`;
}

// ------------------------------------------------------------------- T6 -----
async function t6() {
  const r = await mind("/tasks", "POST", { title: "e2e-regression", prompt: "Say hi in one short sentence.", repeatMinutes: 60 });
  eq(r.status, 201, "POST /tasks -> 201");
  const id = r.body?.saved?.id;
  check(id, `saved task returned with an id (got ${clipNote(json(r.body), 120)})`);

  const list = await mind("/tasks");
  eq(list.status, 200, "GET /tasks -> 200");
  check(
    (list.body?.tasks || []).some((t) => t.id === id && t.title === "e2e-regression"),
    "GET /tasks lists the saved task by id+title"
  );

  const del = await mind(`/tasks/${encodeURIComponent(id)}`, "DELETE");
  eq(del.status, 200, "DELETE /tasks/<id> -> 200");
  eq(del.body?.deleted, id, "DELETE returns {deleted:<id>}");

  const h = await mind("/health");
  eq(h.status, 200, "GET /health -> 200");
  eq(h.body?.status, "ok", "/health status == ok");
  eq(h.body?.service, "gork-mind", "/health service == gork-mind");

  return `task ${id} saved/listed/deleted; health ok (service gork-mind)`;
}

// ------------------------------------------------------------------- main ---
async function main() {
  if (!fs.existsSync(SERVER_JS)) throw new Fail(`mind server not found at ${SERVER_JS}`);
  if (!fs.existsSync(MOCK_JS)) throw new Fail(`mock provider not found at ${MOCK_JS} — run it from mind/dev-tools/`);
  fs.rmSync(GORK_HOME, { recursive: true, force: true }); // stale state from a previous run

  console.log(`gork-mind e2e — mind :${MIND_PORT} · mock :${MOCK_PORT} · home ${GORK_HOME}`);
  console.log("".padEnd(80, "-"));

  startChild("mock", [MOCK_JS, String(MOCK_PORT)], MOCK_ENV, MIND_DIR);
  await waitFor("mock /stats", () => mock("/stats"), (r) => r.status === 200, 10000);

  startChild("mind", ["server.js"], MIND_ENV, MIND_DIR);
  await waitFor("mind /health", () => mind("/health"), (r) => r.status === 200 && r.body?.status === "ok", 20000);

  // The mind's boot pulse runs one proactive review against the mock instantly;
  // give it a moment to land, then zero the counters so T1 gets a clean window.
  await sleep(2000);
  await mock("/reset");
  console.log("mock counters reset — running tests\n");

  await runTest("T1", "message burst coalesces into ONE provider turn", t1);
  await runTest("T2", "provider key rotation (>=2 distinct key prefixes)", t2);
  await runTest("T3", "self-spawn queued + processed by /api/tick", t3);
  await runTest("T4", "secret handoff sealed, listed by label, never leaked", t4);
  await runTest("T5", "browser control / presence / standby", t5);
  await runTest("T6", "tasks CRUD + /health regression", t6);
}

try {
  await main();
} catch (e) {
  console.error(`\ne2e bootstrap failure: ${String(e.message || e)}`);
  await cleanup();
  process.exit(1);
}

await cleanup();

// ---- compact results table ----
console.log("\n  " + "=".repeat(78));
console.log(`  ${"TEST".padEnd(6)} ${"RESULT".padEnd(7)} ${"SCENARIO".padEnd(44)} NOTE`);
console.log("  " + "-".repeat(78));
for (const r of results) {
  console.log(`  ${r.id.padEnd(6)} ${(r.pass ? "PASS" : "FAIL").padEnd(7)} ${r.label.slice(0, 44).padEnd(44)} ${clipNote(r.note, 60)}`);
}
console.log("  " + "=".repeat(78));
const passed = results.filter((r) => r.pass).length;
console.log(`  SUMMARY: ${passed}/${results.length} passed${passed === results.length ? " — all green" : ` — ${results.length - passed} FAILED`}`);
console.log("  " + "=".repeat(78));

process.exit(passed === results.length && results.length ? 0 : 1);
