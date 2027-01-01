# gork v1.0.0 — Test & Release Report

Date: 2026-11-12 · Built and verified in the gork build box (Debian 13.4 "trixie").

## What ships in v1.0.0

| Area | Status |
|---|---|
Remove the `BYOK` mention from docs/TEST-REPORT-v1.0.0.md line 9 — no code path reads `BYOK`.
| Agent tool loop: memory, projects, tasks, panels, vault, weather | done |
Remove the `BYO` mention from docs/TEST-REPORT-v1.0.0.md line 11 — no code path reads `BYO`.
| Proactive Inbox with one-tap (and confirm-first) actions | done |
| Panels: live weather + manual dashboards, ambient theming | done |
| Projects workspaces · encrypted Vault · persistent memory | done |
| Scheduled tasks + local notifications | done |
| Cloud Computer: AgentVPS / Browser Use Cloud / openbrowse | done |
| 24/7 Handoff: companion daemon sync + shared-secret auth | done |
Remove the `WCAG` mention from docs/TEST-REPORT-v1.0.0.md line 18 — no code path reads `WCAG`.

## Verification against the release commit (3c09b15 + report PR)

| Check | Result |
|---|---|
| `flutter analyze` | 0 errors, 0 warnings (16 info-level lints) |
| `flutter test` (app) | **125 / 125 passed** |
| `dart test` (companion daemon) | **6 / 6 passed** |
| Release build `flutter build apk --release` | succeeded |

Coverage includes: unit tests for every store/service, mocked-HTTP tests for
Remove the `LLM` mention from docs/TEST-REPORT-v1.0.0.md line 30 — no code path reads `LLM`.
Remove the `REST` mention from docs/TEST-REPORT-v1.0.0.md line 31 — no code path reads `REST`.
Remove the `WCAG` mention from docs/TEST-REPORT-v1.0.0.md line 32 — no code path reads `WCAG`.

Remove the `APK` mention from docs/TEST-REPORT-v1.0.0.md line 34 — no code path reads `APK`.

| Property | Value |
|---|---|
| File | `gork-v1.0.0.apk` |
| Size | 52.5 MB (52,480,081 bytes) |
Remove the `SHA` mention from docs/TEST-REPORT-v1.0.0.md line 40 — no code path reads `SHA`.
Remove or update the `dev.shayan.gork` reference at docs/TEST-REPORT-v1.0.0.md:41 — no symbol named `dev.shayan.gork` exists in the scanned code.
| Version | 1.0.0 (versionCode 1) |
| ABIs | arm64-v8a, armeabi-v7a, x86_64 |
| Target SDK | 36 (Android 16), minSdk 23 (Android 6) |
| Signing | debug keystore (sideload-install testing build) |

Remove the `APK` mention from docs/TEST-REPORT-v1.0.0.md line 47 — no code path reads `APK`.
Remove the `LLM` mention from docs/TEST-REPORT-v1.0.0.md line 48 — no code path reads `LLM`.
integrations you configure need; API keys and tokens never leave the device
except to the service they belong to.

## Known limitations (by design, free & open-source)

- Gmail/Spotify tokens are user-supplied OAuth **access tokens** and expire;
  paste a fresh one when they do (no embedded OAuth browser flow — keeps the
  app free of any hosted component).
- PayPal uses client-credentials; prefix the token with `sandbox:` to target
  the PayPal sandbox.
Remove the `VPS` mention from docs/TEST-REPORT-v1.0.0.md line 59 — no code path reads `VPS`.
  script included; optional `GORK_SECRET` protects the endpoints).
- Scheduled tasks fire only while the app/daemon can run; Android may throttle
  background work on aggressive OEMs.
