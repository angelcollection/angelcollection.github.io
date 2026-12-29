/* Angel Collection — standalone shop (GitHub Pages, no server).
   Swahili first, English toggle. Orders go to WhatsApp; payment is M-Pesa
   AFTER Angel Collection replies with the total (dress + delivery).
   Delivery is not free. Products are read LIVE from the Google Sheet
   (gviz); products.json is only the fallback if the Sheet cannot be read.
   DELIVERY (live, never guessed): the customer types an address (or uses
   GPS); the shop geocodes it live with Nominatim, then measures the real
   driving route from the shop (Rose Garden Road, Mikocheni) with OSRM.
   Price = base fare + real km x per-km rate, minimum — rates live in the
   Sheet's Delivery tab (Collin's; the owner area never shows them). If the
   live lookup fails, delivery is "ask on WhatsApp" — never invented.
   No ride-hailing brand is named anywhere in the shop.
   CUSTOMER ACCOUNTS are device-local (no server): an account, its cart and
   its orders live on that phone only, keyed by phone number, so one
   customer never sees another's cart or orders.
   OWNER AREA: tap the shop name 5x (any human speed, within 8 seconds) ->
   6-digit PIN (hashed, device-local), fingerprint via WebAuthn where
   supported, 5 wrong tries = 15-min lockout. The secret-word reset box is
   unlabeled on purpose; only its SHA-256 hash is stored here — the word
   itself is never written in this file.
   ADD PRODUCT wizard: photo + name + price only (rest optional, with
   defaults). The shop cannot write to the Sheet itself, so the wizard
   builds the exact Sheet row and copies it — mum pastes it into the next
   empty row of the Products tab. */
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const WA_SHOP = '255713626943';
const SHEET_ID = '1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY';
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit';
const GVIZ_PRODUCTS = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Products';
const GVIZ_SETTINGS = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Settings';
const GVIZ_DELIVERY = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Delivery';
const SECRET_WORD_HASH = '5c3a0e12da8dc9c702f30cf24c20165512a4c1851081e0d814535a31e1c9a8e6';
const LS = { lang: 'ac_lang', cart: 'ac_cart_', account: 'ac_account', pin: 'ac_owner_pin', cred: 'ac_owner_cred', lock: 'ac_owner_lock', accts: 'ac_accounts', session: 'ac_session' };
/* Shop point: Rose Garden Road, Mikocheni — the road's mapped point in
   Mikocheni (OpenStreetMap/Nominatim, Dec 2026). The business centre
   itself is not mapped by name, so the road point is the start of every
   delivery route. */
const SHOP_LAT = -6.7679642, SHOP_LON = 39.2475089;
const NOMINATIM = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tz&q=';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
/* Delivery rates: researched ride-hailing fares, Dar es Salaam, 2026 —
   base fare + per-km, minimum (calculator.co.tz fare calculator,
   calibrated to published route estimates 27 Oct 2026; minimum from the
   LATRA 2026 fare band).
   These are only the fallback: the Sheet's Delivery tab wins, and Collin
   edits it there when fares change. */
const DEFAULT_DELIVERY = { baseFare: 505, perKm: 808, minimum: 4000,
  suggestions: ['Mikocheni', 'Mwenge', 'Sinza', 'Kijitonyama', 'Mwananyamala', 'Masaki', 'Ubungo', 'Oysterbay', 'Kawe', 'Upanga', 'Ilala', 'Kariakoo', 'Kimara', 'Tegeta', 'Temeke', 'Mbezi', 'Goba', 'Kigamboni', 'Mbagala', 'Bunju'] };
let DELIVERY = JSON.parse(JSON.stringify(DEFAULT_DELIVERY));

