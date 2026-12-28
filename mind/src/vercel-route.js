// Shared Vercel route factory: every api/*.js file is a thin wrapper that
// declares its canonical path and delegates to the same router the Termux
// server uses. Dynamic segments are rebuilt from the request URL.
// No rewrites, no path magic — Vercel's native file convention only.

import { createStore } from "./store.js";
import { handle, readJsonBody } from "./router.js";
import { saveState } from "./handlers.js";

export const ROUTE_CONFIG = { maxDuration: 60 };

export function route(pathOrFn) {
  return async function handler(req, res) {
    try {
      const brain = await createStore();
      const host = req.headers.host || "localhost";
      const raw = new URL(req.url, `https://${host}`);
      const path = typeof pathOrFn === "function" ? pathOrFn(raw) : pathOrFn;
      const url = new URL(path, `https://${host}`);
      for (const [k, v] of raw.searchParams) url.searchParams.set(k, v);

      let body;
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
        if (req.body && typeof req.body === "object") body = req.body;
        else if (typeof req.body === "string") {
          try {
            body = JSON.parse(req.body);
          } catch {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "body must be JSON" }));
            return;
          }
        } else body = await readJsonBody(req);
      }
      const out = await handle(brain, { method: req.method, url, body, headers: req.headers });
      await saveState(brain).catch(() => {});
      res.writeHead(out.status, { "content-type": "application/json" });
      res.end(JSON.stringify(out.body));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
  };
}
