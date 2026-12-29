# gork-mind — the proactive, never-forgetting brain

One brain, two hosts:

| Host | Mode | Storage | Pulse |
|---|---|---|---|
| **Termux / VPS** | long-running `node server.js` | file (`$GORK_HOME`) | internal loop — chat jobs ~2s, full tick every 30s |
| **Vercel** | serverless (`api/mind.js`) | Vercel Blob | Vercel cron floor (Hobby: daily) + GitHub Actions heartbeat every 15 min |

It speaks the **entire gork daemon REST contract** (`/health`, `/tasks`, `/run`,
`/config`, `/skills`, `/v1/messages`, `/v1/jobs/*`, `/v1/conversations/*`,
`/v1/browser/*`, `/v1/vault`, `/v1/google/*`, ntfy push, `X-Gork-Secret` /
Bearer auth, `/health` open) — so the phone app pairs with it exactly like it
pairs with a VPS daemon: **Cloud Computer → AgentVPS → this URL + the secret**.

On top of the contract it adds the mind layer:

## The subconscious (never forgets anything)

- **Append-only lifetime journal** — every chat turn, task run, tool call,
  browser op, proactive decision and self-invocation is journalled with a
  timestamp *before* anything else happens; compaction never deletes events.
- **Curated core** — facts (`remember`) and goals (`set_goal`) the agent keeps
  about the user and itself, capped and ranked, always injected.
- **Retrieval** — pure-JS TF-IDF-lite over the whole journal (no embedding API
  needed) + recency boost, injected into every single LLM call alongside the
  core facts, open goals and a recency window. The agent literally cannot
  "forget": its past is in its context.

## Self-invocation ("call himself at any time, with all the context")

- `spawn_self` tool (or `POST /api/spawn`): the agent queues a task for its
  future self with a context note. The wake-up turn loads the relevant journal
  slice as context, does the work with tools, reports via ntfy, and may spawn
  itself again (depth-capped, default 3; 3 pending max; 6/hour).

## Proactive (like a real human)

- The **tick** processes queued chat jobs, runs due scheduled tasks (daemon
  due-ness semantics), processes spawns, then does a **proactive review**: a
  self-review of recent life that either says nothing (honest silence) or
  sends ONE short, memory-anchored message via ntfy, optionally spawning
  itself. Rate-limited by `GORK_PROACTIVE_MINUTES` (default 180) with
  `GORK_QUIET_HOURS` (default `23:00-08:00`).

## REST — mind layer

| Method | Path | What |
|---|---|---|
| POST | `/api/agent` `{text, mode?}` | one synchronous agent turn (full tool loop + subconscious) |
| POST | `/api/spawn` `{task, note?}` | wake the agent later with full context |
| POST/GET | `/api/tick` | the heartbeat (accepts `Bearer $CRON_SECRET` for Vercel cron / GitHub Actions) |
| GET | `/api/memory?q=&k=` | search the subconscious |
| POST | `/api/memory` `{fact?, goal?, status?, importance?}` | remember / set-goal |
| GET | `/api/journal?limit=` | read the raw lifetime log |
| GET | `/api/brain` | full diagnostics: backend, persistence, memory, jobs, spawns, config |

Heavyweight ops (real Chromium browser, shell, vault) are **proxied** to a
`GORK_REMOTE_URL` box (run the daemon on Termux/VPS and point the mind at it);
without one, every op returns an honest `{ok:false, error: …}` instead of
pretending.

## Deploy — Vercel

```bash
cd mind
vercel link --project gork            # creates/links the project
vercel env add GORK_SECRET            # + provider keys, NTFY_TOPIC, CRON_SECRET
vercel --prod
```

Storage: add a Vercel Blob store to the project (Storage tab → Blob → connect)
— `BLOB_READ_WRITE_TOKEN` is injected automatically and the brain persists in
`gork-mind/*`. Without it the mind runs but reports `persistent:false` in
`/health` (honest).

## Deploy — Termux

```bash
curl -fsSL https://raw.githubusercontent.com/webdevshayan/gork/main/mind/termux-install.sh | bash
```

Self-installs Node, registers `termux-services` (or a pidfile ctl), wires
Termux:Boot + wake-lock, health-gates everything. Configure with:

```bash
GORK_HOME=~/.gork-mind-state
$EDITOR $GORK_HOME/config.env   # or export GORK_* env vars before install
```

## What v1.1.0 added — the alive layer

- **Live-aware generation**: when you message him while he's typing, the
  in-flight turn absorbs your message between tool rounds (journalled as an
  `interjection`) and reshapes the reply — he alters what he was about to say.
  A message landing during a plain generation triggers one fold-in round.
- **Coalescing (fewer provider calls)**: a burst of N texts becomes ONE
  provider turn and ONE real reply bubble; the earlier messages carry a tiny
  `☝️ got all of it — answering below` ack so no phone poller ever hangs.
- **Multi-key rotation**: `GORK_API_KEYS` (comma-separated) joins
  `GORK_API_KEY` as a key pool; 429/401/402/403/5xx rotate to the next key
  (persisted round-robin). Config-pushed keys are sealed at rest now.
- **Secret handoff (he can USE, never READ)**: `POST /v1/secrets/handoff`
  `{label, value, ttlSeconds?, oneTime?, pushToBox?}` — sealed AES-256-GCM,
  TTL'd, one-time-consume, never returned by any endpoint, never journalled
  (valueless marker only), never in model context. With `GORK_REMOTE_URL`
  wired, the value is also sealed into the **box's** vault (daemon
  `POST /v1/vault/entries`, new in daemon 0.7.0) where `fill_secret` uses it.
- **Browser takeover**: `POST /v1/browser/control` `{action|command:
  pause|resume|stop|takeover}` — agent-driven browser ops then yield with an
  honest error while you drive the same session; phone-originated ops always
  pass through. `GET /v1/browser/state` merges live status + control.
- **Standby**: `POST /api/agent/standby` `{on:true}` — he goes quiet: no
  proactive reviews, no self-spawn wake-ups, until you flip it back.
- **Presence**: `GET /v1/agent/presence` — awake, standby, provider/key count,
  queued/running jobs, pending spawns, memory totals, browser control. The
  "he's there, steering, waiting for you" pill.

## Notes

- Config changes via `POST /config` apply live (overlay beats env, daemon
  parity) — no restart needed on either host.
- `POST /v1/config` redacts `GORK_API_KEY` and `GORK_CONNECTOR_*`; values are
  never echoed back.
- Jobs are operational state (last 200); the journal is the permanent record.
- Secrets are sealed with AES-256-GCM (`GORK_SEAL_KEY` or `GORK_SECRET`),
  listed by label only, never returned by any endpoint.
- Same data layout (`state.json`, `manifest.json`, `journal-*.json`) on both
  hosts — copy the folder to migrate a brain between hosts.
