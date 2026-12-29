# Angel Collection — standalone shop (GitHub Pages)

A free static website for the Angel Collection boutique in Mikocheni,
Dar es Salaam. No Muse bar, no sign-in, no install needed to shop.
Live: https://angelcollection.github.io

## Files
- `index.html` — the shop page (Swahili first, English toggle)
- `app.js` — shop, cart, checkout, owner area, PWA install
- `images.js` — the real product photos + M-Pesa QR, embedded (self-contained)
- `mpesa-qr.jpg` — the M-Pesa TIPS QR code (also embedded in images.js)
- `products.json` — fallback product list + shop settings (only used if the
  Google Sheet cannot be read)
- `manifest.json`, `sw.js`, `icon.svg` — "Weka app" (Add to Home Screen)

## How customers buy
Browse → add to cart → checkout (name, phone, town/city, full address).
The M-Pesa payment box is shown right there in the cart, BEFORE the
WhatsApp order button: QR code, number 50612917, ANGEL COLLECTION
MIKOCHENI, works from all networks and banks (TIPS). The customer sends
the order on WhatsApp → Angel Collection replies with the TOTAL
(dress + delivery; delivery is NOT free) → customer pays that total
with M-Pesa → customer confirms payment on WhatsApp → Angel Collection
sends the dress. The customer never pays before the total is confirmed.

## How the shop is managed — Google Sheet (live)
Product list: "Angel Collection Products" Google Sheet, owned by Collin's
Google account, shared with Mama as editor:
https://docs.google.com/spreadsheets/d/1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY/edit
- Tab "Products": photo URL, name, category (Women/Men/Children/Shoes),
  price in TZS (blank = "Bei: uliza WhatsApp"), sizes, stock, video URL,
  sale price, discount %, Mpya (new) flag, descriptions, size note,
  "one size" flag, and "extra photo URLs" (comma-separated) for the
  extra angles of a product — the first photo is the cover.
- Tab "Settings": key/value rows (tiktokUrl for the TikTok LIVE button).
- The site reads the Sheet LIVE (gviz). When Mama edits a row in the
  Google Sheets app on her phone, the shop updates by itself in a few
  minutes. If the Sheet cannot be read, the shop falls back to
  `products.json`. Nobody needs to send changes to Collin any more.

## Owner area (one link only — the same link customers use)
- Main door: tap the little gold angel wing in the footer (one tap) →
  lock screen. It looks like a decoration — no text, no label, nothing
  that says what it is. Backup door: tap the "Angel Collection" name at
  the top 5 times (30-second window, any human speed, even slow presses).
- First time: she types the start code (given to her once, privately —
  only its SHA-256 hash is in `app.js`), then sets her own 6-digit PIN.
  After that: fingerprint/face (where the phone supports it) or the PIN.
  5 wrong tries = 15-minute lockout.
- If she forgets her PIN: type the secret word in the plain box under the
  numbers (no label on purpose) and set a new PIN. Only the word's SHA-256
  hash is stored in `app.js` — the word itself is never in this repo.
  Collin also has a reset code that works the same way (hash only).
- The owner area is a full page of its own: shop name + photo at the top,
  her products in a clean list with Edit on each, a big "Ongeza bidhaa"
  button, and Settings (TikTok link, PIN, secret word, fingerprint).
- Adding / editing a product: pick up to 5 photos from her phone (the
  first is the cover in the shop grid; the others are extra angles the
  customer swipes through in the product view), name, price
  (optional — empty means "uliza WhatsApp"), the rest optional. Saving
  posts to the upload backend (see below) — no Drive link, no Sheet
  paste. Deleting asks first. Mum never opens the Sheet or Drive.

## Upload backend (Apps Script — `Code.gs`)
The shop is static, so product writes go through a small Google Apps
Script web app (`Code.gs` in this project) that runs as Collin: it
receives the photos (up to 5, compressed in the browser first) + product details,
saves the photos to his Drive folder "Angel Collection Photos" (public
links), and appends/updates the Sheet row by id — first photo in the
"photo URL" column, the rest in "extra photo URLs". The shop shows the
change within minutes. Deploy steps: `DEPLOY.md`. The shop reads the
script's URL from the Sheet's Settings tab, key `uploadUrl` — until it
is set, the owner page shows a "being set up" note and saving stays off.

## Discounts (Punguzo)
The owner can set a sale price or a discount % on any product in the Sheet
("sale price" or "discount %" columns). The shop then shows the old price
struck through, the sale price, a "-20%" badge, and a "Punguzo" filter
appears. No discounts are applied to start with — only the black ruffle
gown has a real price (TZS 525,000); everything else is
"Bei: uliza WhatsApp". Never invent sale prices.

## Branding
The shop uses only the business name "Angel Collection" everywhere —
customer-facing text and owner-area labels. No family nicknames, no
personal names as the business name. The address is
https://angelcollection.github.io — the business name only, no personal
name anywhere in it. (A custom domain like angelcollection.tz is still
possible later; no domain has been bought.)

## Updating the site (for Collin / Muse)
Edit the files here and push to `angelcollection/angelcollection.github.io`,
repo root, branch `main`. GitHub Pages rebuilds in a minute or two. Prices: only the black ruffle gown has a stated price
(TZS 525,000); the rest show "Bei: uliza WhatsApp" — never invent
prices. No fake reviews, no opening hours.

## Products: the Sheet is the single source of truth
The shop reads its product list live from the Google Sheet ("Angel
Collection Products"). `products.json` in this repo is only the
fallback for when the Sheet feed is unreachable — and it must never go
stale, or the shop would show an old list without the owner's new
products exactly when the Sheet is down.

- **Never edit `products.json` by hand.** Change the Sheet, then run:
  `node sync-products.js`
  It fetches the live Sheet Products tab and regenerates
  `products.json` from it (settings block preserved). Run it before
  EVERY push. If it cannot reach the Sheet it exits non-zero and
  writes nothing — say so instead of pushing a stale fallback.
- The owner page writes to the Sheet only (via the Apps Script backend
  in `Code.gs`) — never to `products.json`.
- The Products tab has a `one size` column (TRUE/FALSE): a product with
  no sizes and one-size on (belts, socks) is orderable with no size
  choice; a product with no sizes and one-size off (a dress missing its
  sizes) is not orderable. `Code.gs` writes this column too.
- The Products tab also has an `extra photo URLs` column: the extra
  angles of a product, comma-separated Drive thumbnail URLs (the cover
  stays in the `photo` column). `products.json` carries the same photos
  as a `photos` array, cover first — a product with one photo has just
  the cover and shows no gallery controls.