const STRINGS = {
sw: { install: 'Weka app', cart: 'Kikapu', heroTitle: 'Vaa kama malkia', heroSub: 'Nguo za kike, kiume na watoto — na viatu. Kutoka Uturuki, Dar es Salaam. Nunua mtandaoni, lipa kwa M-Pesa.', shopNow: 'Anza kununua ↓', tiktokLive: 'Tazama LIVE TikTok', searchPh: 'Tafuta gauni, nguo au viatu…', emptyTitle: 'Bado hakuna bidhaa hapa', emptySub: 'Bidhaa mpya zinakuja — rudi tena hivi karibuni.', aboutTitle: 'Kuhusu duka', aboutText: 'Angel Collection ni duka la nguo za kike, kiume na watoto, na viatu — kutoka Uturuki. Tunapatikana Mikocheni kwa Nyerere na Mwenge TRA, Dar es Salaam. Tunatuma delivery Tanzania nzima na nchi jirani.', callUs: 'Tupigie:', footerNote: 'Nunua mtandaoni • Lipa kwa M-Pesa • Delivery Tanzania nzima', shop: '🛍️ Duka', myCart: 'Kikapu changu', cartSub: 'Bidhaa zako zimehifadhiwa hapa. Andika eneo lako — delivery inaonekana hapa yenyewe. Oda inatumwa kwa WhatsApp, halafu unalipa kwa M-Pesa.', cartEmptyTitle: 'Kikapu chako kiko wazi', cartEmptySub: 'Chagua gauni unalopenda na uweke kikapuni.', total: 'Jumla', yourDetails: 'Taarifa zako', fName: 'Jina lako', fPhone: 'Namba ya simu (WhatsApp)', fTown: 'Mji / eneo lako', fTownPh: 'Mf. Dar es Salaam, Arusha, Mwanza…', fArea: 'Anwani kamili ya delivery', fAreaPh: 'Mf. Mikocheni, Rose Garden Road — namba ya nyumba, mlango wa…', sendWa: 'Tuma oda kwa WhatsApp', payMpesa: 'Lipa kwa M-Pesa', mpesaScan: 'Scan QR hii au andika namba — inafanya kazi kutoka mitandao yote na benki.', mpesaNote: 'Lipa kutoka mitandao yote na benki — si Vodacom tu.', iPaid: 'Nimelipa — Thibitisha WhatsApp', backShop: 'Rudi dukani', addCart: 'Weka kikapuni', ownerTitle: 'Eneo la mwenye duka', ownerSub: 'Hapa unaona bidhaa zote. Kuongeza bidhaa mpya: bonyeza "Ongeza bidhaa" — picha, jina na bei tu.', tabProducts: 'Bidhaa', tabSettings: 'Mipangilio',  openSheet: 'Fungua Google Sheet', sheetNote: 'Badilisha bidhaa kwenye Google Sheet — ongeza, futa au badilisha bei, size na stock. Ukimaliza, duka linajisasisha lenyewe baada ya dakika chache.', tiktokNote: 'Link ya TikTok LIVE inawekwa kwenye Google Sheet — kwenye tab ya "Settings", andika link kwenye mstari wa tiktokUrl.', watchVideo: 'Tazama video', save: 'Hifadhi', securityTitle: 'Usalama', changePin: 'Badilisha PIN', regFinger: 'Washa alama ya kidole / uso', changeWord: 'Badilisha neno la siri',  accountTitle: 'Akaunti yangu', accountSub: 'Weka akaunti ili kikapu chako kihifadhiwe — au endelea kama mgeni.', saveAccount: 'Hifadhi akaunti', logout: 'Toka kwenye akaunti', installTitle: 'Weka app kwenye simu yako', useFinger: 'Tumia alama ya kidole / uso',
  all: 'Vyote', women: 'Wanawake', men: 'Wanaume', children: 'Watoto', shoes: 'Viatu', allSizes: 'Size zote', askWa: 'Bei: uliza WhatsApp', askShop: 'Size: uliza dukani', sizesLabel: 'Size', added: 'Imewekwa kikapuni ✓', chooseSize: 'Chagua size kwanza', needName: 'Andika jina lako', needPhone: 'Andika namba ya simu', needTown: 'Andika mji / eneo lako', needAddress: 'Andika anwani kamili ya delivery', needSize: 'Chagua size ya bidhaa', orderSent: 'Oda imetumwa WhatsApp ✓ — sasa subiri jumla kutoka Angel Collection.', paidOk: 'Asante! Angel Collection itathibitisha malipo yako WhatsApp.', copied: 'Imenakiliwa ✓',  pinSet: 'PIN yako imewekwa ✓', pinWrong: 'PIN si sahihi — jaribu tena', locked: 'Imefungwa kwa dakika ', pinChanged: 'PIN imebadilishwa ✓', wordChanged: 'Neno la siri limebadilishwa ✓', fingerOk: 'Alama ya kidole imewashwa ✓', fingerFail: 'Alama ya kidole haikufanya kazi — tumia PIN', enterPin: 'Weka PIN yako ya tarakimu 6', setPin: 'Weka PIN yako mpya (tarakimu 6)', confirmPin: 'Rudia PIN yako mpya', pinMismatch: 'PIN hazilingani — anza tena', enterCurrentPin: 'Weka PIN yako ya sasa', enterOldWord: 'Andika neno la siri la zamani', enterNewWord: 'Andika neno jipya la siri', confirmNewWord: 'Rudia neno jipya la siri', wordMismatch: 'Maneno hayalingani — anza tena', noStock: 'Hakuna stock', priceNoteAsk: 'Baadhi ya bidhaa bei yake utauliza WhatsApp — Angel Collection itajibu na jumla ya mwisho (gauni + delivery).', accountSaved: 'Akaunti imehifadhiwa ✓', loggedOut: 'Umetoka kwenye akaunti', productSaved: 'Bidhaa imehifadhiwa ✓', productDeleted: 'Bidhaa imefutwa',  ourProducts: 'Bidhaa zetu', trust1: '✓ Malipo ya M-Pesa', trust2: '✓ Delivery Tanzania nzima', trust3: '✓ Nguo kutoka Uturuki', saleFilter: '🔖 Punguzo',
  accountNav: 'Ingia', loginSignup: 'Ingia / Jiandikishe', acctNote: 'Akaunti inakaa kwenye simu yako — ni yako tu. Ukibadilisha simu, jiandikishe tena.', myOrders: 'Oda zangu', noOrders: 'Hakuna oda bado.', hello: 'Karibu, ', needAcct: 'Jaza jina, simu na PIN ya tarakimu 4', payIntro: 'Malipo ni rahisi — hatua 4 tu, na unalipa baada ya kupata jumla.', payStep1t: 'Tuma oda kwa WhatsApp', payStep1s: 'Bonyeza kitufe cha kijani chini.', payStep2t: 'Tunajibu na jumla', payStep2s: 'Bei ya gauni + delivery. Delivery inategemea mahali ulipo.', payStep3t: 'Lipa kwa M-Pesa', payStep3s: 'Lipa jumla hiyo kwa namba au QR hapa chini.', payStep4t: 'Tuma uthibitisho WhatsApp', payStep4s: 'Tuma screenshot ya malipo — tunathibitisha na kutuma gauni lako.', tDress: 'Bidhaa', tDelivery: 'Delivery', tGrand: 'Jumla ya kulipa', delAsk: 'Uliza WhatsApp', delFinding: 'Inatafuta umbali wa delivery…', delUnknown: 'Hatukupata eneo hilo — delivery itajulikana WhatsApp.', delGpsFail: 'Hatukupata eneo lako — andika eneo kwa mkono.', useLocation: 'Tumia eneo langu', totalNoteAsk: 'Jumla ya mwisho itathibitishwa WhatsApp.', addProduct: 'Ongeza bidhaa', addProductNote: 'Kuongeza bidhaa ni rahisi: picha, jina na bei tu — mengine ni hiari.', wizTitle: 'Ongeza bidhaa', wizSub: 'Picha, jina na bei tu — mengine ni hiari.', wizPick: 'Chagua picha ya bidhaa', wizDriveHelp: 'Ili picha ionekane dukani: 1. Fungua Google Drive, pakia picha hii. 2. Bonyeza ⋮ kwenye picha → Share → Copy link. 3. Bandika link hapa chini. (Picha hapo juu ni kwa kuangalia tu — link ndiyo inayotumika dukani.)', wizLink: 'Link ya picha (kutoka Google Drive)', wizName: 'Jina la bidhaa *', wizPrice: 'Bei (TZS) *', wizOptional: 'Hizi hapa chini ni hiari — ukiziacha tupu, duka linatumia chaguo za kawaida.', wizCat: 'Aina', wizSizes: 'Size (mf. 44,46,48)', wizSale: 'Bei ya punguzo (TZS) — hiari', wizDesc: 'Maelezo mafupi — hiari', wizVideo: 'Link ya video — hiari', wizPasteHelp: '1. Bonyeza "Nakili mstari". 2. Fungua Google Sheet. 3. Gusa seli ya kwanza kwenye mstari ulio wazi, bandika. 4. Subiri dakika chache — bidhaa inaonekana dukani.', wizCopy: 'Nakili mstari', next: 'Endelea →', wizBadLink: 'Link hii si ya picha — tumia link kutoka Google Drive', wizNeedPhoto: 'Weka link ya picha kwanza', wizNeedNamePrice: 'Andika jina la bidhaa na bei', wizCopied: 'Imenakiliwa ✓ — sasa bandika kwenye Sheet', orderStatusSent: 'Imetumwa WhatsApp ✓',  },
en: { install: 'Get app', cart: 'Cart', heroTitle: 'Dress like a queen', heroSub: "Women's, men's and children's clothes — and shoes. From Turkey, Dar es Salaam. Shop online, pay with M-Pesa.", shopNow: 'Start shopping ↓', tiktokLive: 'Watch LIVE on TikTok', searchPh: 'Search dresses, clothes or shoes…', emptyTitle: 'Nothing here yet', emptySub: 'New items are coming — check back soon.', aboutTitle: 'About the shop', aboutText: 'Angel Collection is a shop for women\'s, men\'s and children\'s clothes, and shoes — from Turkey. Find us in Mikocheni kwa Nyerere and Mwenge TRA, Dar es Salaam. We deliver across Tanzania and neighbouring countries.', callUs: 'Call us:', footerNote: 'Shop online • Pay with M-Pesa • Delivery across Tanzania', shop: '🛍️ Shop', myCart: 'My cart', cartSub: 'Your items are saved here. Type your area — the delivery price appears by itself. The order goes to WhatsApp, then you pay with M-Pesa.', cartEmptyTitle: 'Your cart is empty', cartEmptySub: 'Choose a dress you love and add it to the cart.', total: 'Total', yourDetails: 'Your details', fName: 'Your name', fPhone: 'Phone number (WhatsApp)', fTown: 'Your town / area', fTownPh: 'E.g. Dar es Salaam, Arusha, Mwanza…', fArea: 'Full delivery address', fAreaPh: 'E.g. Mikocheni, Rose Garden Road — house number, gate…', sendWa: 'Send order on WhatsApp', payMpesa: 'Pay with M-Pesa', mpesaScan: 'Scan this QR or type the number — it works from all networks and banks.', mpesaNote: 'Pay from all networks and banks — not Vodacom only.', iPaid: 'I have paid — Confirm on WhatsApp', backShop: 'Back to shop', addCart: 'Add to cart', ownerTitle: 'Owner area', ownerSub: 'See all products here. To add a new product, tap "Add product" — photo, name and price only.', tabProducts: 'Products', tabSettings: 'Settings',  openSheet: 'Open Google Sheet', sheetNote: 'Change products in the Google Sheet — add, delete or change prices, sizes and stock. When you finish, the shop updates itself after a few minutes.', tiktokNote: 'The TikTok LIVE link is set in the Google Sheet — on the "Settings" tab, write the link on the tiktokUrl row.', watchVideo: 'Watch video', save: 'Save', securityTitle: 'Security', changePin: 'Change PIN', regFinger: 'Turn on fingerprint / face', changeWord: 'Change secret word',  accountTitle: 'My account', accountSub: 'Make an account so your cart is saved — or keep shopping as a guest.', saveAccount: 'Save account', logout: 'Log out', installTitle: 'Put the app on your phone', useFinger: 'Use fingerprint / face',
  all: 'All', women: 'Women', men: 'Men', children: 'Children', shoes: 'Shoes', allSizes: 'All sizes', askWa: 'Price: ask on WhatsApp', askShop: 'Size: ask in the shop', sizesLabel: 'Sizes', added: 'Added to cart ✓', chooseSize: 'Choose a size first', needName: 'Write your name', needPhone: 'Write your phone number', needTown: 'Write your town / area', needAddress: 'Write the full delivery address', needSize: 'Choose the product size', orderSent: 'Order sent on WhatsApp ✓ — now wait for the total from Angel Collection.', paidOk: 'Thank you! Angel Collection will confirm your payment on WhatsApp.', copied: 'Copied ✓',  pinSet: 'Your PIN is set ✓', pinWrong: 'Wrong PIN — try again', locked: 'Locked for ', pinChanged: 'PIN changed ✓', wordChanged: 'Secret word changed ✓', fingerOk: 'Fingerprint turned on ✓', fingerFail: 'Fingerprint did not work — use your PIN', enterPin: 'Enter your 6-digit PIN', setPin: 'Set your new PIN (6 digits)', confirmPin: 'Repeat your new PIN', pinMismatch: 'PINs do not match — start again', enterCurrentPin: 'Enter your current PIN', enterOldWord: 'Type the old secret word', enterNewWord: 'Type the new secret word', confirmNewWord: 'Repeat the new secret word', wordMismatch: 'Words do not match — start again', noStock: 'Out of stock', priceNoteAsk: 'Some items have no price here — ask on WhatsApp. Angel Collection will reply with the final total (dress + delivery).', accountSaved: 'Account saved ✓', loggedOut: 'Logged out', productSaved: 'Product saved ✓', productDeleted: 'Product deleted',  ourProducts: 'Our products', trust1: '✓ M-Pesa payment', trust2: '✓ Delivery across Tanzania', trust3: '✓ Clothes from Turkey', saleFilter: '🔖 Sale',
  accountNav: 'Log in', loginSignup: 'Log in / Sign up', acctNote: 'Your account lives on your phone — only yours. If you change phones, sign up again.', myOrders: 'My orders', noOrders: 'No orders yet.', hello: 'Welcome, ', needAcct: 'Fill name, phone and a 4-digit PIN', payIntro: 'Paying is simple — just 4 steps, and you pay after you get the total.', payStep1t: 'Send your order on WhatsApp', payStep1s: 'Tap the green button below.', payStep2t: 'We reply with the total', payStep2s: 'Dress + delivery. Delivery depends on where you live.', payStep3t: 'Pay with M-Pesa', payStep3s: 'Pay that total with the number or QR below.', payStep4t: 'Send the confirmation on WhatsApp', payStep4s: 'Send a screenshot of the payment — we confirm and send your dress.', tDress: 'Dresses', tDelivery: 'Delivery', tGrand: 'Total to pay', delAsk: 'Ask on WhatsApp', delFinding: 'Checking the delivery distance…', delUnknown: 'We could not find that place — delivery will be confirmed on WhatsApp.', delGpsFail: 'We could not get your location — please type your area.', useLocation: 'Use my location', totalNoteAsk: 'The final total will be confirmed on WhatsApp.', addProduct: 'Add product', addProductNote: 'Adding a product is simple: photo, name and price only — the rest is optional.', wizTitle: 'Add product', wizSub: 'Photo, name and price only — the rest is optional.', wizPick: 'Choose the product photo', wizDriveHelp: 'For the photo to show in the shop: 1. Open Google Drive, upload this photo. 2. Tap ⋮ on the photo → Share → Copy link. 3. Paste the link below. (The photo above is just a preview — the link is what the shop uses.)', wizLink: 'Photo link (from Google Drive)', wizName: 'Product name *', wizPrice: 'Price (TZS) *', wizOptional: 'These below are optional — leave them empty and the shop uses the usual defaults.', wizCat: 'Category', wizSizes: 'Sizes (e.g. 44,46,48)', wizSale: 'Sale price (TZS) — optional', wizDesc: 'Short description — optional', wizVideo: 'Video link — optional', wizPasteHelp: '1. Tap "Copy row". 2. Open the Google Sheet. 3. Tap the first cell of an empty row and paste. 4. Wait a few minutes — the product appears in the shop.', wizCopy: 'Copy row', next: 'Continue →', wizBadLink: 'That link is not a photo — use a link from Google Drive', wizNeedPhoto: 'Add the photo link first', wizNeedNamePrice: 'Write the product name and price', wizCopied: 'Copied ✓ — now paste it into the Sheet', orderStatusSent: 'Sent on WhatsApp ✓',  }
};

