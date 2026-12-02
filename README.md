# Slug & Dandelion

A new site every month. Each release lives in its own folder, the old one goes to `/archive/`, and Cloudflare Pages builds everything into `dist/` on deploy.

---

## Repo structure

```
build.sh                        ← one variable to update each month
archive/
  archive.html                  ← public archive gallery
  archive_assets/               ← thumbnails + guestbook PDFs
  2026-03-Slug-&-Dandelion-Enterprises/   ← past sites
    data/                       ← exported JSON from Supabase
supabase/
  schema.sql
  archive_month.sh              ← export + wipe script
2026-12-Company-Holiday-Party/  ← current month (active site)
  index.html
  styles.css
  assets/
  js/                           ← config.js is generated here at build time
```

---

## Monthly release checklist

### 1 — Export and wipe the old site's data

```bash
cd supabase/
SUPABASE_URL=https://xxx.supabase.co \
SUPABASE_SERVICE_KEY=YOUR_SERVICE_ROLE_KEY \
./archive_month.sh \
  --output "../archive/YYYY-MM-Site-Name/data" \
  --truncate \
  rsvps comments site_counter
```

> **Service role key** — Supabase dashboard → Project Settings → API → `service_role`. Never commit it.
> Use `--dry-run` first to preview what will happen.

This exports `rsvps.json`, `comments.json`, `site_counter.json` into the archive folder, then clears the live tables.

---

### 2 — Create the new month's folder

```
YYYY-MM-Your-Site-Name/
  index.html
  styles.css
  assets/
  js/          ← leave empty; config.js is injected at build time
```

For Cloudflare cache-busting, append `?v=__ASSET_VERSION__` to local static assets in HTML (for example CSS, JS, images, and downloadable files). `build.sh` replaces the token on deploy so browsers request fresh files after every push.

---

### 3 — Screenshot the old site and add it to the archive gallery

1. Save the screenshot as `archive/archive_assets/YYYY-MM-Site-Name.png`.
2. Add a card to `archive/archive.html` (copy an existing card block).

---

### 4 — Set passwords for the new site

In the Supabase SQL editor, run:

```sql
select set_auth_password('portal', 'your-new-password');
-- Add more named keys as needed:
select set_auth_password('admin', 'another-password');
```

To check which keys exist (hashes only, never plaintext):

```sql
select name, updated_at from public.auth;
```

The `check_portal_key()` function used by existing portal JS automatically checks the `'portal'` key. For new pages with different passwords, call `check_auth_key('key-name')` instead.

---

### 5 — Point the build at the new month

In `build.sh`, update the one variable at the top:

```bash
CURRENT_MONTH="2026-06-Your-New-Site-Name"
```

Commit and push — Cloudflare picks it up automatically.

---

## Cloudflare Pages settings

| Setting | Value |
|---|---|
| Build command | `bash build.sh` |
| Build output directory | `dist` |
| Root directory | *(repo root)* |
| Environment variables | `SUPABASE_URL`, `SUPABASE_ANON_KEY` |

The build copies the current month's files to `dist/` and also copies `archive/` into `dist/archive/` so the gallery stays accessible at `/archive/archive.html`.

`build.sh` also writes `dist/_headers` for Cloudflare Pages so deployed files are served with no-cache headers (`/*`), ensuring browsers fetch fresh documents after each deploy. The one exception is the current site's `/assets/*`, which is cached for a year: reference those files with `?v=__ASSET_VERSION__` (in HTML or CSS) so each deploy gets fresh URLs.

---

## First-time Supabase setup

