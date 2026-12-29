#!/usr/bin/env node
// mock-provider.mjs — zero-dependency OpenAI-compatible mock provider for the
// gork-mind e2e suite (paired with dev-tools/e2e.mjs). Simulates just enough of
// a chat-completions backend to exercise the mind's tool loop, key rotation
// and provider-call accounting.
//
//   node mock-provider.mjs [port=9911]
//
// Env:
//   MOCK_SCRIPT     comma-separated scenario tokens (any mix):
//                     "tools" — the 1st PROCESSED request of a conversation
//                               returns a tool_calls message (function
//                               "remember", arguments {"fact":"mock"}); the 2nd
//                               returns final content "MOCK_FINAL". State is
//                               tracked PER CONVERSATION, keyed by a hash of
//                               the first user message text. Rejected
//                               (MOCK_FAIL_WITH) attempts do NOT advance the
//                               round, so a 429-then-retry still lands on the
//                               tool round.
//                     "plain" — immediately returns content "MOCK_PLAIN".
//                     "slow"  — waits 3000ms before answering (content
//                               "MOCK_SLOW" unless combined with "tools"),
//                               for testing interjection timing.
//                   Precedence for content: tools > plain > slow; the slow
//                   delay applies whenever "slow" is present. No token at all
//                   behaves like "plain".
//   MOCK_FAIL_WITH  e.g. "429" — the FIRST request per Authorization Bearer
//                   key gets this HTTP status (then that key succeeds). Keys
//                   are identified by the full Bearer token; GET /reset
//                   re-arms the failures.
//
// Accounting (GET /stats) — the two counters answer different questions:
//   requests      — chat/completions requests actually PROCESSED by the
//                   scenario. The injected 429 rejections are NOT counted, so
//                   "one tool round + one final" == 2 even when key rotation
//                   burns a rejected attempt first.
//   byKey         — EVERY chat/completions attempt per 8-char key prefix
//                   (429s included). This is what exposes key rotation: a key
//                   that only ever got its injected 429 still shows up here.
//   conversations — count of distinct first-user-message hashes seen.
//
// Routes: POST /chat/completions · GET /stats · GET /reset · GET /models
// Every chat request also logs "AUTH:<token-prefix-8chars>" to stdout so a
// test runner can verify rotation between different keys.

import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.argv[2]) || 9911;
const SCRIPT = String(process.env.MOCK_SCRIPT || "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const FAIL_WITH = Number(process.env.MOCK_FAIL_WITH || 0) || 0;

let requests = 0;
const byKey = new Map(); // key prefix -> attempts (rejected ones included)
const conversations = new Set(); // distinct first-user-text hashes
const convRounds = new Map(); // conversation hash -> processed rounds
const failedKeys = new Set(); // bearer tokens that already got their FAIL_WITH
let armed = Boolean(FAIL_WITH); // the per-key trap switch (/disarm turns it off)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bearerToken = (req) => String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
const keyPrefix = (req) => bearerToken(req).slice(0, 8) || "none";
const firstUserText = (body) => {
  const m = Array.isArray(body?.messages) ? body.messages.find((x) => x?.role === "user") : null;
  return String(m?.content ?? "");
};
const convHash = (body) => crypto.createHash("sha256").update(firstUserText(body)).digest("hex").slice(0, 16);

function send(res, status, obj) {
  if (!res.writableEnded) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  }
}

function completion(body, message, finishReason) {
  return {
    id: `chatcmpl-mock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: String(body?.model || "mock"),
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
  };
}

const toolCallMessage = () => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-mock-${Math.random().toString(36).slice(2, 10)}`,
      type: "function",
      function: { name: "remember", arguments: JSON.stringify({ fact: "mock" }) },
    },
  ],
});

async function handleChat(req, res, body) {
  const prefix = keyPrefix(req);
  const token = bearerToken(req);
  const hash = convHash(body);
  byKey.set(prefix, (byKey.get(prefix) || 0) + 1);
  console.log(`AUTH:${prefix}`);

  if (FAIL_WITH && armed && !failedKeys.has(token)) {
    failedKeys.add(token); // first request per key is rejected — forces rotation
    console.log(`[mock] key ${prefix} -> ${FAIL_WITH} (first request for this key; rotation should kick in)`);
    return send(res, FAIL_WITH, {
      error: { message: `mock ${FAIL_WITH}: first request per key is rejected — rotate to the next key`, type: "rate_limit_error" },
    });
  }

  // processed from here on — rejected attempts stay out of requests/conversations
  requests += 1;
  conversations.add(hash);
  if (SCRIPT.includes("slow")) await sleep(3000);

  const round = (convRounds.get(hash) || 0) + 1;
  convRounds.set(hash, round);

  let message;
  let finish;
  if (SCRIPT.includes("tools")) {
    if (round === 1) {
      message = toolCallMessage();
      finish = "tool_calls";
    } else {
      message = { role: "assistant", content: "MOCK_FINAL" };
      finish = "stop";
    }
  } else if (SCRIPT.includes("plain")) {
    message = { role: "assistant", content: "MOCK_PLAIN" };
    finish = "stop";
  } else if (SCRIPT.includes("slow")) {
    message = { role: "assistant", content: "MOCK_SLOW" };
    finish = "stop";
  } else {
    message = { role: "assistant", content: "MOCK_PLAIN" }; // unset script behaves like plain
    finish = "stop";
  }
  console.log(`[mock] conv=${hash} round=${round} -> ${finish}`);
  return send(res, 200, completion(body, message, finish));
}

const server = http.createServer(async (req, res) => {
  let raw = "";
  try {
    for await (const chunk of req) raw += chunk;
  } catch {
    return send(res, 400, { error: "bad request stream" });
  }
  let body = null;
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: "body must be JSON" });
    }
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  let p = url.pathname.replace(/\/+$/, "") || "/";
  // GORK_BASE_URL ends with "/v1", so the mind hits /v1/chat/completions —
  // accept the bare path too. (Note: /stats and /reset are hit bare by e2e.mjs.)
  if (p.startsWith("/v1/")) p = p.slice(3); // keep the leading slash: /v1/chat/completions -> /chat/completions
  try {
    if (req.method === "POST" && p === "/chat/completions") return await handleChat(req, res, body || {});
    if (req.method === "GET" && p === "/stats") {
      return send(res, 200, { requests, byKey: Object.fromEntries(byKey), conversations: conversations.size });
    }
    if (req.method === "GET" && p === "/reset") {
      requests = 0;
      byKey.clear();
      conversations.clear();
      convRounds.clear();
      failedKeys.clear(); // re-arm the per-key first-request failure
      armed = Boolean(FAIL_WITH); // /reset re-arms the trap
      console.log("[mock] counters reset (per-key 429s re-armed)");
      return send(res, 200, { reset: true });
    }
    if (req.method === "GET" && p === "/disarm") {
      // switch the per-key failure trap OFF entirely — for tests that measure
      // call counts (coalescing) without rotation noise engaging mid-window
      armed = false;
      console.log("[mock] per-key 429 trap disarmed");
      return send(res, 200, { disarmed: true });
    }
    if (req.method === "GET" && p === "/models") {
      return send(res, 200, { object: "list", data: [{ id: "mock-1", object: "model" }] });
    }
    return send(res, 404, { error: `not found: ${req.method} ${p}` });
  } catch (e) {
    return send(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`[mock] provider listening on :${PORT} script=[${SCRIPT.join(",") || "plain"}] fail_with=${FAIL_WITH || "off"}`);
});
