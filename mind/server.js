#!/usr/bin/env node
// gork-mind — long-running mode (Termux / VPS / any Linux box).
//   node server.js
// Env: GORK_PORT (8787), GORK_SECRET, GORK_HOME, GORK_API_KEY, GORK_BASE_URL,
//      GORK_MODEL, NTFY_TOPIC, GORK_PROACTIVE_MINUTES, GORK_QUIET_HOURS,
//      GORK_REMOTE_URL/GORK_REMOTE_SECRET (drive a daemon box's browser/shell),
//      GORK_STORE (file|blob)
// The internal loop gives the brain a pulse: chat jobs within ~2s, and a full
// tick (due tasks + self-invocations + proactive review) every 30s.

import http from "node:http";
import { createStore } from "./src/store.js";
import { handle, readJsonBody } from "./src/router.js";
import { processQueuedJobs } from "./src/proactive.js";
import { saveState } from "./src/handlers.js";

const PORT = Number(process.env.GORK_PORT) || 8787;

const brain = await createStore();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let body;
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    try {
      body = await readJsonBody(req);
    } catch (e) {
      const status = e.status || 400;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: e.message || "bad body" }));
      return;
    }
  }
  const out = await handle(brain, { method: req.method, url, body, headers: req.headers });
  await saveState(brain).catch(() => {});
  res.writeHead(out.status, { "content-type": "application/json" });
  res.end(JSON.stringify(out.body));
});

server.listen(PORT, () => {
  console.log(`[gork-mind] listening on :${PORT} backend=${brain.backend} persistent=${brain.backend !== "mem"}`);
});

// ---- the pulse ----
async function pulseJobs() {
  try {
    const done = await processQueuedJobs(brain, 2);
    if (done.length) await saveState(brain);
  } catch (e) {
    console.error("[gork-mind] job pulse error:", String(e.message || e));
  }
}
async function pulseTick() {
  try {
    const { tick } = await import("./src/proactive.js");
    await tick(brain);
    await saveState(brain);
  } catch (e) {
    console.error("[gork-mind] tick pulse error:", String(e.message || e));
  }
}
setInterval(pulseJobs, 2000);
setInterval(pulseTick, 30000);
pulseTick(); // wake up immediately on boot

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
