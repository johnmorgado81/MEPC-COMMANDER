# Gridline Private

Private executive-opportunity workspace. Hidden from public, single authorized user.

- **Data:** stays in your Google account. Register = Google Sheet, dossiers = Google Docs, both in a Drive folder "Gridline Private" the app creates. Gmail is read-only (search recruiter mail, add to register).
- **No server, no database.** Static files only. The browser talks straight to Google APIs with your own sign-in. Nothing is stored on Cloudflare or Supabase.
- **Access:** (1) Cloudflare Access email gate in front of the subdomain, (2) Google sign-in locked to one address, any other account is rejected and its token revoked, (3) Google itself: without your account token there is no data to see.
- **Hidden:** `X-Robots-Tag: noindex`, `robots.txt` disallow all, no links from public sites, strict CSP, no-referrer, no caching.
- **Session:** token held in memory only, revoked on sign-out, auto sign-out after 30 min idle.

## Setup (one time, ~15 min)

### 1. Google OAuth client
1. console.cloud.google.com → create project `gridline-private`.
2. APIs & Services → Library → enable **Google Drive API**, **Google Sheets API**, **Gmail API**.
3. OAuth consent screen → User type **External** → app name "Gridline Private" → add your Gmail as a **Test user**. Leave publishing status on **Testing** (no Google verification needed for a single user).
4. Scopes: `.../auth/drive.file`, `.../auth/gmail.readonly`, `openid`, `email`.
5. Credentials → Create credentials → OAuth client ID → **Web application**.
   Authorized JavaScript origins: `https://exec.gridlinenetwork.com` (and the `*.pages.dev` URL while testing). No redirect URI needed.
6. Paste the client ID and your Gmail address into `config.js`. The client ID is public by design; there is no secret in this app.

### 2. Cloudflare Pages
1. Workers & Pages → Create → Pages → connect repo `mepc-commander`.
2. Project name `gridline-private`, production branch `main`, build command none, **root directory `gridline`**, output `/`.
3. Custom domains → add `exec.gridlinenetwork.com`.

### 3. Cloudflare Access (do this before adding the custom domain to DNS)
1. Zero Trust → Access → Applications → Add → Self-hosted.
2. Domain `exec.gridlinenetwork.com`. Also add `gridline-private.pages.dev` so the preview URL is gated too.
3. Policy: Allow → Include → Emails → your address. Login method: One-time PIN.
4. Session duration 24h.

## Data model (sheet "Opportunities")
`ID, Company, Role, Location, Comp, Source, Contact, Status, Fit, Next Action, Next Date, Dossier URL, Notes, Updated`

Edit the sheet directly in Google Sheets any time; the app reads columns by header name.
Status values: Identified, Researching, Contacted, Applied, Interviewing, Offer, On Hold, Declined, Closed.

## Notes
- `drive.file` scope: the app can only see files it created, not the rest of your Drive.
- Do not add a Google API key, client secret or service-account file to this folder.
