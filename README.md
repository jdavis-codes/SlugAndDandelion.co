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
functions/                      ← the API (Cloudflare Pages Functions); carries over every month
shared/                         ← pages that are the same every month, copied into dist/
  hosts/                        ← the hosts' notices page (/hosts/)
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

4. Optional: notices on your phone when someone RSVPs. See [Host notices](#host-notices) below.

Archived sites have no database: when one that used Supabase is moved to `archive/`, export its tables to `data/*.json` (public — leave out contact details and private notes) and have its JS fall back to those files, as `archive/2026-08-SPORTS/js/rsvp.js` does.

The table is created automatically on first request. Every row is tagged with `CURRENT_MONTH` from `build.sh`, so changing that variable gives the new party an empty guest list — no export or wipe step.

Local dev with the API:

```bash
bash build.sh && npx wrangler pages dev dist --d1 DB
```

---

## Host notices

The site can tell the hosts' phones when something happens on it. None of this belongs to a month: the code is in `functions/` and `shared/`, Telegram's variables stay on the Pages project, and signed-up devices stay in the database, so **a new month needs no setup**.

There are two channels. Each is off until it is set up, and a notice goes out on every one that is on.

| Channel | What you get | Set up |
|---|---|---|
| Telegram (`functions/_telegram.js`) | A bot messages a chat or a group | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| Web push (`functions/_webpush.js`) | A notification on each signed-up device, sent by the site itself | Nothing: sign up devices on `/hosts/` |

Telegram's variables go on the Cloudflare Pages project (Settings → Variables and Secrets). They only reach deployments built after they were added, and Production and Preview each have their own.

**`/hosts/`** (unlinked; it asks for the `ADMIN_KEY` secret), installed as the **Slug Central** app, is where a host turns notices on for a device. The key, the device's name and the notices switch are in a settings panel behind the gear (it opens by itself until a working key is in). Once the key is in, the app also shows the headcount and every RSVP of the current party, newest first, with messages and contact details; it reloads when opened, when you come back to it, and when a notice arrives, and tapping an RSVP notice opens it. Under its title it shows which version it is (the deploy's commit and when it was built); `build.sh` stamps these in and writes `/hosts/version.json`. Every page is served `no-store`, so opening it always loads the latest, but an installed app can stay open in the background for days: it checks `version.json` when you come back to it and every five minutes, and if a newer deploy is live it shows a **Reload** banner. `/api/notify-test?key=YOUR_ADMIN_KEY` sends a test on every channel and shows which are set up and what each answered.

### Telegram