let lang = localStorage.getItem(LS.lang) || 'sw';
const t = k => (STRINGS[lang] && STRINGS[lang][k]) || STRINGS.sw[k] || k;
const fmtTZS = n => 'TZS ' + Number(n).toLocaleString('en-US');
async function sha256hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3200); }
function imgFor(p) {
  if (p.image && window.AC_IMAGES && window.AC_IMAGES[p.image]) return window.AC_IMAGES[p.image];
  if (p.photoUrl) return p.photoUrl;
  return '';
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- data ---------- */
let SETTINGS = { whatsapp: WA_SHOP, phones: ['0713 626 943', '0757 307 603'], instagram: '@angelcollection_tz', locations: ['Mikocheni kwa Nyerere', 'Mwenge TRA'], tiktokUrl: '', mpesa: { number: '50612917', name: 'ANGEL COLLECTION MIKOCHENI' } };
let PRODUCTS = [];
function effProducts() { return PRODUCTS; }
function effSettings() { return SETTINGS; }

function gvizRows(json) {
  const cols = (json.table.cols || []).map(c => (c.label || '').toLowerCase());
  return (json.table.rows || []).map(r => {
    const o = {};
    cols.forEach((label, i) => { const cell = r.c[i]; o[label] = cell ? cell.v : null; });
    return o;
  });
}
async function fetchGviz(url) {
  const res = await fetch(url, { cache: 'no-store' });
  const text = await res.text();
  const m = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\)/);
  if (!m) throw new Error('bad gviz response');
  return JSON.parse(m[1]);
}
function numOrNull(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return isNaN(n) ? null : n; }
function parseSheetProducts(rows) {
  return rows.filter(r => r['name']).map(r => {
    const photo = String(r['photo url'] || '').trim();
    const isKey = !!(photo && window.AC_IMAGES && window.AC_IMAGES[photo]);
    return {
      id: String(r['id'] || '').trim() || ('p' + Math.random().toString(36).slice(2)),
      image: isKey ? photo : undefined,
      photoUrl: (!isKey && /^https?:\/\//.test(photo)) ? photo : undefined,
      name: r['name'],
      category: String(r['category'] || 'women').toLowerCase(),
      price: numOrNull(r['price (tzs)']),
      sizes: String(r['sizes'] || '').split(',').map(x => parseInt(x.trim(), 10)).filter(n => !isNaN(n)),
      stock: numOrNull(r['stock']),
      videoUrl: String(r['video url'] || '').trim() || undefined,
      salePrice: numOrNull(r['sale price']),
      discountPct: numOrNull(r['discount %']),
      isNew: r['mpya'] === true || String(r['mpya']).toLowerCase() === 'true',
      desc: r['description'] || '',
      descEn: r['description (en)'] || '',
      sizeNote: r['size note'] || ''
    };
  });
}
async function loadProducts() {
  let fromSheet = false;
  try {
    const list = parseSheetProducts(gvizRows(await fetchGviz(GVIZ_PRODUCTS)));
    if (list.length) { PRODUCTS = list; fromSheet = true; }
    try {
      const srows = gvizRows(await fetchGviz(GVIZ_SETTINGS));
      srows.forEach(r => { if (String(r['key'] || '').trim() === 'tiktokUrl' && r['value']) SETTINGS.tiktokUrl = String(r['value']).trim(); });
    } catch (e) { /* settings tab optional */ }
  } catch (e) { /* Sheet unreadable: fall back to products.json */ }
  if (!fromSheet) {
    try {
      const res = await fetch('products.json', { cache: 'no-store' });
      const data = await res.json();
      if (data.settings) SETTINGS = Object.assign(SETTINGS, data.settings);
      if (Array.isArray(data.products)) PRODUCTS = data.products;
    } catch (e) { /* offline / file open: grid stays empty */ }
  }
  applyTikTok();
  renderChips();
  renderProducts();
  renderOwnerList();
  loadDeliverySettings();
}
function applyTikTok() {
  const s = effSettings();
  const btn = $('#tiktokBtn');
  if (s.tiktokUrl) { btn.href = s.tiktokUrl; btn.classList.add('show'); } else { btn.classList.remove('show'); }
}

/* ---------- language ---------- */
function applyLang() {
  document.documentElement.lang = lang;
  localStorage.setItem(LS.lang, lang);
  $('#langToggle').textContent = lang === 'sw' ? 'EN' : 'SW';
  $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  renderChips(); renderProducts(); renderCart(); updateAccountBtn();
}
$('#langToggle').addEventListener('click', () => { lang = lang === 'sw' ? 'en' : 'sw'; applyLang(); });

/* ---------- shop: filters + grid ---------- */
let catFilter = 'all', sizeFilter = 'all', searchQ = '';
const CATS = ['all', 'women', 'men', 'children', 'shoes'];
const SIZES = ['all', 44, 46, 48, 50];
function renderChips() {
  $('#catChips').innerHTML = CATS.map(c => `<button class="chip${catFilter === c ? ' on' : ''}" data-cat="${c}">${t(c)}</button>`).join('') + (hasSale(PRODUCTS) ? `<button class="chip sale${saleOnly ? ' on' : ''}" data-sale="1">${t('saleFilter')}</button>` : '');
  $('#sizeChips').innerHTML = SIZES.map(s => `<button class="chip size${sizeFilter === s ? ' on' : ''}" data-size="${s}">${s === 'all' ? t('allSizes') : 'Size ' + s}</button>`).join('');
  $$('#catChips .chip').forEach(b => b.addEventListener('click', () => { catFilter = b.dataset.cat; renderChips(); renderProducts(); }));
  const saleBtn = $('#catChips [data-sale]');
  if (saleBtn) saleBtn.addEventListener('click', () => { saleOnly = !saleOnly; renderChips(); renderProducts(); });
  $$('#sizeChips .chip').forEach(b => b.addEventListener('click', () => { sizeFilter = b.dataset.size === 'all' ? 'all' : Number(b.dataset.size); renderChips(); renderProducts(); }));
}
function sizeText(p) {
  if (p.sizes && p.sizes.length) return t('sizesLabel') + ': ' + p.sizes.join(', ');
  return p.sizeNote || t('askShop');
}
function priceText(p) { const s = saleInfo(p); if (s) return `<span class="old-price">${fmtTZS(p.price)}</span><span class="sale-price">${fmtTZS(s.sale)}</span>`; return p.price ? fmtTZS(p.price) : `<span class="ask">${t('askWa')}</span>`; }
/* discounts: a sale price wins; otherwise a % off the real price. No discounts exist until the owner sets one. */
function saleInfo(p) {
  if (!p || !p.price) return null;
  if (p.salePrice && p.salePrice < p.price) return { sale: p.salePrice, pct: Math.round((1 - p.salePrice / p.price) * 100) };
  if (p.discountPct && p.discountPct > 0 && p.discountPct < 100) { const s = Math.round(p.price * (1 - p.discountPct / 100)); if (s < p.price) return { sale: s, pct: p.discountPct }; }
  return null;
}
function effPrice(p) { const s = saleInfo(p); return s ? s.sale : (p ? p.price : null); }
function hasSale(list) { return list.some(p => saleInfo(p)); }
let saleOnly = false;
function descOf(p) { return lang === 'en' && p.descEn ? p.descEn : (p.desc || ''); }
function filteredProducts() {
  const q = searchQ.trim().toLowerCase();
  return PRODUCTS.filter(p => {
    if (catFilter !== 'all' && p.category !== catFilter) return false;
    if (saleOnly && !saleInfo(p)) return false;
    if (sizeFilter !== 'all' && !(p.sizes || []).includes(sizeFilter)) return false;
    if (q && !(p.name + ' ' + (p.desc || '') + ' ' + (p.descEn || '')).toLowerCase().includes(q)) return false;
    return true;
  });
}
function renderProducts() {
  const grid = $('#productGrid');
  const list = filteredProducts();
  $('#emptyCat').classList.toggle('hidden', !(catFilter !== 'all' && list.length === 0));
  $('#productCount').textContent = list.length + (lang === 'sw' ? ' bidhaa' : ' products');
  grid.innerHTML = list.map(p => {
    const selSize = (p._selSize != null ? p._selSize : (p.sizes && p.sizes[0]));
    const s = saleInfo(p);
    return `<article class="card" data-id="${p.id}">
    <div class="card-img"><img src="${imgFor(p)}" alt="${esc(p.name)}" loading="lazy">${p.isNew ? `<span class="badge-new">Mpya • New</span>` : ''}${s ? `<span class="badge-sale">-${s.pct}%</span>` : ''}</div>
    <div class="card-body">
      <h3>${esc(p.name)}</h3>
      <p class="card-sizes">${esc(sizeText(p))}</p>
      <p class="card-price">${priceText(p)}</p>
      ${p.sizes && p.sizes.length ? `<div class="size-pick">${p.sizes.map(s => `<button data-size="${s}" class="${selSize === s ? 'on' : ''}">${s}</button>`).join('')}</div>` : ''}
      <button class="add-btn">${t('addCart')}</button>
    </div></article>`;
  }).join('');
  $$('.card', grid).forEach(card => {
    const p = PRODUCTS.find(x => x.id === card.dataset.id);
    if (!p) return;
    card.addEventListener('click', e => {
      if (e.target.closest('.size-pick button')) {
        p._selSize = Number(e.target.closest('button').dataset.size);
        renderProducts(); return;
      }
      if (e.target.closest('.add-btn')) { addToCart(p, p._selSize != null ? p._selSize : (p.sizes && p.sizes[0])); return; }
      openProduct(p);
    });
    if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
      card.addEventListener('pointermove', e => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        card.style.transform = `perspective(900px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateY(-4px)`;
      });
      card.addEventListener('pointerleave', () => { card.style.transform = ''; });
    }
  });
}
$('#searchInput').addEventListener('input', e => { searchQ = e.target.value; renderProducts(); });
$('#shopNowBtn').addEventListener('click', () => { document.querySelector('.toolbar').scrollIntoView({ behavior: 'smooth' }); });
$('#navShop').addEventListener('click', () => { closeAll(); window.scrollTo({ top: 0, behavior: 'smooth' }); });

