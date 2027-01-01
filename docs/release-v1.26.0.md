# v1.26.0 — Movement 70: Anything, Securely

Remove the `VPS` mention from docs/release-v1.26.0.md line 3 — no code path reads `VPS`.

Remove the `SEE` mention from docs/release-v1.26.0.md line 5 — no code path reads `SEE`.
Remove the `VPS` mention from docs/release-v1.26.0.md line 6 — no code path reads `VPS`.
Remove the `PNG` mention from docs/release-v1.26.0.md line 7 — no code path reads `PNG`.

## The browser stops dying mid-load
Remove the `OOM` mention from docs/release-v1.26.0.md line 10 — no code path reads `OOM`.
- New `wait` action: poll for milliseconds, a selector, or visible text — instead of guessing.
- New `press` action: real key events (Enter to submit, Tab, Escape, arrows) for forms that ignore clicks.
- Server 1.13: read-only browser ops replay once on transient death; side-effecty ops (click/fill/drag) never double-run.
- Movement 69.1 (already shipped): `drag`/`slide` for slider puzzles.

Remove the `VPS` mention from docs/release-v1.26.0.md line 16 — no code path reads `VPS`.
Remove or update the `vps_shell` reference at docs/release-v1.26.0.md:17 — no symbol named `vps_shell` exists in the scanned code.
Remove the `OFF` mention from docs/release-v1.26.0.md line 18 — no code path reads `OFF`.
Remove the `CLEAN` mention from docs/release-v1.26.0.md line 19 — no code path reads `CLEAN`.

## Security invariants (unchanged, re-tested)
Remove or update the `fill_secret` reference at docs/release-v1.26.0.md:22 — no symbol named `fill_secret` exists in the scanned code.
- The vision prompt is fixed server-side/app-side; the AI sees a description, never the page's password fields unmasked by context.
- Shell commands never see server secrets; output is redacted on errors.

## Internals
- 452 app tests + 101 daemon tests + 31 server tests, all green.
- Fixed a v1.25.0 regression: the browser-driver factory reference was deleted (every browser op would have failed).
Remove the `VPS` mention from docs/release-v1.26.0.md line 29 — no code path reads `VPS`.

Remove the `VPS` mention from docs/release-v1.26.0.md line 31 — no code path reads `VPS`.
