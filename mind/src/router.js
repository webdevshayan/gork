// gork-mind router — one dispatch table shared by the Termux server (server.js)
// and the Vercel function (api/mind.js). Auth mirrors the daemon exactly:
// X-Gork-Secret or Authorization: Bearer; /health always open; when GORK_SECRET
// is unset the router fails closed (401) unless GORK_ALLOW_OPEN=1 — the explicit
// dev opt-in for open (personal box) mode, which logs a one-time warning.

import { createHash, timingSafeEqual } from "node:crypto";

import * as h from "./handlers.js";
import { tick } from "./proactive.js";

const JSON_LIMIT = 2 * 1024 * 1024;

// Constant-time secret compare: hash both sides to fixed-length SHA-256
// digests, then timingSafeEqual — safe even when inputs differ in length.
function secretEqual(a, b) {
  const da = createHash("sha256").update(String(a)).digest();
  const db = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(da, db);
}

let openModeWarned = false; // one-time warning while open mode is active

export function checkAuth(brain, headers, url) {
  if (url.pathname === "/health") return true;
  const secret = process.env.GORK_SECRET;
  if (!secret) {
    // Fail closed when no secret is configured. GORK_ALLOW_OPEN=1 is the
    // explicit dev opt-in that restores open (personal box) mode.
    if (process.env.GORK_ALLOW_OPEN === "1") {
      if (!openModeWarned) {
        openModeWarned = true;
        console.warn("[gork-mind] GORK_SECRET unset but GORK_ALLOW_OPEN=1 — auth disabled, every route open (dev mode)");
      }
      return true;
    }
    return false; // 401: no secret configured and open mode not opted in
  }
  if (url.pathname === "/api/tick") {
    // Vercel cron hits with Authorization: Bearer <CRON_SECRET>
    const cron = process.env.CRON_SECRET;
    const auth = String(headers["authorization"] || "").replace(/^Bearer\s+/i, "").trim();
    if (cron && auth && secretEqual(auth, cron)) return true;
  }
  const x = String(headers["x-gork-secret"] || "").trim();
  if (x && secretEqual(x, secret)) return true;
  const bearer = String(headers["authorization"] || "").replace(/^Bearer\s+/i, "").trim();
  if (bearer && secretEqual(bearer, secret)) return true;
  return false;
}

export async function readJsonBody(stream) {
  // stream-only: callers pass a Node request; pre-parsed bodies are handled at call sites
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > JSON_LIMIT) throw new h.HttpError(400, "body too large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new h.HttpError(400, "body must be JSON");
  }
}