/* ---------- drawers ---------- */
let openDrawerEl = null;
function openDrawer(el) { closeAll(); el.classList.add('open'); $('#overlay').classList.add('open'); openDrawerEl = el; }
function closeAll() { $$('.drawer').forEach(d => d.classList.remove('open')); $('#overlay').classList.remove('open'); openDrawerEl = null; }
$('#overlay').addEventListener('click', closeAll);
$$('[data-close]').forEach(b => b.addEventListener('click', closeAll));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });

/* ---------- product modal ---------- */
let modalProduct = null, modalSize = null;
function openProduct(p) {
  modalProduct = p; modalSize = p.sizes && p.sizes[0] != null ? p.sizes[0] : null;
  $('#pmImg').src = imgFor(p); $('#pmImg').alt = p.name;
  $('#pmName').textContent = p.name;
  $('#pmSizes').textContent = sizeText(p);
  $('#pmPrice').innerHTML = priceText(p);
  $('#pmDesc').textContent = descOf(p);
  const pv = $('#pmVideo');
  if (p.videoUrl) { pv.href = p.videoUrl; pv.classList.remove('hidden'); } else { pv.classList.add('hidden'); }
  const sp = $('#pmSizePick');
  sp.innerHTML = (p.sizes && p.sizes.length) ? p.sizes.map(s => `<button data-size="${s}" class="${modalSize === s ? 'on' : ''}">${s}</button>`).join('') : '';
  $$('button', sp).forEach(b => b.addEventListener('click', () => { modalSize = Number(b.dataset.size); $$('button', sp).forEach(x => x.classList.toggle('on', x === b)); }));
  openDrawer($('#productModal'));
}
$('#pmAdd').addEventListener('click', () => { if (modalProduct) addToCart(modalProduct, modalSize); });

