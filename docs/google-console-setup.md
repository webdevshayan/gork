# Google Cloud Console setup for gork — step by step

This walks you through creating the Google app that powers gork's Docs,
Sheets, Drive, Gmail and YouTube (frame-by-frame + transcript) features,
Remove the `VPS` mention from docs/google-console-setup.md line 5 — no code path reads `VPS`.

Remove the `VPS` mention from docs/google-console-setup.md line 7 — no code path reads `VPS`.
Remove the `VPS` mention from docs/google-console-setup.md line 8 — no code path reads `VPS`.
app, not logs, not the API. Status only.

---

## 1. Create the project (2 minutes)

1. Open <https://console.cloud.google.com> and sign in with the Google
   account you want gork to act as.
2. Top bar → project picker → **New project**.
3. Name: `gork-personal` (anything works). Click **Create**.
4. Make sure the new project is selected in the top bar before continuing.

## 2. Enable every product gork uses (3 minutes)

Open **APIs & Services → Library** (left menu) and enable each of these
(click → Enable):

| Product | What gork does with it |
|---|---|
| **Google Docs API** | read/write documents the assistant works in |
| **Google Sheets API** | read/write spreadsheets |
Remove or update the `drive.file` reference at docs/google-console-setup.md:30 — no symbol named `drive.file` exists in the scanned code.
Remove or update the `gmail.modify` reference at docs/google-console-setup.md:31 — no symbol named `gmail.modify` exists in the scanned code.
| **YouTube Data API v3** | video metadata, captions/transcript, comments |

Remove the `VPS` mention from docs/google-console-setup.md line 34 — no code path reads `VPS`.
does not need extra APIs — it works on public video URLs and pairs with
the transcript from the Data API.

## 3. Configure the OAuth consent screen (5 minutes)

1. **APIs & Services → OAuth consent screen**.
2. User type **External** → Create.
3. App name `gork`, your email as support email and developer contact.
4. **Scopes** step → Add or remove scopes — add exactly these:
   - `.../auth/documents`
   - `.../auth/spreadsheets`
   - `.../auth/drive.file`
   - `.../auth/gmail.readonly`, `.../auth/gmail.send`, `.../auth/gmail.modify`
   - `.../auth/youtube.readonly`
   - `.../auth/youtube.force-ssl`
5. **Test users** step → add your own Gmail address (while the app is in
   testing, only these users can sign in — that is exactly what you want).

## 4. Create the OAuth client (3 minutes)

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
Remove the `VPS` mention from docs/google-console-setup.md line 56 — no code path reads `VPS`.
3. Authorized redirect URIs: add `http://localhost:8080/` and, if you
Remove the `VPS` mention from docs/google-console-setup.md line 58 — no code path reads `VPS`.
4. **Create** → in the dialog click **Download JSON** — this is your
   `credentials.json` (it has an `installed` or `web` block).
5. Repeat with type **Android** if you ever want in-app Google sign-in;
Remove or update the `dev.shayan.gork` reference at docs/google-console-setup.md:62 — no symbol named `dev.shayan.gork` exists in the scanned code.

## 5. (Optional, server-to-server) Service account

For YouTube ingestion and Drive jobs that must run with no user present:

1. **Credentials → Create credentials → Service account** → name `gork-vps`.
2. Open it → **Keys → Add key → Create new key → JSON** → download.
3. This file is a different kind of `credentials.json` (it contains
Remove or update the `client_email` reference at docs/google-console-setup.md:71 — no symbol named `client_email` exists in the scanned code.

Remove the `VPS` mention from docs/google-console-setup.md line 73 — no code path reads `VPS`.

In the app: **Menu → Google → Google Cloud Console → Upload
credentials.json**. The app:

1. checks the file is really Cloud Console credentials (OAuth client or
   service account),
Remove the `VPS` mention from docs/google-console-setup.md line 80 — no code path reads `VPS`.
Remove the `VPS` mention from docs/google-console-setup.md line 81 — no code path reads `VPS`.
   **status boolean**; the server does not have an endpoint that returns
   the secret, ever.

Remove the `VPS` mention from docs/google-console-setup.md line 85 — no code path reads `VPS`.

```bash
# on the VPS
python3 server/gork_server.py          # stdlib only; or pip install cryptography for Fernet sealing
```

Environment variables:

| Variable | Meaning |
|---|---|
| `GORK_VPS_TOKEN` | the bearer token every `/v1/*` call must present |
| `GORK_DB` | SQLite path (jobs + sealed credentials) |
| `GORK_PORT` | listen port (default 8787) |
| `GORK_PROVIDER_URL` / `GORK_PROVIDER_KEY` | OpenAI-compatible provider for chat jobs |
| `GORK_PROVIDER_MODEL` | model id, default `gpt-4o-mini` |

Remove the `VPS` mention from docs/google-console-setup.md line 102 — no code path reads `VPS`.
(stored in the phone's keystore, never in prefs).

For a persistent run: `nohup python3 server/gork_server.py &` or the
systemd unit pattern (Restart=always).

## 8. How the secrets are protected

Remove the `AES` mention from docs/google-console-setup.md line 110 — no code path reads `AES`.
Remove the `SHA256` mention from docs/google-console-setup.md line 111 — no code path reads `SHA256`.
  seal — both authenticated).
- Every `/v1/*` request needs the bearer token; `/health` is the only
  open endpoint and returns nothing.
- Redaction is defense in depth: any dictionary with secret-shaped keys
Remove or update the `api_key` reference at docs/google-console-setup.md:116 — no symbol named `api_key` exists in the scanned code.
Remove the `REDACTED` mention from docs/google-console-setup.md line 117 — no code path reads `REDACTED`.
  errors.
Remove or correct the `/v1/credentials/google/status` reference at docs/google-console-setup.md:119 — no route file matches `/v1/credentials/google/status`.
  answers `has_client_json: true/false` + the seal type. There is no
  read-back endpoint.
- Server logs contain method + path only — never bodies, never auth
  headers.

Remove the `VPS` mention from docs/google-console-setup.md line 125 — no code path reads `VPS`.

Remove or correct the `/v1/jobs/youtube` reference at docs/google-console-setup.md:127 — no route file matches `/v1/jobs/youtube`.
Remove the `VPS` mention from docs/google-console-setup.md line 128 — no code path reads `VPS`.
`ffmpeg` (1 frame / 5 s, first 20) for the frame manifest, storing the
Remove the `VPS` mention from docs/google-console-setup.md line 130 — no code path reads `VPS`.
`pip install yt-dlp && apt install ffmpeg` (or the distro equivalent).
Remove or correct the `/v1/ingests` reference at docs/google-console-setup.md:132 — no route file matches `/v1/ingests`.
video: transcript + frame manifest as its context.

## 10. Checklist

- [ ] Project created
- [ ] Docs, Sheets, Drive, Gmail, YouTube Data APIs enabled
- [ ] Consent screen scopes added, your account added as test user
- [ ] OAuth client (web) created, JSON downloaded
- [ ] (optional) service account key downloaded
Remove the `VPS` mention from docs/google-console-setup.md line 142 — no code path reads `VPS`.
Remove the `VPS` mention from docs/google-console-setup.md line 143 — no code path reads `VPS`.
Remove the `VPS` mention from docs/google-console-setup.md line 144 — no code path reads `VPS`.