1. In Telegram, message **@BotFather**, send `/newbot` and follow the prompts. It gives you a token.
2. Open your new bot and press **Start** (a bot can only message people who have started it), or add it to a group.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the number at `chat.id` (a group's starts with a minus).
4. Add `TELEGRAM_BOT_TOKEN` (as a secret) and `TELEGRAM_CHAT_ID`, then redeploy. Several chat ids can be comma separated.

### Web push

Slug Central works in a plain browser tab too: enter the key in the settings and you get the guest list and **Email everyone**. Notices need the installed app, so in a tab the settings panel shows how to install it for the browser you're in, with an **Install** button where the browser offers one (Chrome, Edge, Samsung Internet). Open the installed app, enter the hosts' key and press **Turn on notices**. (On an iPhone or iPad the app is required anyway: Apple only allows notifications from sites added to the Home Screen.)

The push services only take notices signed with a key pair, so the site makes its own the first time it is needed and keeps it in the `push_keys` table. Emptying that table signs every device off.

A device whose browser has dropped its subscription is forgotten the next time a notice is sent. The app's icon is the S&D logo debossed into the card paper (`shared/hosts/icon-*.png`, `apple-touch-icon.png`; `badge-96.png` is the white silhouette Android shows in the status bar).

If a device gets nothing, check that the system allows the browser's notifications (on a Mac: System Settings → Notifications → the browser, and Focus). In Chrome, `chrome://gcm-internals` (press Start Recording, then send a test) shows whether a push arrived and whether it could be read.

### Sluggy

Sluggy, the slug from the first office party, crawls along the bottom of Slug Central; tap him and he stops to type out a fact (`shared/hosts/sluggy.js`). His facts are the D1 table `sluggy_facts`, made with the first party's paper facts the first time it is needed, and they carry over from month to month. Edit them in the Cloudflare dashboard (D1 → your database → `sluggy_facts`), or in its console:

```sql
insert into sluggy_facts (fact) values ('Slugs have four noses.');
update sluggy_facts set fact = 'Something new.' where id = 3;
delete from sluggy_facts where id = 3;
```

The app picks up changes the next time it opens or comes back to the front, with no deploy. An empty table leaves him with nothing to say.

### Emailing guests

Slug Central has an **Email everyone** box: a subject and a message go to every guest of the current party who gave an email, one email each (nobody sees anyone else's address), with a line at the bottom saying why they got it. The email is dressed like the site: the envelope with the logo and the party's name on the wall texture, and the message typed on a time card under it with the date and subject (`compose` in `functions/api/blast.js`; its images are `shared/email/`, served at `/email/`, as JPEG and PNG since mail apps can't be relied on for WebP or SVG). Tick **CC everyone** to put all the guests on the To line instead, so they can reply all (Resend allows 50 addresses an email, so a bigger list goes in emails of 50). You can add a **picture**: it's shrunk to 1200px wide in the browser (a GIF goes as it is, up to 1.5 MB) and goes in the email itself as an inline attachment, shown under the message. You can also **attach files** (PDFs, say), as many as Resend takes on one email: 40 MB after Base64, about 30 MB of files. They upload to the site in 1 MB pieces when you send (`functions/api/blast-file.js`, the `email_files` table, cleared after a week) and Resend fetches them from there. Resend's batch sending can't carry attachments, so emails with a picture or files go one at a time (four a second); with **CC everyone** that's one email per 50 guests. (Older blasts showed their picture from `/api/blast-image`, which still works.) Before anything goes to guests, a confirmation shows who it's going to, how, the message, the picture and the attached files. **Send me a test** sends it only to the address you give, marked `[Test]`. Past blasts are listed under it (the `email_blasts` table). The API is `functions/api/blast.js`; sending is `functions/_email.js`.

It sends through [Resend](https://resend.com) (free for 3,000 emails a month, at most 100 a day). To set it up:

1. Sign up at resend.com and add the domain `slugdandelion.party` (Domains → Add domain). Add the DNS records it shows; if the domain's DNS is on Cloudflare, Resend can add them for you. Wait for it to say Verified.
2. Make an API key (API Keys → Create, "Sending access").
3. On the Pages project add `RESEND_API_KEY` (as a secret) and `EMAIL_FROM`, e.g. `Slug & Dandelion <party@slugdandelion.party>`. Optionally `EMAIL_REPLY_TO`, your own address, so replies reach you. Redeploy.

To use another provider, rewrite `sendEmails` in `functions/_email.js`: it gets a list of `{ to, subject, text, html }` and returns how each went.

### Being told about something else

`functions/_notify.js` knows nothing about RSVPs. From any function:

```js
import { notifyHosts } from "../_notify.js";

await notifyHosts(env, env.DB, {
  title: "New guestbook entry from Pat",   // first line: all a locked phone shows
  body: "…",                               // optional plain line(s) under it
  fields: [["Email", email], ["Note", note]], // optional; Telegram bolds the labels, empty ones are skipped
  url: "/",
});
```

`url` is where a tapped notification goes. It returns what each channel answered and never throws; call it inside `waitUntil(...)` so the visitor's reply doesn't wait on it.

What an RSVP notice says is `describe()` in `functions/_rsvp_notices.js`: the name with plus-ones and the new headcount on the first line, their message to the host right after it (so both show on a locked phone), then position and department and contact details. (The message to the boss is on their card and in Slug Central.) Change it there if next month's form has different fields.

### RSVPs that were missed

Each RSVP records when its notice went out (`notified_at`). One that hasn't had one, because nothing got through or no channel was set up yet, is sent along with the next RSVP, oldest first, ten at a time; the test at `/api/notify-test` sends the next ten too (again until `pending` is 0). This is per party, so a new month starts with nothing waiting.

To add a channel, write its send function (returning `[{ to, ok, status, detail }]`, never throwing) and add it to `notifyHosts`.

---

### Editing your RSVP (2026-12)

A card filed from this browser (its private key is in localStorage) shows an **Edit** button when it pops up. That puts the card's details back in the form, Sign & RSVP becomes **Save** (with **Cancel** beside it), and saving updates the card in its pocket (`PATCH /api/rsvp` with `card`, checked like a new RSVP; `GET /api/rsvp?id=…&card_key=…` reads it back). No notice goes to the hosts for an edit; Slug Central shows the change.

### Calling out (2026-12)

**Can't make it, calling out**, under Sign & RSVP, declines. The time card is punched at the clock like any other, but comes back up stamped NEXT TIME! XOXO, grows to the middle of the screen, gets a lipstick kiss with a bounce (`assets/kiss.webp`), then fades away instead of going into the rack. With reduced motion the paper card is stamped and kissed where it is. It's saved as an RSVP with `declined = 1` and no pocket: off the rack and out of the headcount, the hosts still get a notice ("Name can't make it · 7 total"), Slug Central lists it struck through with a "Can't make it" tag, and email blasts skip it.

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

### Union notice (2026-12)

An urgent notice pops up when the party page opens: the S&D United Workers Union has formed, with a photo of the signed list of demands (`assets/union-demands*.webp`; it links to a full-size copy). It's the `#union` dialog in `index.html`, shown by `js/union.js` until it has been closed once in that browser (`localStorage` key `union-notice-2026-12`). To show it to everyone again, change that key.