export async function handle(brain, { method, url, body, headers = {} }) {
  try {
    if (!checkAuth(brain, headers, url)) {
      return { status: 401, body: { error: "bad or missing X-Gork-Secret" } };
    }
    const m = method.toUpperCase();
    const p = url.pathname.replace(/\/+$/, "") || "/";
    const needBody = ["POST", "PUT", "PATCH"].includes(m);
    const input = body !== undefined ? body : needBody ? {} : undefined;

    let out;
    switch (true) {
      case m === "GET" && p === "/health":
        out = { status: 200, body: h.health(brain) };
        break;
      case m === "GET" && p === "/tasks":
        out = { status: 200, body: h.listTasks(brain) };
        break;
      case m === "POST" && p === "/tasks":
        out = await h.saveTask(brain, input);
        break;
      case m === "DELETE" && /^\/tasks\/[^/]+$/.test(p):
        out = await h.deleteTask(brain, decodeURIComponent(p.split("/")[2]));
        break;
      case m === "POST" && p === "/run":
        out = await h.runNow(brain);
        break;
      case m === "GET" && p === "/skills":
        out = { status: 200, body: h.listSkills(brain) };
        break;
      case m === "POST" && p === "/skills":
        out = await h.saveSkill(brain, input);
        break;
      case m === "GET" && p === "/config":
        out = { status: 200, body: h.getConfigView(brain) };
        break;
      case m === "POST" && p === "/config":
        out = await h.postConfig(brain, input);
        break;
      case m === "GET" && p === "/v1/vault":
        out = { status: 200, body: h.vaultList(brain) };
        break;
      case m === "POST" && p === "/v1/credentials/google":
        out = await h.saveGoogleClient(brain, input);
        break;
      case m === "GET" && p === "/v1/credentials/google/status":
        out = { status: 200, body: h.googleClientStatus(brain) };
        break;
      case m === "POST" && p === "/v1/messages":
        out = await h.enqueueMessage(brain, input);
        break;
      case m === "GET" && /^\/v1\/jobs\/[^/]+$/.test(p): {
        const seen = url.searchParams.get("seen") === "1";
        out = { status: 200, body: await h.getJob(brain, decodeURIComponent(p.split("/")[3]), seen) };
        break;
      }
      case m === "GET" && /^\/v1\/conversations\/[^/]+\/messages$/.test(p):
        out = { status: 200, body: await h.conversationMessages(brain, decodeURIComponent(p.split("/")[3])) };
        break;
      case m === "POST" && p === "/v1/google/consent/start":
        out = await h.googleConsentStart(brain, input);
        break;
      case m === "POST" && p === "/v1/google/exchange":
        out = await h.googleExchange(brain, input);
        break;
      case m === "GET" && p === "/v1/google/accounts":
        out = { status: 200, body: h.googleAccounts(brain) };
        break;
      case m === "POST" && p === "/v1/google/revoke":
        out = await h.googleRevoke(brain, input);
        break;
      case m === "GET" && p === "/v1/browser/status":
        out = await h.browserStatus(brain);
        break;
      case m === "POST" && p === "/v1/browser/op":
        out = await h.browserOp(brain, input);
        break;
      case m === "POST" && p === "/v1/shell":
        out = await h.shell(brain, input);
        break;
      case m === "POST" && p === "/v1/secrets/handoff":
        out = await h.saveHandoffSecret(brain, input);
        break;
      case m === "GET" && p === "/v1/secrets/handoff":
        out = { status: 200, body: h.listHandoff(brain) };
        break;
      case m === "DELETE" && /^\/v1\/secrets\/handoff\/[^/]+$/.test(p):
        out = await h.deleteHandoff(brain, decodeURIComponent(p.split("/")[4]));
        break;
      case m === "POST" && p === "/v1/browser/control":
        out = await h.browserControl(brain, input);
        break;
      case m === "GET" && p === "/v1/browser/state":
        out = await h.browserState(brain);
        break;
      case m === "GET" && p === "/v1/agent/presence":
        out = { status: 200, body: await h.agentPresence(brain) };
        break;
      case m === "POST" && p === "/api/agent/standby":
        out = await h.setStandby(brain, input);
        break;
      // ---- mind-only layer ----
      case m === "POST" && p === "/api/agent":
        out = await h.apiAgent(brain, input);
        break;
      case m === "POST" && p === "/api/spawn":
        out = await h.apiSpawn(brain, input);
        break;
      case (m === "POST" || m === "GET") && p === "/api/tick":
        out = await tick(brain).then(async (r) => {
          await h.saveState(brain);
          return { status: 200, body: r };
        });
        break;
      case m === "GET" && p === "/api/memory":
        out = { status: 200, body: await h.apiMemoryGet(brain, url.searchParams.get("q"), url.searchParams.get("k")) };
        break;
      case m === "POST" && p === "/api/memory":
        out = await h.apiMemoryPost(brain, input);
        break;
      case m === "GET" && p === "/api/journal":
        out = { status: 200, body: await h.apiJournal(brain, url.searchParams.get("limit")) };
        break;
      case m === "GET" && p === "/api/brain":
        out = { status: 200, body: await h.apiBrain(brain) };
        break;
      default:
        out = { status: 404, body: { error: `not found: ${m} ${p}` } };
    }
    if (!out || out.status === undefined) out = { status: 200, body: out };
    return out;
  } catch (e) {
    if (e instanceof h.HttpError) return { status: e.status, body: { error: e.message } };
    return { status: 500, body: { error: String(e.message || e) } };
  }
}