/* ---------- cart (per customer) ---------- */
function normPhone(p) { const d = String(p || '').replace(/\D/g, ''); if (d.length === 12 && d.startsWith('255')) return '0' + d.slice(3); return d; }
function loadAccounts() { try { return JSON.parse(localStorage.getItem(LS.accts) || '{}'); } catch (e) { return {}; } }
function saveAccounts(a) { localStorage.setItem(LS.accts, JSON.stringify(a)); }
function sessionPhone() { return localStorage.getItem(LS.session) || ''; }
function sessionAccount() { const p = sessionPhone(); if (!p) return null; return loadAccounts()[p] || null; }
function cartKey() { const p = sessionPhone(); return LS.cart + (p ? p : 'guest'); }
function getCart() { try { return JSON.parse(localStorage.getItem(cartKey()) || '[]'); } catch (e) { return []; } }
function setCart(c) { localStorage.setItem(cartKey(), JSON.stringify(c)); updateCartBadge(); }
function cartCount() { return getCart().reduce((n, i) => n + i.qty, 0); }
function updateCartBadge() { const n = cartCount(); $('#cartCount').textContent = n; $('#navCartCount').textContent = n; }
function addToCart(p, size) {
  if (p.sizes && p.sizes.length && (size == null)) { toast(t('chooseSize')); return; }
  const cart = getCart();
  const key = p.id + '|' + (size == null ? '' : size);
  const found = cart.find(i => (i.id + '|' + (i.size == null ? '' : i.size)) === key);
  if (found) found.qty++; else cart.push({ id: p.id, size: size == null ? null : size, qty: 1 });
  setCart(cart);
  toast(t('added'));
}
function renderCart() {
  const cart = getCart();
  const box = $('#cartItems');
  $('#cartEmpty').classList.toggle('hidden', cart.length > 0);
  $('#cartFooter').classList.toggle('hidden', cart.length === 0);
  const qi = $('#mpesaQrImg');
  if (qi && !qi.getAttribute('src')) qi.src = (window.AC_IMAGES && window.AC_IMAGES['mpesa-qr']) || '';
  box.innerHTML = cart.map((i, idx) => {
    const p = PRODUCTS.find(x => x.id === i.id);
    if (!p) return '';
    return `<div class="cart-item">
      <img src="${imgFor(p)}" alt="">
      <div class="ci-info">
        <div class="ci-name">${esc(p.name)}</div>
        <div class="ci-size">${i.size != null ? 'Size ' + i.size : esc(sizeText(p))} • ${p.price ? fmtTZS(p.price) : t('askWa')}</div>
        <div class="qty"><button data-act="dec" data-idx="${idx}">−</button><span>${i.qty}</span><button data-act="inc" data-idx="${idx}">+</button></div>
        <button class="ci-remove" data-act="del" data-idx="${idx}">✕ Ondoa</button>
      </div></div>`;
  }).join('');
  $$('[data-act]', box).forEach(b => b.addEventListener('click', () => {
    const c = getCart(); const i = c[Number(b.dataset.idx)]; if (!i) return;
    if (b.dataset.act === 'inc') i.qty++;
    if (b.dataset.act === 'dec') { i.qty--; if (i.qty <= 0) c.splice(Number(b.dataset.idx), 1); }
    if (b.dataset.act === 'del') c.splice(Number(b.dataset.idx), 1);
    setCart(c); renderCart();
  }));
  const priced = cart.reduce((n, i) => { const p = PRODUCTS.find(x => x.id === i.id); const u = p ? effPrice(p) : null; return n + (u ? u * i.qty : 0); }, 0);
  const hasAsk = cart.some(i => { const p = PRODUCTS.find(x => x.id === i.id); return p && !p.price; });
  cartPriced = priced; cartHasAsk = hasAsk;
  $('#priceNote').textContent = hasAsk ? t('priceNoteAsk') : '';
  $('#priceNote').style.display = hasAsk ? '' : 'none';
  const a = sessionAccount();
  if (a) { $('#coName').value = a.name || ''; $('#coPhone').value = a.phone || ''; }
  renderDelivery();
}
$('#cartBtn').addEventListener('click', () => { renderCart(); openDrawer($('#cartDrawer')); });
$('#navCart').addEventListener('click', () => { renderCart(); openDrawer($('#cartDrawer')); });

/* ---------- checkout: WhatsApp order, then M-Pesa ---------- */
let lastOrder = null;
$('#waOrderBtn').addEventListener('click', () => {
  const cart = getCart();
  if (!cart.length) return;
  const name = $('#coName').value.trim(), phone = $('#coPhone').value.trim();
  const town = $('#coTown').value.trim(), addr = $('#coArea').value.trim();
  if (!name) { toast(t('needName')); $('#coName').focus(); return; }
  if (!phone) { toast(t('needPhone')); $('#coPhone').focus(); return; }
  if (!town) { toast(t('needTown')); $('#coTown').focus(); return; }
  if (!addr) { toast(t('needAddress')); $('#coArea').focus(); return; }
  const lines = cart.map((i, n) => {
    const p = PRODUCTS.find(x => x.id === i.id); if (!p) return '';
    const s = saleInfo(p);
    const priceStr = p.price ? (s ? `~${fmtTZS(p.price * i.qty)}~ ${fmtTZS(s.sale * i.qty)} (-${s.pct}%)` : fmtTZS(p.price * i.qty)) : t('askWa');
    return `${n + 1}. ${p.name} — Size ${i.size != null ? i.size : '—'} × ${i.qty} — ${priceStr}`;
  }).filter(Boolean);
  const priced = cart.reduce((s, i) => { const p = PRODUCTS.find(x => x.id === i.id); const u = p ? effPrice(p) : null; return s + (u ? u * i.qty : 0); }, 0);
  const hasAsk = cart.some(i => { const p = PRODUCTS.find(x => x.id === i.id); return p && !p.price; });
  const d = delState.status === 'found' ? delState : null;
  /* No firm TOTAL when any item is unpriced — stating one would leave
     that item's price out. Mum quotes the full total on WhatsApp. */
  const total = (priced > 0 && d && !hasAsk) ? priced + d.fee : null;
  const dressLine = priced > 0 ? 'Bei ya bidhaa: ' + fmtTZS(priced) : 'Bei ya bidhaa: uliza WhatsApp';
  const delLine = d ? 'Delivery (' + d.km.toFixed(1) + ' km): ' + fmtTZS(d.fee) : 'Delivery: tutakujibu WhatsApp';
  const totalLine = total ? 'JUMLA: ' + fmtTZS(total) : null;
  const msg = `Habari Angel Collection! 🛍️ Oda yangu:\n${lines.join('\n')}\n${dressLine}\n${delLine}\n${totalLine ? totalLine + '\n' : ''}Jina: ${name}\nSimu: ${phone}\nMji: ${town}\nAnwani: ${addr}\n\nTafadhali thibitisha jumla hii. Asante!`;
  lastOrder = { name, phone, town, addr, lines, priced, delivery: d ? { km: d.km, fee: d.fee } : null, total };
  saveOrder(lastOrder);
  window.open('https://wa.me/' + WA_SHOP + '?text=' + encodeURIComponent(msg), '_blank');
  toast(t('orderSent'));
});
$('#paidBtn').addEventListener('click', () => {
  if (!lastOrder) return;
  const msg = `Habari Angel Collection! Nimelipa kwa M-Pesa.${lastOrder.total ? '\nJumla niliyolipa: ' + fmtTZS(lastOrder.total) : ''}\nJina: ${lastOrder.name}\nSimu: ${lastOrder.phone}\nMji: ${lastOrder.town}\nTafadhali thibitisha malipo yangu. Asante!`;
  window.open('https://wa.me/' + WA_SHOP + '?text=' + encodeURIComponent(msg), '_blank');
  setCart([]);
  renderCart();
  closeAll();
  toast(t('paidOk'));
});
$('#backShopBtn').addEventListener('click', closeAll);

/* ---------- delivery: LIVE road distance, never guessed ----------
   No distances are stored anywhere — the area list is only typing
   suggestions. The customer types an address (or uses GPS); the shop
   geocodes it live with Nominatim, then measures the real driving route
   from the shop with OSRM. If either lookup fails, delivery is "ask on
   WhatsApp" — the shop never invents a distance or a price. */
