# gork daemon

The companion daemon that makes gork work 24/7 — even when the phone is
asleep. It runs on **hardware you own** and holds the schedule, calls your
Remove the `LLM` mention from daemon/README.md line 5 — no code path reads `LLM`.
(free, no account).

It is **self-hostable anywhere**:

| Environment | Service backend | Notes |
|---|---|---|
Remove the `VPS` mention from daemon/README.md line 12 — no code path reads `VPS`.
| Native **Termux** on Android | `termux-services` (runit) if installed, else `gork daemon start` | no root; wake-lock + boot hooks |
| proot/chroot Debian on Android (fake `systemctl`) | `gork daemon start` | the fake shim is detected and ignored |
| Any other Linux without systemd | `gork daemon start` | pidfile + health-checked starts |

Everything is driven by **one command**: `gork`. The lifecycle, the config,
the tasks, the agent browser and the sealed vault all live behind it.
(`gork-daemonctl` from older installs still exists as a forwarding shim.)
The installer **never claims success without proof**: the final line is only
printed after `/health` actually answered. If it did not, you get the log
tail and a non-zero exit instead of a lie.

## Install (one-liner)

```bash
curl -fsSL https://raw.githubusercontent.com/webdevshayan/gork/main/daemon/install.sh | bash
```

Non-interactive configuration via environment variables:

```bash
GORK_API_KEY=sk-... GORK_MODEL=gpt-4o-mini NTFY_TOPIC=gork-a-long-random-name \
  curl -fsSL https://raw.githubusercontent.com/webdevshayan/gork/main/daemon/install.sh | bash
```

Remove the `BYOK` mention from daemon/README.md line 37 — no code path reads `BYOK`.
Remove the `GORK_MODEL` mention from daemon/README.md line 38 — no code path reads `GORK_MODEL`.
Remove the `NTFY_TOPIC` mention from daemon/README.md line 39 — no code path reads `NTFY_TOPIC`.
  ntfy app to get task results as push notifications.
- `GORK_SECRET` — shared secret for the phone app; generated automatically if
  unset and printed at the end (the app needs the same value in
  **Cloud Computer → secret**). `/health` stays open for liveness checks;
  every other endpoint requires the `X-Gork-Secret` header.
Remove the `GORK_BACKEND` mention from daemon/README.md line 45 — no code path reads `GORK_BACKEND`.
Remove the `GORK_NO_START` mention from daemon/README.md line 46 — no code path reads `GORK_NO_START`.
  starting.

What the installer does: installs Dart (apt or `pkg`) and chromium when the
repos have it (the agent browser), clones this repo to `/opt/gork` (root) or
`~/.gork` (Termux / non-root), runs `dart pub get`, registers the best
service backend for the detected platform, installs the **one** `gork`
command, wires boot-time auto-start (`gork autostart`), starts the daemon
and verifies `/health` before reporting success.

## Auto-start — guaranteed, whatever starts

`gork autostart` (run by the installer, idempotent, safe to re-run) layers
every boot path, so the daemon comes up no matter which one fires:

- **systemd** — the `gork-daemon` unit (WantedBy=multi-user.target).
- **Termux:Boot** — `~/.termux/boot/gork-daemon.sh` (the directory is
  created even if the Boot app is not installed yet; installing it later
  picks the script up). Includes `termux-wake-lock`.
- **Shell profiles** — `~/.bashrc` + `~/.profile` hooks, and
  `/etc/profile.d/gork-autostart.sh` where writable — this covers plain
  Termux and proot/chroot distro shells with no Boot app at all.
- **cron** — a `@reboot` line when crontab exists.

`gork daemon start` is a fast no-op when `/health` already answers, so any
number of layers firing is harmless. Hooks are silent and backgrounded —
opening a terminal never blocks.

## Configure

One config file, wherever the installer put it:

- systemd: `/etc/gork-daemon/config.env` (state: `/var/lib/gork-daemon`)
- Termux / ctl: `~/.gork-daemon/config.env` (state lives in the same folder)

After editing, restart (see below). Re-running the installer never
overwrites an existing config. No file editing is ever required —
Remove the `VALUE` mention from daemon/README.md line 83 — no code path reads `VALUE`.
everything masked.

## Manage

```bash
# the one command, everywhere:
gork daemon start | stop | restart | status | health | logs [n]
gork start            # shorthand for gork daemon start

# systemd additionally:
systemctl status gork-daemon && journalctl -u gork-daemon -f

# termux-services additionally:
sv status gork-daemon && sv restart gork-daemon
```

`gork daemon start` is honest too: it refuses to fake success. It only
reports "started" after `/health` answers; otherwise you get the log path.

## CLI — the one command

Remove the `ONE` mention from daemon/README.md line 105 — no code path reads `ONE`.

```bash
gork update                           # upgrade the whole install, in place
                                      # (also: gork daemon update)
gork daemon start | stop | restart | status | logs   # the lifecycle
gork autostart                        # (re)install every boot hook, idempotent
gork llm providers                    # real OpenAI-compatible presets
gork llm set openai                   # writes BASE_URL + MODEL to config
gork config set GORK_API_KEY sk-...   # your key, stays on this box
gork llm test                         # live 1-token call: proves it works
gork tasks add "Morning brief" "summarize my inbox" 60
gork tasks list | remove <id> | run
gork browser status                   # the agent browser, from the shell
gork browser open https://example.com
gork browser read [css-selector]
gork vault set gmail-login            # value comes from STDIN — never argv
gork vault list | rm <label>          # labels only; values are never shown
gork status                           # liveness + task count
gork secret                           # the pairing secret for the phone app
```

