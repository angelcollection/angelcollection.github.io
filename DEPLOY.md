# Angel Collection — photo upload backend: deploy steps

The shop's photo upload needs ONE setup, done once in a browser signed in
as collinslinus16@gmail.com. It takes about 10 minutes. Until it is done,
the owner page shows "upakiaji wa picha unaandaliwa" and adding/editing
products stays switched off — nothing else is affected.

## What it is

A tiny Google Apps Script web app (file `Code.gs` in this project). It runs
as Collin, so it can save mum's photos to his Google Drive and write the
product rows to the "Angel Collection Products" Sheet. The shop only ever
talks to this script — mum never opens Drive or the Sheet.

## Steps (browser, signed in as collinslinus16@gmail.com)

1. Open https://script.google.com/home/projects/create
   (or script.google.com → "New project").
2. Click the project name (top left, "Untitled project") and rename it to
   `Angel Collection Upload`.
3. In the editor, select all of the default `Code.gs` text and delete it.
4. Paste the entire contents of `Code.gs` from this project. Press Ctrl+S
   (or Cmd+S) to save.
5. Click **Deploy** (top right) → **New deployment**.
6. Click the gear icon next to "Select type" → choose **Web app**.
7. Set:
   - Description: `Angel Collection upload`
   - **Execute as: Me** (collinslinus16@gmail.com)
   - **Who has access: Anyone**
8. Click **Deploy**.
9. Google asks for permission:
   - Click **Review permissions** → choose **collinslinus16@gmail.com**.
   - Google warns the app isn't verified: click **Advanced** → **Go to
     "Angel Collection Upload" (unsafe)** → **Allow**.
   - This only gives the script access to Collin's own Drive + Sheets.
10. Copy the **Web app URL** — it looks like
    `https://script.google.com/macros/s/AKfyc.../exec`.
11. Put the URL in the Sheet so the shop finds it — Settings tab, row
    `uploadUrl`, value = the copied URL. (Or hand the URL to Muse, which
    writes it there with the Sheets connector.)
12. Wait 2–3 minutes, then test in the shop: footer angel → PIN → owner
    page → add a test product with a photo from the phone → it appears in
    the shop. Delete the test product after.

## If something goes wrong

- "Authorization required" on deploy: repeat step 9 and make sure the
  account chosen is collinslinus16@gmail.com, not another account.
- "Who has access" must be **Anyone**, not "Anyone with Google account" —
  otherwise the shop's upload is blocked for mum.
- The script only writes to the "Angel Collection Products" spreadsheet
  and the "Angel Collection Photos" Drive folder. It never touches email,
  contacts or anything else.

## After deployment

Nothing else to change in the shop — the shop reads `uploadUrl` from the
Settings tab live. If the script is ever redeployed, paste the NEW URL
into the same Settings row (a new deployment keeps the same URL unless
you create a brand-new deployment; "Manage deployments" shows it).

Before pushing a shop change, run `node sync-products.js` in the
project dir so `products.json` (the fallback) matches the live Sheet —
see "Products: the Sheet is the single source of truth" in README.md.
Never edit `products.json` by hand.