let delState = { status: 'idle', km: null, fee: null, label: '' };
let cartPriced = 0, cartHasAsk = false;
function deliveryFee(km) {
  return Math.max(DELIVERY.minimum, Math.round((DELIVERY.baseFare + DELIVERY.perKm * km) / 100) * 100);
}
async function loadDeliverySettings() {
  try {
    const rows = gvizRows(await fetchGviz(GVIZ_DELIVERY));
    const s = { baseFare: null, perKm: null, minimum: null };
    const sugg = [];
    rows.forEach(r => {
      const k = String(r['key'] || '').trim();
      if (!k || k.charAt(0) === '#' || k.toLowerCase() === 'suggestions') return;
      if (k === 'baseFare' || k === 'perKm' || k === 'minimum') { const v = numOrNull(r['value']); if (v != null) s[k] = v; }
      else sugg.push(k);
    });
    if (s.baseFare != null) DELIVERY.baseFare = s.baseFare;
    if (s.perKm != null) DELIVERY.perKm = s.perKm;
    if (s.minimum != null) DELIVERY.minimum = s.minimum;
    if (sugg.length) DELIVERY.suggestions = sugg;
  } catch (e) { /* Sheet unreadable: keep the researched defaults */ }
  renderTownSuggestions();
}
function renderTownSuggestions() {
  const dl = $('#townList'); if (!dl) return;
  dl.innerHTML = DELIVERY.suggestions.map(a => `<option value="${esc(a)}">`).join('');
}
async function geocodePlace(q) {
  const res = await fetch(NOMINATIM + encodeURIComponent(q + ', Dar es Salaam, Tanzania'));
  const data = await res.json();
  if (!data || !data.length) return null;
  return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), name: data[0].display_name || q };
}
async function routeKm(lat, lon) {
  const res = await fetch(OSRM + SHOP_LON + ',' + SHOP_LAT + ';' + lon + ',' + lat + '?overview=false');
  const data = await res.json();
  if (!data || data.code !== 'Ok' || !data.routes || !data.routes.length) return null;
  return data.routes[0].distance / 1000;
}
let delTimer = null, delSeq = 0, delSkipNext = false;
function scheduleDeliveryLookup() {
  clearTimeout(delTimer);
  delTimer = setTimeout(() => lookupDelivery($('#coTown').value.trim()), 800);
}
async function lookupDelivery(q) {
  const mySeq = ++delSeq;
  if (!q || q.length < 3) { delState = { status: 'idle', km: null, fee: null, label: '' }; renderDelivery(); return; }
  delState = { status: 'finding', km: null, fee: null, label: q }; renderDelivery();
  try {
    const place = await geocodePlace(q);
    if (mySeq !== delSeq) return;
    if (!place) { delState = { status: 'unknown', km: null, fee: null, label: q }; renderDelivery(); return; }
    const km = await routeKm(place.lat, place.lon);
    if (mySeq !== delSeq) return;
    if (km == null) { delState = { status: 'unknown', km: null, fee: null, label: q }; renderDelivery(); return; }
    delState = { status: 'found', km: km, fee: deliveryFee(km), label: place.name || q };
    renderDelivery();
  } catch (e) {
    if (mySeq !== delSeq) return;
    delState = { status: 'unknown', km: null, fee: null, label: q }; renderDelivery();
  }
}
function lookupDeliveryGPS() {
  if (!navigator.geolocation) { toast(t('delGpsFail')); return; }
  delState = { status: 'finding', km: null, fee: null, label: '' }; renderDelivery();
  navigator.geolocation.getCurrentPosition(async pos => {
    let km = null;
    try { km = await routeKm(pos.coords.latitude, pos.coords.longitude); } catch (e) { km = null; }
    if (km == null) { delState = { status: 'unknown', km: null, fee: null, label: '' }; }
    else { delState = { status: 'found', km: km, fee: deliveryFee(km), label: '' }; delSkipNext = true; $('#coTown').value = t('useLocation'); }
    renderDelivery();
  }, () => { delState = { status: 'unknown', km: null, fee: null, label: '' }; renderDelivery(); toast(t('delGpsFail')); }, { timeout: 15000 });
}
function renderDelivery() {
  const st = $('#delStatus');
  const dress = cartPriced > 0 ? fmtTZS(cartPriced) : t('askWa');
  /* The total to pay is only a firm number when every item has a price AND
     the delivery price is known. Otherwise the shop must not state a total
     it cannot stand behind — the total comes on WhatsApp. */
  const firmTotal = cartPriced > 0 && !cartHasAsk && delState.status === 'found';
  let delText = '—', grand = '—', note = '', statusHtml = '';
  if (delState.status === 'finding') { delText = '…'; grand = '…'; statusHtml = esc(t('delFinding')); }
  else if (delState.status === 'found') {
    delText = fmtTZS(delState.fee);
    grand = firmTotal ? fmtTZS(cartPriced + delState.fee) : t('askWa');
    statusHtml = (lang === 'sw' ? 'Umbali kutoka dukani: <b>' + delState.km.toFixed(1) + ' km</b> — delivery ' + fmtTZS(delState.fee) : 'Distance from the shop: <b>' + delState.km.toFixed(1) + ' km</b> — delivery ' + fmtTZS(delState.fee));
    if (!firmTotal) note = t('totalNoteAsk');
  }
  else if (delState.status === 'unknown') { delText = t('delAsk'); grand = t('askWa'); statusHtml = esc(t('delUnknown')); note = t('totalNoteAsk'); }
  if (st) st.innerHTML = statusHtml;
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('#cartTotal', dress);
  set('#cartDelivery', delText);
  set('#cartGrandTotal', grand);
  set('#payDressTotal', dress);
  set('#payDeliveryTotal', delText);
  set('#payGrandTotal', grand);
  set('#payTotalNote', note);
}
$('#coTown').addEventListener('input', () => { if (delSkipNext) { delSkipNext = false; return; } scheduleDeliveryLookup(); });
$('#gpsBtn').addEventListener('click', lookupDeliveryGPS);

/* ---------- customer accounts (device-local — no server) ----------
   Accounts live on this phone only. Each account is keyed by phone
   number; its cart and its orders belong to that number, so one customer
   never sees another customer's cart or orders. Signing in on a new phone
   starts fresh there — the customer signs up again. */