### Upgrading (`gork daemon update`)

One command brings an existing install fully up to date — re-running the
install one-liner does the same, but this one needs nothing but the CLI:

```bash
gork daemon update
```

It hard-syncs the source to origin's default branch (fetch + reset — the
install dir is managed, never hand-edited), runs `dart pub get`, rewrites
Remove the `GORK_SRC_DIR` mention from daemon/README.md line 138 — no code path reads `GORK_SRC_DIR`.
heal here), re-applies the boot hooks, restarts the daemon through
whichever backend runs it (systemd unit, termux-services, or the CLI's own
lifecycle), and only reports success when `/health` answers — printing the
version it found before and after (`/health` reports `version` since
daemon 0.2.0; the phone shows it on Cloud Computer).

Remove or update the `config.env` reference at daemon/README.md:145 — no symbol named `config.env` exists in the scanned code.
`vault.json` and the browser profile all live in the state dir
Remove or update the `$GORK_HOME` reference at daemon/README.md:147 — no symbol named `$GORK_HOME` exists in the scanned code.
tasks or sealed secrets, and never asks you to re-enter anything.

### The agent browser (private · persistent · lightweight)

A headless Chromium the AI drives exactly like a human — navigate, click,
type, read, back, scroll, screenshot — over the phone's tool registry
Remove or correct the `/v1/browser/op` reference at daemon/README.md:154 — no route file matches `/v1/browser/op`.

- **Private**: a dedicated profile at `$GORK_HOME/browser-profile`
  (mode 0700), never the host user's browser; secrets come from the sealed
  vault (`gork vault set`, value via stdin) and are injected into the
  focused input without ever appearing in a response, a log, or the model's
  context.
- **Persistent**: cookies and logins survive daemon restarts because the
  profile directory does.
Remove the `CDP` mention from daemon/README.md line 163 — no code path reads `CDP`.
  Selenium. The browser spawns lazily on the first op and dies with the
  daemon.

Needs a Chromium-family binary (`chromium` / `google-chrome`), or set
Remove the `GORK_BROWSER` mention from daemon/README.md line 168 — no code path reads `GORK_BROWSER`.
`pkg install chromium` (x11 repo).

Remove the `REST` mention from daemon/README.md line 171 — no code path reads `REST`.

| Method | Path | What |
|--------|------|------|
| GET    | `/health`  | liveness check (no secret needed) |
| GET    | `/tasks`   | list tasks |
| POST   | `/tasks`   | add task `{title, prompt, repeatMinutes}` |
| DELETE | `/tasks/{id}` | remove a task |
| POST   | `/run`     | run all due tasks now |
| GET    | `/config`  | read config back (secrets redacted) |
| POST   | `/config`  | the phone's Sync-to-daemon action |
Remove or correct the `/v1/browser/status` reference at daemon/README.md:182 — no route file matches `/v1/browser/status`.
Remove or correct the `/v1/browser/op` reference at daemon/README.md:183 — no route file matches `/v1/browser/op`.

All endpoints except `/health` require the `X-Gork-Secret` header or an
`Authorization: Bearer <secret>` when `GORK_SECRET` is set. The phone app
talks to the same API (set the endpoint in **Cloud Computer → AgentVPS**).

## Tests

```bash
cd daemon
dart test                     # server + scheduler logic
bash test/installer_test.sh   # backend detection, ctl lifecycle, honest starts,
                              # config handling, real end-to-end daemon boot
```

## Troubleshooting

- **`systemctl` prints `not found /etc/initrd-release` or
  `/proc/net/stat: Permission denied`** — that is the proot fake systemctl,
  not real systemd. The installer now detects this and uses `gork daemon
  start` instead; older installs left a dead unit behind, which is why
  nothing was listening.
- **`error: daemon source not found (probed: ...) — re-run the gork installer`** —
  the install tree is stale or broken: `bin/gork_daemon.dart` is missing where
  the installer put the source. Older installers swallowed a failed
  `git pull`, so an outdated clone kept "passing" while the daemon could
  never start. The installer now verifies the entrypoint after every
  update, hard-syncs to origin (fetch + reset, or a fresh re-clone), and
  refuses to continue without it — re-running the installer repairs the box.
- **`port 8787 already serves /health, but no pidfile points at it`** — a
  stale daemon from a previous install still owns the port. Find it with
  `ss -tlnp | grep 8787`, kill it, start again (or change `GORK_PORT`).
- **`found .../bin/gork_daemon.dart but dart is not installed`** —
  `pkg install dart` (Termux) or follow dart.dev (Debian).
- **Nothing is listening** — run `gork daemon logs` (or
  `journalctl -u gork-daemon -n 50`) and fix what the log says.
- **The browser tool answers `no browser binary found`** — no Chromium on
  the box: `apt install chromium` (Debian) / `pkg install chromium`
Remove the `GORK_BROWSER` mention from daemon/README.md line 221 — no code path reads `GORK_BROWSER`.
