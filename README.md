# Rowkeep

Scan receipts into tables you can paste anywhere. It's a web app you install to your home screen, and everything stays on your phone.

## Put it online (GitHub Pages, free)

1. Create a new public repo on GitHub, for example `rowkeep`.
2. Upload everything in this folder (`index.html`, `parse.js`, `sw.js`, `manifest.webmanifest`, `icons/`, this README) to the repo root.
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
- Receipt photos are read on the phone and thrown away. They're never uploaded or saved.
- The text reader (Tesseract.js) and its English language data download once from the jsDelivr CDN, then are cached on the phone. The first scan needs internet; later scans work offline.
- Clearing Safari or Chrome data, or deleting the app, erases the tables. Use **⋯ → Export backup** now and then.

## Files

| File | What it does |
|---|---|
| `index.html` | The whole app: layout, tables, scanning, copy, settings |
| `parse.js` | Pulls merchant, date, subtotal, tax, tip, total and payment method out of the scanned text |
| `sw.js` | Service worker that lets the app open offline and caches the text reader |
| `manifest.webmanifest` | App name, colors and icons for installing |
| `icons/` | Home-screen and browser icons |