function ordersKey() { const p = sessionPhone(); return 'ac_orders_' + (p || 'guest'); }
function getOrders() { try { return JSON.parse(localStorage.getItem(ordersKey()) || '[]'); } catch (e) { return []; } }
function saveOrder(o) {
  const list = getOrders();
  list.unshift(Object.assign({ date: new Date().toISOString(), status: 'sent' }, o));
  try { localStorage.setItem(ordersKey(), JSON.stringify(list.slice(0, 20))); } catch (e) { /* storage full: the order still went out on WhatsApp */ }
}
function updateAccountBtn() {
  const a = sessionAccount();
  $('#navAccountLabel').textContent = a ? a.name.split(' ')[0] : t('accountNav');
}
function renderAccountDrawer() {
  const a = sessionAccount();
  $('#acctLoggedOut').classList.toggle('hidden', !!a);
  $('#acctLoggedIn').classList.toggle('hidden', !a);
  if (!a) return;
  $('#acctHello').textContent = t('hello') + a.name + ' ✓';
  const orders = getOrders();
  $('#acctOrders').innerHTML = orders.length ? orders.map(o => {
    const when = new Date(o.date).toLocaleDateString(lang === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return `<div class="ord"><b>${esc(when)}</b> • ${t('orderStatusSent')}<br>${o.lines.map(esc).join('<br>')}<br>${o.total ? '<b>JUMLA: ' + fmtTZS(o.total) + '</b>' : esc(o.delivery ? 'Delivery: ' + fmtTZS(o.delivery.fee) : t('delAsk'))}</div>`;
  }).join('') : `<p style="color:var(--muted)">${t('noOrders')}</p>`;
}
async function loginOrSignup() {
  const name = $('#acName').value.trim(), phone = $('#acPhone').value.trim(), pin = $('#acPin').value.trim();
  if (!name || !phone || pin.length !== 4) { toast(t('needAcct')); return; }
  const key = normPhone(phone);
  if (!key) { toast(t('needAcct')); return; }
  const accts = loadAccounts();
  const hash = await sha256hex('ac:' + key + ':' + pin);
  if (accts[key]) {
    if (accts[key].pinHash !== hash) { toast(t('pinWrong')); return; }
    accts[key].name = name;
  } else {
    accts[key] = { name, phone, pinHash: hash };
  }
  saveAccounts(accts);
  localStorage.setItem(LS.session, key);
  toast(t('accountSaved')); renderAccountDrawer(); updateAccountBtn(); updateCartBadge(); renderCart();
}
$('#navAccount').addEventListener('click', () => { renderAccountDrawer(); openDrawer($('#accountDrawer')); });
$('#acSaveBtn').addEventListener('click', loginOrSignup);
$('#acLogoutBtn').addEventListener('click', () => { localStorage.removeItem(LS.session); toast(t('loggedOut')); renderAccountDrawer(); updateAccountBtn(); updateCartBadge(); renderCart(); });

/* ---------- owner: 5-tap entry + lock screen ---------- */
let lockMode = 'verify', pinEntry = '', tempPin = '', tempWord = '', bioFails = 0;
function getLockState() { try { return JSON.parse(localStorage.getItem(LS.lock) || '{"fails":0,"until":0}'); } catch (e) { return { fails: 0, until: 0 }; } }
function setLockState(s) { localStorage.setItem(LS.lock, JSON.stringify(s)); }
function lockRemaining() { const s = getLockState(); if (s.fails >= 5 && Date.now() < s.until) return Math.ceil((s.until - Date.now()) / 60000); if (s.fails >= 5) { setLockState({ fails: 0, until: 0 }); } return 0; }
function noteFail() { const s = getLockState(); s.fails++; if (s.fails >= 5) s.until = Date.now() + 15 * 60 * 1000; setLockState(s); }
function clearFails() { setLockState({ fails: 0, until: 0 }); }
function wordHash() { try { return localStorage.getItem('ac_word_hash') || SECRET_WORD_HASH; } catch (e) { return SECRET_WORD_HASH; } }
function pinHashStored() { return localStorage.getItem(LS.pin) || ''; }
function setDots() { $$('#lockDots i').forEach((d, i) => d.classList.toggle('f', i < pinEntry.length)); }
function lockSub(text) { $('#lockSub').textContent = text; }
function buildPad() {
  const pad = $('#pinPad');
  pad.innerHTML = '';
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach(k => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = k;
    b.addEventListener('click', () => {
      if (lockRemaining() > 0) { $('#lockErr').textContent = t('locked') + lockRemaining() + ' min'; return; }
      if (k === 'C') { pinEntry = ''; }
      else if (k === '⌫') { pinEntry = pinEntry.slice(0, -1); }
      else if (pinEntry.length < 6) { pinEntry += k; }
      setDots();
      if (pinEntry.length === 6) { const v = pinEntry; pinEntry = ''; setDots(); setTimeout(() => handlePin(v), 120); }
    });
    pad.appendChild(b);
  });
}
async function handlePin(v) {
  const err = $('#lockErr'); err.textContent = '';
  if (lockMode === 'setup') { tempPin = v; lockMode = 'setupConfirm'; lockSub(t('confirmPin')); return; }
  if (lockMode === 'setupConfirm') {
    if (v === tempPin) { localStorage.setItem(LS.pin, await sha256hex('pin:' + v)); clearFails(); toast(t('pinSet')); openOwner(); }
    else { err.textContent = t('pinMismatch'); lockMode = 'setup'; lockSub(t('setPin')); }
    return;
  }
  if (lockMode === 'change') {
    if (await sha256hex('pin:' + v) === pinHashStored()) { lockMode = 'changeNew'; lockSub(t('setPin')); }
    else { noteFail(); err.textContent = t('pinWrong'); }
    return;
  }
  if (lockMode === 'changeNew') { tempPin = v; lockMode = 'changeConfirm'; lockSub(t('confirmPin')); return; }
  if (lockMode === 'changeConfirm') {
    if (v === tempPin) { localStorage.setItem(LS.pin, await sha256hex('pin:' + v)); clearFails(); toast(t('pinChanged')); closeAll(); }
    else { err.textContent = t('pinMismatch'); lockMode = 'changeNew'; lockSub(t('setPin')); }
    return;
  }
  /* verify */
  if (await sha256hex('pin:' + v) === pinHashStored()) { clearFails(); openOwner(); }
  else { noteFail(); err.textContent = t('pinWrong'); const r = lockRemaining(); if (r > 0) err.textContent = t('locked') + r + ' min'; }
}
async function handleSecretBox(val) {
  const box = $('#secretBox');
  const word = (val || '').trim().toUpperCase();
  if (!word) return;
  box.value = '';
  if (lockRemaining() > 0) { $('#lockErr').textContent = t('locked') + lockRemaining() + ' min'; return; }
  const h = await sha256hex(word);
  if (lockMode === 'wordOld') {
    if (h === wordHash()) { lockMode = 'wordNew'; lockSub(t('enterNewWord')); }
    else { noteFail(); /* silent: the box has no label on purpose */ }
    return;
  }
  if (lockMode === 'wordNew') { tempWord = word; lockMode = 'wordConfirm'; lockSub(t('confirmNewWord')); return; }
  if (lockMode === 'wordConfirm') {
    if (word === tempWord) { localStorage.setItem('ac_word_hash', await sha256hex(word)); clearFails(); toast(t('wordChanged')); closeAll(); }
    else { lockMode = 'wordNew'; lockSub(t('enterNewWord')); }
    return;
  }
  /* reset flow from the PIN screen: correct word clears the PIN */
  if (h === wordHash()) {
    localStorage.removeItem(LS.pin); clearFails();
    lockMode = 'setup'; lockSub(t('setPin')); $('#lockErr').textContent = '';
  } else { noteFail(); /* silent on purpose */ }
}
$('#secretBox').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); handleSecretBox(e.target.value); } });
function openLock(mode) {
  lockMode = mode; pinEntry = ''; bioFails = 0;
  $('#lockErr').textContent = '';
  $('#secretBox').value = '';
  setDots();
  const wordMode = mode === 'wordOld' || mode === 'wordNew' || mode === 'wordConfirm';
  $('#pinPad').style.display = wordMode ? 'none' : '';
  $('#lockDots').style.display = wordMode ? 'none' : '';
  if (mode === 'verify') { lockSub(pinHashStored() ? t('enterPin') : t('setPin')); if (!pinHashStored()) lockMode = 'setup'; }
  if (mode === 'setup') lockSub(t('setPin'));
  if (mode === 'change') lockSub(t('enterCurrentPin'));
  if (mode === 'wordOld') lockSub(t('enterOldWord'));
  const canBio = mode === 'verify' && window.PublicKeyCredential && localStorage.getItem(LS.cred) && window.isSecureContext;
  $('#bioBtn').classList.toggle('hidden', !canBio);
  openDrawer($('#lockDrawer'));
}
/* 5 taps on the shop name — forgiving on purpose: any 5 taps within 8
   seconds, at any human speed (even a full second apart). pointerdown
   counts the tap; a click only counts when it did NOT just follow a
   pointer tap (keyboard / synthetic clicks), so one real tap — even a
   slow press held down — is never counted twice. No visible hint — the
   door stays hidden. */
let tapTimes = [], lastBrandPointer = 0, lastBrandPointerUp = 0;
function brandTap() {
  const now = Date.now();
  tapTimes = tapTimes.filter(x => now - x <= 8000);
  tapTimes.push(now);
  if (tapTimes.length >= 5) { tapTimes = []; openLock(pinHashStored() ? 'verify' : 'setup'); }
}
$('#brandName').addEventListener('pointerdown', () => { lastBrandPointer = Date.now(); brandTap(); });
$('#brandName').addEventListener('pointerup', () => { lastBrandPointerUp = Date.now(); });
$('#brandName').addEventListener('click', () => {
  const now = Date.now();
  if (now - lastBrandPointer > 700 && now - lastBrandPointerUp > 500) brandTap();
});
/* WebAuthn fingerprint / face (device-local; PIN is always the fallback) */
function b64url(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b.buffer; }
async function registerBio() {
  if (!window.PublicKeyCredential || !window.isSecureContext) { toast(t('fingerFail')); return; }
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const cred = await navigator.credentials.create({ publicKey: { challenge, rp: { name: 'Angel Collection', id: location.hostname }, user: { id: userId, name: 'owner', displayName: 'Angel Collection' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { userVerification: 'required', authenticatorAttachment: 'platform' }, timeout: 60000 } });
    localStorage.setItem(LS.cred, b64url(cred.rawId));
    toast(t('fingerOk'));
  } catch (e) { toast(t('fingerFail')); }
}
async function tryBio() {
  const id = localStorage.getItem(LS.cred);
  if (!id || !window.PublicKeyCredential) return;
  try {
    await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: unb64url(id) }], userVerification: 'required', timeout: 60000 } });
    clearFails(); openOwner();
  } catch (e) {
    bioFails++;
    if (bioFails >= 3) $('#bioBtn').classList.add('hidden');
    toast(t('fingerFail'));
  }
}
$('#bioBtn').addEventListener('click', tryBio);
$('#regBioBtn').addEventListener('click', registerBio);