1. Create a free project at [supabase.com](https://supabase.com).
2. Run `supabase/schema.sql` in the SQL editor.
3. Set the initial portal password:
   ```sql
   select set_auth_password('portal', 'your-password');
   ```
4. Copy **Project URL** and **anon public key** into Cloudflare Pages environment variables as `SUPABASE_URL` and `SUPABASE_ANON_KEY`.

---

## Local dev

```bash
npx --yes browser-sync start --config bs-config.cjs
# open http://localhost:3000/2026-12-Company-Holiday-Party/
```

Config is not injected locally — create `js/config.js` manually from `js/config.example.js` (it's gitignored).

The BrowserSync config sets strict response headers so the browser does not cache local assets:
- `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0`
- `Pragma: no-cache`
- `Expires: 0`
- `Surrogate-Control: no-store`

It also disables `ETag` and `Last-Modified` in static responses to prevent revalidation-based cache reuse.

---

## RSVPs on Cloudflare (from 2026-12)

RSVPs are served by a Pages Function (`functions/api/rsvp.js`) backed by a D1 database, so the API and schema deploy with a git push. No Supabase needed for sites that only use this.

One-time setup in the Cloudflare dashboard:

1. **Storage & Databases → D1 → Create database** (any name, e.g. `slug-dandelion`).
2. **Pages project → Settings → Bindings → Add → D1 database**, variable name `DB`, for both Production and Preview. Redeploy.
3. Optional: add a secret `ADMIN_KEY` to read the hosts-only columns (email, phone, fav color, birthday, message to the host) at `/api/rsvp?key=YOUR_KEY`.

4. Optional: to get a Telegram message when someone RSVPs (`functions/_notify.js`):
   1. In Telegram, message **@BotFather**, send `/newbot` and follow the prompts. It gives you a token.
   2. Open your new bot and press **Start** (a bot can only message people who have started it).
   3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the number at `message.chat.id`.
   4. Add `TELEGRAM_BOT_TOKEN` (as a secret) and `TELEGRAM_CHAT_ID` to the Pages project, then redeploy. Several chat ids can be comma separated (each person presses Start first); a group's id works too, once the bot is added to the group.

   Each RSVP records when its message went out (`notified_at`). One that hasn't had a message, because Telegram refused it or the variables weren't set yet, is sent along with the next RSVP, oldest first, ten at a time. To check the setup, open `/api/notify-test?key=YOUR_ADMIN_KEY`: it sends a test message, shows which variables are set and what Telegram answered, and sends the next ten waiting RSVPs (reload until `pending` is 0). Variables only reach deployments built after they were added, and Production and Preview each have their own.

   The message has the name, plus-ones, position and department, both messages, contact details and the new headcount.

Archived sites have no database: when one that used Supabase is moved to `archive/`, export its tables to `data/*.json` (public — leave out contact details and private notes) and have its JS fall back to those files, as `archive/2026-08-SPORTS/js/rsvp.js` does.

The table is created automatically on first request. Every row is tagged with `CURRENT_MONTH` from `build.sh`, so changing that variable gives the new party an empty guest list — no export or wipe step.

Local dev with the API:

```bash
bash build.sh && npx wrangler pages dev dist --d1 DB
```

### Paper and wall textures (2026-12)

The paper surfaces and the wall are photographs from Unsplash (free under the Unsplash License), cropped and made to repeat:

- `paper-card.webp` — white textured paper by Olga Thelavart (`unsplash.com/photos/vS3idIiYxX0`)
- `paper-sleeve.webp` — kraft paper by Resource Boy (`unsplash.com/photos/zJBxYP-hIS8`)
- `wall.webp` — white painted wall by Augustine Wong (`unsplash.com/photos/kTg4NXEmfs8`), recoloured to a muted sage

### Crayons (2026-12)

A box of crayons peeks out at the bottom of the page (`js/crayons.js`). Opening it loads three.js (vendored in `assets/vendor/`, MIT) and brings up a 3D box holding 32 crayons at the bottom of the screen; with one in hand you can scribble on the wall (shared through `functions/api/scribbles.js`, in real pixels from the page's centre line, which is why the content column is the same width on every screen) and on your own card (saved to the `doodle` column). Both are visible to everyone. A box of magic erasers hides in the opposite corner; its pad is a brush that rubs out whatever part of a scribble it passes over: anyone's on the wall, but on cards only your own (the hosts can remove anything else in the D1 table). `assets/crayons.webp` (the labels) and `assets/crayon-box*.webp` (the box panels) are cut from photos supplied for the site.

### Sound effects (2026-12)

`js/sounds.js` synthesises every sound with Web Audio (no audio files): a time clock stamp when an RSVP is filed, paper slides for cards going in and out of pockets, a waxy scratch while drawing and a squeak while erasing (both louder the faster you move), cardboard thumps for the box lids and flaps, and a tick for picking up a crayon.

### Drawing history (2026-12)

Every wall stroke, erase and removal, and every change to a card's scribble, is appended to the `scribble_log` table (`functions/_history.js`) with a timestamp. `/back-office-tape.html` (unlinked, and it asks for the `ADMIN_KEY` secret) plays it back: play/pause, speed, a scrubber, and an option to squash quiet stretches; card scribbles are shown in a side panel as they stood at each point. `/api/history?key=…` returns the raw log, also only with `ADMIN_KEY`. The log only covers drawing done since it was added.
