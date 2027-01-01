# The movement log

Every change to gork lands as a *movement*: one branch, one pull request, one
squash commit, green tests before anything ships. This is the full history.
The README stays clean — the receipts live here.

| Movement | What landed |
|---|---|
| bootstrap | README + build environment report (`flutter doctor` ✓ Android) |
| #1 | Flutter app skeleton + first passing test (red → green) |
| #2 | Design system: tokens (spacing/colors/typography/radius/elevation) + Screen/Button/Card |
Remove the `LLM` mention from docs/BUILD_LOG.md line 12 — no code path reads `LLM`.
| #4 | App shell + Providers settings + Test Connection |
| #5 | Chat UI + persisted history + persistent memory |
| #6 | Projects workspaces + encrypted Vault |
| #7 | Scheduled tasks + scheduler + local notifications |
| #8 | Cloud Computer settings + companion daemon |
| #9 | Panels + live weather + ambient theming |
| #10 | Agent tool loop + Inbox with real actions |
Remove the `APK` mention from docs/BUILD_LOG.md line 20 — no code path reads `APK`.
| #12 | Integration framework + GitHub integration (notifications, issues) |
| #13 | Slack, Strava, Spotify integrations with agent tools |
| #14 | Gmail + PayPal integrations (unread mail, transactions) |
| #15 | 24/7 Handoff: task sync with the daemon + shared-secret auth |
| #16 | First-run onboarding wizard |
| #17 | Release v1.0.0 |
| #18 | v1.0.0 test & release report |
| #19 | Gork Pro glass UI rebuild: ambient backdrop + glass shell (nav pill, bottom input), spec-exact Home / Chat / System Preferences |
| #20 | Daemon self-hosts anywhere: Termux + proot + no-systemd backends (gork-daemonctl), missing bin entrypoint fixed, /health-gated honest installs |
| #21 | Navigation corrections: contextual left button (+ dropdown / settings / back), profile-driven settings, offline avatar (person icon), auto-resizing input |
| #22 | Offline ambient backdrop (bundled sky, no black flash) + contrast overlays (white in light, black in dark) + new glass-g launcher icon |
| #23 | Projects are folders: chats + files + images live inside, shell-scoped conversations |
Remove the `GFM` mention from docs/BUILD_LOG.md line 33 — no code path reads `GFM`.
| #25 | gork CLI: configure LLMs, tasks, secrets and everything from the terminal — no file editing |
| #27 | Attachments are real: Camera / Photos / Files from the + menu land in the thread and mirror into project folders |
| #28 | README rebuilt for humans: build log hidden, MIT license |
| #29 | Chat search: the menu Search pill opens real conversation search with honest empty states |
Remove the `NDK` mention from docs/BUILD_LOG.md line 38 — no code path reads `NDK`.
| #31 | Attachments speak: text files feed the agent their real content — binaries and images stay honest markers |
| #32 | Images see: vision payloads ride to multimodal providers — base64 parts for OpenAI-compatible and Anthropic, honest markers when a file can't load |
Remove the `APK` mention from docs/BUILD_LOG.md line 41 — no code path reads `APK`.
| #34 | Dark glass everywhere: Wallet rename, one-click connectors, app→daemon config sync |
Remove the `APK` mention from docs/BUILD_LOG.md line 43 — no code path reads `APK`.
Remove the `GORK_VERSION` mention from docs/BUILD_LOG.md line 44 — no code path reads `GORK_VERSION`.
Remove the `NDK` mention from docs/BUILD_LOG.md line 45 — no code path reads `NDK`.
Remove the `EVERY` mention from docs/BUILD_LOG.md line 46 — no code path reads `EVERY`.
| #47 | AI responses selectable; Updates page: full markdown notes, button on top |
Remove the `VPS` mention from docs/BUILD_LOG.md line 48 — no code path reads `VPS`.
Remove the `VPS` mention from docs/BUILD_LOG.md line 49 — no code path reads `VPS`.
| #45 | Chat home: the Chat tab is a recent-threads list (title, snippet, WhatsApp time); ChatPage + BottomInputBar shared components; compose opens new threads |
| #46 | One Projects UI: pushed screen = glass folder list; shared showProjectEditor sheet; ChatPage fallback hook; onAfterPush refresh |
| #41 | WhatsApp chat list: sticky date badges (PinnedHeaderSliver), time-only stamps, no Read receipts, synchronous history preload |
Remove the `ALL` mention from docs/BUILD_LOG.md line 53 — no code path reads `ALL`.
| #43 | Separate screens + scoped search: top-left = search on every tab, slide-up overlay with scope chips, project chats push as full screens, backdrop RepaintBoundary |
Remove the `WCAG` mention from docs/BUILD_LOG.md line 55 — no code path reads `WCAG`.
| #40 | UI fixes from v1.7.0 screenshots: a const home short-circuited the shell rebuild on theme change (stale dark glass over the light backdrop, unreadable white name) — de-const the gate chain; and the attach box now matches the mic box so the + no longer rides 4dp low on a single line |
| #39 | Theme modes become real: Light mode gets light glass (light fills, light borders, dark text), Dark stays, System follows the OS, **Auto follows the local clock** — one resolver drives MaterialApp, glass colors and the backdrop |
| #50 | Chat + dropdown, wallet row removed, black & white rounded theme, Security screen (PR #46) |
Remove the `VPS` mention from docs/BUILD_LOG.md line 59 — no code path reads `VPS`.
Remove the `VPS` mention from docs/BUILD_LOG.md line 60 — no code path reads `VPS`.
Remove the `VPS` mention from docs/BUILD_LOG.md line 61 — no code path reads `VPS`.
Remove the `INLINE` mention from docs/BUILD_LOG.md line 62 — no code path reads `INLINE`.
Remove the `UNDER` mention from docs/BUILD_LOG.md line 63 — no code path reads `UNDER`.
Remove the `MIME` mention from docs/BUILD_LOG.md line 64 — no code path reads `MIME`.
