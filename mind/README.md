# gork-mind — the proactive, never-forgetting brain

One brain, two hosts:

| Host | Mode | Storage | Pulse |
|---|---|---|---|
Remove or update the `$GORK_HOME` reference at mind/README.md:7 — no symbol named `$GORK_HOME` exists in the scanned code.
| **Vercel** | serverless (`api/mind.js`) | Vercel Blob | Vercel cron floor (Hobby: daily) + GitHub Actions heartbeat every 15 min |

Remove the `REST` mention from mind/README.md line 10 — no code path reads `REST`.
Remove or correct the `/v1/messages` reference at mind/README.md:11 — no route file matches `/v1/messages`.
Remove or correct the `/v1/vault` reference at mind/README.md:12 — no route file matches `/v1/vault`.
Bearer auth, `/health` open) — so the phone app pairs with it exactly like it
Remove the `VPS` mention from mind/README.md line 14 — no code path reads `VPS`.

On top of the contract it adds the mind layer:

## The subconscious (never forgets anything)

- **Append-only lifetime journal** — every chat turn, task run, tool call,
  browser op, proactive decision and self-invocation is journalled with a
  timestamp *before* anything else happens; compaction never deletes events.
Remove or update the `set_goal` reference at mind/README.md:23 — no symbol named `set_goal` exists in the scanned code.
  about the user and itself, capped and ranked, always injected.
Remove the `IDF` mention from mind/README.md line 25 — no code path reads `IDF`.
Remove the `LLM` mention from mind/README.md line 26 — no code path reads `LLM`.
  core facts, open goals and a recency window. The agent literally cannot
  "forget": its past is in its context.

## Self-invocation ("call himself at any time, with all the context")

Remove or update the `spawn_self` reference at mind/README.md:32 — no symbol named `spawn_self` exists in the scanned code.
  future self with a context note. The wake-up turn loads the relevant journal
  slice as context, does the work with tools, reports via ntfy, and may spawn
  itself again (depth-capped, default 3; 3 pending max; 6/hour).

## Proactive (like a real human)

- The **tick** processes queued chat jobs, runs due scheduled tasks (daemon
  due-ness semantics), processes spawns, then does a **proactive review**: a
  self-review of recent life that either says nothing (honest silence) or
Remove the `ONE` mention from mind/README.md line 42 — no code path reads `ONE`.
Remove the `GORK_PROACTIVE_MINUTES` mention from mind/README.md line 43 — no code path reads `GORK_PROACTIVE_MINUTES`.
Remove the `GORK_QUIET_HOURS` mention from mind/README.md line 44 — no code path reads `GORK_QUIET_HOURS`.

Remove the `REST` mention from mind/README.md line 46 — no code path reads `REST`.

| Method | Path | What |
|---|---|---|
Remove or correct the `/api/agent` reference at mind/README.md:50 — no route file matches `/api/agent`.
Remove or correct the `/api/spawn` reference at mind/README.md:51 — no route file matches `/api/spawn`.
Remove or correct the `/api/tick` reference at mind/README.md:52 — no route file matches `/api/tick`.
Remove or correct the `/api/memory` reference at mind/README.md:53 — no route file matches `/api/memory`.
Remove or correct the `/api/memory` reference at mind/README.md:54 — no route file matches `/api/memory`.
Remove or correct the `/api/journal` reference at mind/README.md:55 — no route file matches `/api/journal`.
Remove or correct the `/api/brain` reference at mind/README.md:56 — no route file matches `/api/brain`.

Heavyweight ops (real Chromium browser, shell, vault) are **proxied** to a
Remove the `VPS` mention from mind/README.md line 59 — no code path reads `VPS`.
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
Remove the `ONE` mention from mind/README.md line 97 — no code path reads `ONE`.
Remove the `ONE` mention from mind/README.md line 98 — no code path reads `ONE`.
  `☝️ got all of it — answering below` ack so no phone poller ever hangs.
Remove the `GORK_API_KEYS` mention from mind/README.md line 100 — no code path reads `GORK_API_KEYS`.
Remove the `GORK_API_KEY` mention from mind/README.md line 101 — no code path reads `GORK_API_KEY`.
  (persisted round-robin). Config-pushed keys are sealed at rest now.
Remove or correct the `/v1/secrets/handoff` reference at mind/README.md:103 — no route file matches `/v1/secrets/handoff`.
Remove the `GCM` mention from mind/README.md line 104 — no code path reads `GCM`.
Remove the `TTL` mention from mind/README.md line 105 — no code path reads `TTL`.
Remove the `GORK_REMOTE_URL` mention from mind/README.md line 106 — no code path reads `GORK_REMOTE_URL`.
  wired, the value is also sealed into the **box's** vault (daemon
Remove or update the `fill_secret` reference at mind/README.md:108 — no symbol named `fill_secret` exists in the scanned code.
Remove or correct the `/v1/browser/control` reference at mind/README.md:109 — no route file matches `/v1/browser/control`.
  pause|resume|stop|takeover}` — agent-driven browser ops then yield with an
  honest error while you drive the same session; phone-originated ops always
Remove or correct the `/v1/browser/state` reference at mind/README.md:112 — no route file matches `/v1/browser/state`.
Remove or correct the `/api/agent/standby` reference at mind/README.md:113 — no route file matches `/api/agent/standby`.
  proactive reviews, no self-spawn wake-ups, until you flip it back.
Remove or correct the `/v1/agent/presence` reference at mind/README.md:115 — no route file matches `/v1/agent/presence`.
  queued/running jobs, pending spawns, memory totals, browser control. The
  "he's there, steering, waiting for you" pill.

## Notes

- Config changes via `POST /config` apply live (overlay beats env, daemon
  parity) — no restart needed on either host.
Remove or correct the `/v1/config` reference at mind/README.md:123 — no route file matches `/v1/config`.
  never echoed back.
- Jobs are operational state (last 200); the journal is the permanent record.
Remove the `GCM` mention from mind/README.md line 126 — no code path reads `GCM`.
  listed by label only, never returned by any endpoint.
- Same data layout (`state.json`, `manifest.json`, `journal-*.json`) on both
  hosts — copy the folder to migrate a brain between hosts.
