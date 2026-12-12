# TOUCHPOINTS.md — gork feature-to-files map (fleet law 8)

Find-anything-fast: per feature area, the exact files that must change when
implementing something. Every path below is verified to exist on `main`
(2026-12-13). App = Flutter (`dev.shayan.gork`), plus a Dart daemon/CLI and a
Python sidecar server.

| Feature area | Files that must change |
| --- | --- |
| App entry / shell / navigation | `lib/main.dart`, `lib/app.dart`, `lib/screens/gork_shell.dart`, `lib/screens/gork_home.dart`, `lib/screens/menu_screen.dart` |
| A new screen / tab | `lib/screens/<new>_screen.dart` + registration in `lib/screens/gork_shell.dart` (or `gork_home.dart`) + routes/constants where referenced |
| Chat / agent conversation | `lib/screens/chat_screen.dart`, `lib/screens/chat_page.dart`, `lib/services/chat_service.dart`, `lib/services/agent_service.dart`, `lib/services/llm_client.dart` |
| LLM providers / BYOK / credentials | `lib/screens/providers_screen.dart`, `lib/providers/providers.dart`, `lib/services/llm_client.dart`, `lib/services/secure_store.dart`, `lib/services/credential_uploader.dart` |
| Accounts & Google surface | `lib/screens/accounts_screen.dart`, `lib/screens/google_accounts_screen.dart`, `lib/services/google_accounts.dart`, `lib/services/google_oauth_service.dart`, `lib/services/gmail_service.dart` |
| Inbox / notifications | `lib/screens/inbox_screen.dart`, `lib/services/inbox_service.dart`, `lib/services/notifications.dart`, `lib/services/outbox.dart` |
| Integrations (Slack/Spotify/Strava/PayPal/weather/GitHub) | `lib/screens/integrations_screen.dart` + the matching `lib/services/<name>_service.dart` + `lib/services/integrations.dart` |
| Tasks / scheduler | `lib/screens/tasks_screen.dart`, `lib/services/tasks_store.dart`, `lib/services/scheduler.dart` |
| Projects | `lib/screens/projects_screen.dart`, `lib/screens/projects_surface.dart`, `lib/services/projects_store.dart` |
| Panels / cloud computer | `lib/screens/panels_screen.dart`, `lib/screens/cloud_computer_screen.dart`, `lib/services/panels_store.dart`, `lib/services/cloud_computer_store.dart` |
| Vault (encrypted secrets) | `lib/services/vault_store.dart`, `lib/services/secure_store.dart`, `lib/screens/security_screen.dart` |
| Memory rooms | `lib/services/memory_rooms.dart`, `lib/services/memory_store.dart` |
| Browser / handoff / applinks | `lib/services/browser_service.dart`, `lib/services/handoff_service.dart`, `lib/services/applink_service.dart` |
| Skills | `lib/screens/skills_screen.dart`, `lib/services/skills_store.dart`, `lib/services/tool_registry.dart` |
| Profile / onboarding / theme / search / updates | `lib/screens/profile_edit_screen.dart`, `lib/screens/onboarding_screen.dart`, `lib/screens/theme_preferences_screen.dart`, `lib/screens/search_screen.dart`, `lib/screens/updates_screen.dart`, `lib/services/update_service.dart` |
| Android packaging / signing | `android/app/build.gradle.kts`, `android/.gitignore`, untracked local `android/key.properties` or `GORK_KEYSTORE_*` env (issue #51: tracked signing material is banned; guard task `checkNoTrackedSigningMaterial` fails the build if git tracks `key.properties` / `*.keystore` / `*.jks`) |
| Release / APK scripts | `scripts/release_apk.sh`, `scripts/check_release_apk.sh`, `scripts/patch_flutter_tools_repos.sh`, `docs/release-v1.26.0.md` (latest example) |
| Daemon / CLI | `daemon/bin/gork_daemon.dart`, `daemon/bin/gork_cli.dart`, `daemon/lib/*.dart` (control, scheduler, browser agent, self-update, job store), `daemon/gork-daemonctl`, `daemon/install.sh` |
| Sidecar server | `server/gork_server.py`, `server/test_server.py`, `server/fake_provider.py` |
| Tests (app) | `test/` (Flutter suite — the app's quality gate together with the release size gate; lint-vital is off, see `android/app/build.gradle.kts`) |
