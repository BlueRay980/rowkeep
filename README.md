# Rowkeep

Scan receipts into tables you can paste anywhere. It's a web app you install to your home screen, and everything stays on your phone.

## Put it online (GitHub Pages, free)

1. Create a new public repo on GitHub, for example `rowkeep`.
2. Upload everything in this folder (`index.html`, `app.js`, `app.css`, `theme.js`, `parse.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `vendor/`, `tools/`, this README) to the repo root.
3. In the repo, open **Settings → Pages**. Under **Build and deployment**, set Source to **Deploy from a branch**, pick `main` and `/ (root)`, then click Save.
4. After a minute the app is live at `https://<your-username>.github.io/rowkeep/`.

Push a change to `main` and it goes live in a minute or two. The app always fetches its own files fresh when online, so the next time someone opens it they get the new version; offline it uses the last copy it saw. You no longer need to bump `VERSION` in `sw.js`.

## Install on a phone (send this to friends)

- **iPhone:** open the link in Safari, tap **Share → Add to Home Screen**, then open Rowkeep from the home screen.
- **Android:** open the link in Chrome, tap **⋮ → Add to Home screen** (or **Install app**).

Install it before you add any receipts. On iPhone, the home-screen app keeps its own storage, separate from Safari, so rows added in a Safari tab won't show up in the installed app.

## Using it

- **Scan:** take a photo or pick one from your library. Rowkeep reads the receipt on the phone and fills a new row, highlighting the fields it found in green. Check them and tap **Save**, or **Save + scan next** for a stack of receipts.
- **Row:** add a row by hand.
- **Copy:** copies the whole table, or only the rows you've ticked, as tab-separated text. It pastes straight into Excel, Google Sheets, Numbers or a notes app. Totals are copied as plain numbers so spreadsheets can add them up.
- **Tap a row** to edit or delete it.
- **⋯ menu:** rename the table; add, reorder or delete columns; choose what each column fills from a scan (merchant, date, total, subtotal, tax, tip, payment method); make more tables; back up and restore.
- **Export CSV** (⋯ → Export): saves the table, or only ticked rows, as a .csv file for Excel, Sheets or Numbers. On a phone it opens the share sheet so you can save to Files or send it on.
- **Light / dark mode** (⋯ → Appearance): Auto follows the phone, or force Light or Dark.

## Privacy

- Tables are saved in the browser's local storage on that device only. There's no account and no server.
- Receipt photos are read on the phone and thrown away when you close the row. They're never uploaded or saved.
- The app loads nothing from any other site. The text reader (Tesseract.js 5.1.1), its English language data and the font are served from this site, pinned and checked (see `vendor/README.md`). They download once, about 7 MB, on the first scan; later scans work offline.
- A Content-Security-Policy in `index.html` enforces this: the browser refuses any connection to another site, so even a bug or a bad library can't upload your tables.
- On Apple devices, Copy also reaches your other devices signed in to the same Apple Account (Universal Clipboard), and a web page can't stop that. The first copy says so; Export CSV goes only where you send it.
- Copy and CSV put a `'` in front of any cell that starts with `=`, `+`, `-` or `@`, so a spreadsheet can't run it as a formula.
- Restoring a backup rebuilds it into the app's own format and drops anything else in the file. Files over 10 MB are refused unread, and **Undo** (in the toast, or **⋯ → Undo last restore** for an hour) puts back the tables it replaced.
- Clearing Safari or Chrome data, or deleting the app, erases the tables. Use **⋯ → Export backup** now and then; the menu shows the date of the last one, and a banner asks for one after 30 days. A plain backup or CSV file is readable by anyone who gets it. **Export protected backup** encrypts it on the phone with a passphrase (AES-GCM-256, key from PBKDF2-SHA-256 with 600,000 iterations); restore asks for the passphrase, and without it nobody can open the file.
- On iPhone and iPad in Safari, a banner asks you to add Rowkeep to the Home Screen: Safari erases a site's storage after 7 days of use without a visit, and Home Screen apps are exempt.
- The pinned files are checked on the phone too: the service worker hashes each one before caching it and refuses a mismatch, and the text reader's script carries an integrity hash. All three checks read `pins.js`.
- The page hides itself inside another site's frame, and blurs the tables when the app goes to the background so the app switcher's picture doesn't show them (best effort: the phone may take the picture first).
- **Host it on its own domain.** Every Pages site under `<your-username>.github.io` shares one browser origin, so any other page you publish there can read Rowkeep's storage. Give Rowkeep a custom domain or a GitHub account with no other Pages sites.

Before pushing, run `node tools/check-local.mjs` and `node --test tools/test.mjs`. The first fails if a file points at another site, the security policy is loosened, a pinned file has changed or one of the guards above is unhooked; the second proves the service worker refuses a changed file and that the first check fails when it should.

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout and the security policy |
| `app.js` | The app: tables, scanning, copy, settings, backup |
| `app.css` | Styles |
| `theme.js` | Picks light or dark before the page draws |
| `parse.js` | Pulls merchant, date, subtotal, tax, tip, total and payment method out of the scanned text |
| `sw.js` | Service worker that lets the app open offline and caches the text reader after checking it |
| `pins.js` | SHA-256 of each pinned file, read by the service worker, the app and the check |
| `backup-crypto.js` | Encrypts and opens protected backups with Web Crypto |
| `vendor/` | Pinned copies of the text reader, its language data and the font |
| `tools/check-local.mjs` | Checks that nothing in the app reaches another site |
| `tools/test.mjs` | Tests for the integrity check and for check-local itself |
| `manifest.webmanifest` | App name, colors and icons for installing |
| `icons/` | Home-screen and browser icons |
