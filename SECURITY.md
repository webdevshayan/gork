# Security Policy

## Reporting a vulnerability

Email **webdevshayan@gmail.com** with reproduction steps and affected versions. You will get a reply within 48h. Please do not open a public issue for exploitable bugs.

## Incident notice — Android release signing material (issue #51)

**What happened.** `android/key.properties` (store + key passwords) and `android/app/gork-release.keystore` were committed to this public repository on 2026-11-19 and untracked on 2026-12-12. Untracking does not remove git history: the material stayed recoverable from historical commits until a history rewrite.

**Impact.** Anyone with a clone could reconstruct the release signing key. APKs distributed before 2026-12-12 were signed with this material and should be treated as compromised (a holder of the key can craft update-takeover builds).

**Status — 2027-01-02:**

- [x] Files untracked from tip of main (2026-12-12, issue #51 sweep)
- [x] `.gitignore` hardened at repo root so the paths cannot be re-committed
- [ ] Signing key rotated (new keystore generated outside the repo)
- [ ] Git history purged (`git-filter-repo`) and force-pushed
- [ ] Clean release published, signed with the new key
- [ ] Issue #51 closed once rotation + purge are verified

**Action for users:** uninstall any gork APK built before 2026-12-12; install only releases published after the rotation announcement.

## Commitment

Never commit signing material. The keystore lives outside all repositories, and CI will run a secret scanner on future commits.
