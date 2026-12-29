#!/usr/bin/env node
/* Angel Collection — deploy-time product sync (item 21)
 *
 * The Google Sheet is the SINGLE SOURCE OF TRUTH for products.
 * The owner page writes to the Sheet — never to products.json.
 * This script fetches the live Sheet "Products" tab and regenerates
 * products.json from it, so the repo fallback can never go stale:
 * if the Sheet feed is unreachable when a customer opens the shop,
 * the shop falls back to this file and must show the owner's latest
 * products, not an old list.
 *
 * RUN BEFORE EVERY PUSH:
 *   node sync-products.js
 * (also run it any time the Sheet changes outside the shop.)
 *
 * RULES:
 * - Never edit products.json by hand. Edit the Sheet, then run this.
 * - If the Sheet cannot be reached, this script exits non-zero and
 *   writes NOTHING — push a stale fallback and say so instead.
 * - The "settings" block in products.json is preserved as-is; only
 *   the "products" array is regenerated from the Sheet.
 * - No prices, sizes, photos or text are invented here: every field
 *   comes straight from the Sheet row (empty = null / omitted).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SHEET_ID = '1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY';
const OUT_PATH = path.join(__dirname, 'products.json');
const GVIZ_URL =
  'https://docs.google.com/spreadsheets/d/' + SHEET_ID +
  '/gviz/tq?tqx=out:json&sheet=Products&headers=1';

function parseGviz(text) {
  const m = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\)/);
  if (!m) throw new Error('gviz response did not parse');
  return JSON.parse(m[1]);
}

/* Same normalisation as the shop's parseSheetProducts(): sizes are
   STRINGS (numbers stay "44", letters are uppercased: "s" -> "S"). */
function normSizes(raw) {
  return String(raw || '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => (/^[a-zA-Z]+$/.test(x) ? x.toUpperCase() : x));
}
function normNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}
function truthy(v) {
  if (v === true) return true;
  const s = String(v || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1';
}

function rowToProduct(r) {
  const p = {};
  p.category = String(r['category'] || 'Women').trim().toLowerCase();
  p.desc = String(r['description'] || '').trim();
  p.descEn = String(r['description (EN)'] || '').trim();
  p.id = String(r['id'] || '').trim();
  const photo = String(r['photo'] || '').trim();
  if (/^https?:\/\//i.test(photo)) p.photoUrl = photo;
  else if (photo) p.image = photo;
  /* All photos, cover first: the "photo" column is the cover, the
     "extra photo URLs" column holds the extra angles. A product with
     one photo just has the cover. */
  const extras = String(r['extra photo URLs'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const photos = [];
  if (photo) photos.push(photo);
  extras.forEach(u => { if (!photos.includes(u)) photos.push(u); });
  if (photos.length) p.photos = photos;
  p.isNew = truthy(r['Mpya']);
  p.name = String(r['name'] || '').trim();
  p.price = normNum(r['price (TZS)']);
  p.sizes = normSizes(r['sizes']);
  p.salePrice = normNum(r['sale price']);
  p.discountPct = normNum(r['discount %']);
  const stock = normNum(r['stock']);
  if (stock != null) p.stock = stock;
  const videoUrl = String(r['video URL'] || '').trim();
  if (videoUrl) p.videoUrl = videoUrl;
  const sizeNote = String(r['size note'] || '').trim();
  if (sizeNote) p.sizeNote = sizeNote;
  if (truthy(r['one size'])) p.oneSize = true;
  return p;
}

function summary(oldList, newList) {
  const oldById = new Map(oldList.map(p => [p.id, p]));
  const newById = new Map(newList.map(p => [p.id, p]));
  const added = [], removed = [], changed = [];
  for (const p of newList) {
    if (!oldById.has(p.id)) added.push(p.id);
    else if (JSON.stringify(oldById.get(p.id)) !== JSON.stringify(p)) changed.push(p.id);
  }
  for (const p of oldList) if (!newById.has(p.id)) removed.push(p.id);
  return { added, removed, changed };
}

async function main() {
  let res;
  try {
    res = await fetch(GVIZ_URL, { headers: { 'User-Agent': 'angel-collection-sync/1.0' } });
  } catch (err) {
    console.error('SYNC FAILED: could not reach the Sheet:', String(err && err.message || err));
    console.error('products.json was NOT touched. Do not push a stale fallback.');
    process.exit(1);
  }
  if (!res.ok) {
    console.error('SYNC FAILED: Sheet returned HTTP', res.status);
    console.error('products.json was NOT touched. Do not push a stale fallback.');
    process.exit(1);
  }
  const data = parseGviz(await res.text());
  if (!data.table || !data.table.rows) throw new Error('no table in gviz response');
  const labels = (data.table.cols || []).map(c => (c.label || '').trim());
  const rows = data.table.rows
    .map(row => {
      const r = {};
      labels.forEach((lab, i) => {
        if (!lab) return;
        const cell = row.c ? row.c[i] : null;
        r[lab] = cell ? cell.v : null;
      });
      return r;
    })
    .filter(r => String(r['id'] || '').trim() !== '');
  const products = rows.map(rowToProduct);

  let existing = { products: [], settings: {} };
  try { existing = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')); }
  catch (e) { console.error('Note: no existing products.json — creating fresh.'); }

  const diff = summary(existing.products || [], products);
  const out = { products, settings: existing.settings || {} };
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + '\n', 'utf8');

  console.log('SYNC OK: ' + products.length + ' products from the live Sheet.');
  console.log('  added:   ' + (diff.added.join(', ') || '(none)'));
  console.log('  removed: ' + (diff.removed.join(', ') || '(none)'));
  console.log('  changed: ' + (diff.changed.join(', ') || '(none)'));
  console.log('  products.json regenerated (settings block preserved).');
}
main().catch(err => {
  console.error('SYNC FAILED:', String(err && err.message || err));
  console.error('products.json was NOT touched. Do not push a stale fallback.');
  process.exit(1);
});