/* ---------- owner area ---------- */
function openOwner() { closeAll(); renderOwnerList(); openDrawer($('#ownerDrawer')); }
$('#tabProducts').addEventListener('click', () => { $('#tabProducts').classList.add('on'); $('#tabSettings').classList.remove('on'); $('#ownerProducts').classList.remove('hidden'); $('#ownerSettings').classList.add('hidden'); });
$('#tabSettings').addEventListener('click', () => { $('#tabSettings').classList.add('on'); $('#tabProducts').classList.remove('on'); $('#ownerSettings').classList.remove('hidden'); $('#ownerProducts').classList.add('hidden'); });
function renderOwnerList() {
  const list = effProducts();
  $('#ownerList').innerHTML = list.map(p => { const s = saleInfo(p); return `<div class="own-row">
    <img src="${imgFor(p)}" alt="">
    <div class="or-info"><div class="or-name">${esc(p.name)}</div><div class="or-meta">${t(p.category)} • ${p.price ? fmtTZS(p.price) : t('askWa')}${s ? ` • Punguzo -${s.pct}% → ${fmtTZS(s.sale)}` : ''} • ${esc(sizeText(p))}${p.stock != null ? ' • stock: ' + p.stock : ''}</div></div>
    </div>`; }).join('') || `<p class="empty">${t('emptyTitle')}</p>`;
}
$('#openSheetBtn').addEventListener('click', () => window.open(SHEET_URL, '_blank'));
$('#openSheetBtn2').addEventListener('click', () => window.open(SHEET_URL, '_blank'));
$('#changePinBtn').addEventListener('click', () => openLock('change'));
$('#changeWordBtn').addEventListener('click', () => openLock('wordOld'));

/* ---------- add product wizard (owner): photo + name + price only ----------
   Mum's job is only photo, name and price. Sizes, stock, category, sale
   price, video and description are optional with defaults (category
   women, sizes "ask in the shop", stock assumed available, new badge on).
   The shop has no server, so it cannot write to the Sheet by itself: the
   wizard builds the exact Sheet row and copies it — mum pastes it into
   the next empty row of the Products tab. Nothing here touches delivery
   or rates — those are Collin's, in the Delivery tab. */
let wizPhotoUrl = '';
function wizShow(n) {
  [1, 2, 3].forEach(i => $('#wzStep' + i).classList.toggle('hidden', i !== n));
  [1, 2, 3].forEach(i => $('#wzS' + i).classList.toggle('on', i === n));
}
function driveToImage(url) {
  const u = String(url || '').trim();
  const m = u.match(/drive\.google\.com\/file\/d\/([^\/?#]+)/) || u.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1200';
  return u;
}
function looksLikeImage(u) {
  return /^https?:\/\//.test(u) && (/drive\.google\.com\/thumbnail\?id=/.test(u) || /\.(jpg|jpeg|png|webp)(\?|#|$)/i.test(u) || /fbcdn\.net|instagram\.com|images\.unsplash\.com/i.test(u));
}
$('#wzPhotoFile').addEventListener('change', e => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { const img = $('#wzPhotoPreview'); img.src = r.result; img.classList.remove('hidden'); };
  r.readAsDataURL(f);
});
$('#wzTo2').addEventListener('click', () => {
  const raw = $('#wzPhotoLink').value.trim();
  if (!raw) { toast(t('wizNeedPhoto')); $('#wzPhotoLink').focus(); return; }
  const url = driveToImage(raw);
  if (!looksLikeImage(url)) { toast(t('wizBadLink')); return; }
  wizPhotoUrl = url;
  wizShow(2);
});
$('#wzTo3').addEventListener('click', () => {
  const name = $('#wzName').value.trim();
  const price = Number(String($('#wzPrice').value).replace(/[^0-9]/g, ''));
  if (!name || !price) { toast(t('wizNeedNamePrice')); return; }
  $('#wzPrevImg').src = wizPhotoUrl;
  $('#wzPrevName').textContent = name;
  $('#wzPrevMeta').textContent = ($('#wzSizes').value.trim() || t('askShop'));
  $('#wzPrevPrice').textContent = fmtTZS(price);
  wizShow(3);
});
function wizRow() {
  const id = 'p' + Date.now().toString(36);
  const catMap = { women: 'Women', men: 'Men', children: 'Children', shoes: 'Shoes' };
  const cat = catMap[$('#wzCat').value] || 'Women';
  const price = Number(String($('#wzPrice').value).replace(/[^0-9]/g, '')) || '';
  const sale = Number(String($('#wzSale').value).replace(/[^0-9]/g, '')) || '';
  return [id, wizPhotoUrl, $('#wzName').value.trim(), cat, price, $('#wzSizes').value.trim(), '', $('#wzVideo').value.trim(), sale, '', 'TRUE', $('#wzDesc').value.trim(), '', ''].join('\t');
}
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
}
$('#wzCopyBtn').addEventListener('click', async () => {
  const ok = await copyText(wizRow());
  toast(ok ? t('wizCopied') : t('copied'));
});
$('#wzSheetBtn').addEventListener('click', () => window.open(SHEET_URL, '_blank'));
$('#addProductBtn').addEventListener('click', () => { wizShow(1); openDrawer($('#wizDrawer')); });

/* ---------- PWA install ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
$('#installBtn').addEventListener('click', () => {
  if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('#installSteps').innerHTML = ios
    ? (lang === 'sw' ? '<b>1.</b> Bonyeza kitufe cha <b>Share</b> (mraba wenye mshale) chini ya simu.<br><b>2.</b> Chagua <b>"Add to Home Screen"</b>.<br><b>3.</b> Bonyeza <b>Add</b>. Simu itakuuliza kwanza — ni salama.' : '<b>1.</b> Tap the <b>Share</b> button (square with an arrow) at the bottom.<br><b>2.</b> Choose <b>"Add to Home Screen"</b>.<br><b>3.</b> Tap <b>Add</b>. The phone asks first — it is safe.')
    : (lang === 'sw' ? '<b>1.</b> Bonyeza <b>⋮</b> (vitone vitatu) juu kulia ya browser.<br><b>2.</b> Chagua <b>"Install app"</b> au <b>"Add to Home Screen"</b>.<br><b>3.</b> Bonyeza <b>Install / Add</b>. Simu itakuuliza kwanza — ni salama.' : '<b>1.</b> Tap <b>⋮</b> (three dots) at the top right of the browser.<br><b>2.</b> Choose <b>"Install app"</b> or <b>"Add to Home Screen"</b>.<br><b>3.</b> Tap <b>Install / Add</b>. The phone asks first — it is safe.');
  openDrawer($('#installDrawer'));
});

/* ---------- init ---------- */
if ('serviceWorker' in navigator) { window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* install still works via browser menu */ }); }); }
/* migrate the old single-account format, if it exists */
try {
  const old = JSON.parse(localStorage.getItem(LS.account) || 'null');
  if (old && old.phone && old.pinHash && !localStorage.getItem(LS.accts)) {
    const key = normPhone(old.phone);
    const map = {}; map[key] = { name: old.name || '', phone: old.phone, pinHash: old.pinHash };
    localStorage.setItem(LS.accts, JSON.stringify(map));
    localStorage.setItem(LS.session, key);
  }
  localStorage.removeItem(LS.account);
} catch (e) { /* guest */ }
buildPad();
$('#bioNote').textContent = (window.PublicKeyCredential && window.isSecureContext)
  ? (lang === 'sw' ? 'Simu hii inasaidia alama ya kidole / uso.' : 'This phone supports fingerprint / face.')
  : (lang === 'sw' ? 'Simu hii haiungi alama ya kidole hapa — PIN inatosha.' : 'This phone does not support fingerprint here — the PIN is enough.');
if (window.PublicKeyCredential && window.isSecureContext) $('#regBioBtn').classList.remove('hidden');
applyLang();
loadProducts();
updateCartBadge();
updateAccountBtn();
