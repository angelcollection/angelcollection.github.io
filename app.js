/* Angel Collection — standalone shop (GitHub Pages, no server).
   Swahili first, English toggle. Orders go to WhatsApp; payment is M-Pesa
   AFTER Angel Collection replies with the total (dress + delivery).
   Delivery is not free. Products are read LIVE from the Google Sheet
   (gviz); products.json is only the fallback if the Sheet cannot be read.
   DELIVERY (live, never guessed, Dar es Salaam ONLY): the customer types
   an address (or uses GPS); the shop geocodes it live with Nominatim,
   checks the match really is a specific street/area inside Dar es
   Salaam (a town name that only matches a street named after it, like
   "Arusha" -> Arusha Street, is rejected), then measures the real
   driving route from the shop (Rose Garden Road, Mikocheni) with OSRM.
   Price = base fare + real km x per-km rate, minimum — rates live in the
   Sheet's Delivery tab (Collin's; the owner area never shows them). The
   matched place and distance are always shown, and the same typed
   address always resolves to the same coordinates (cached on the phone),
   so the price never changes between visits. Outside Dar es Salaam, or
   if the lookup fails, delivery is "ask on WhatsApp" — never invented.
   No ride-hailing brand is named anywhere in the shop.
   CART: one cart per phone (logging in or out never touches it). The
   header badge always equals the cart contents. The cart is only
   emptied when the customer taps "Futa kikapu" themselves.
   CUSTOMER ACCOUNTS are device-local (no server): an account and its
   orders live on that phone only. Orders sent on WhatsApp are recorded
   in "Oda zangu". No phone verification exists or is claimed.
   OWNER AREA: tap the gold wing in the footer (or the shop name 5x)
   -> 6-digit PIN, fingerprint via WebAuthn where supported, 5 wrong
   tries = 15-min lockout. The PIN is the only thing mum ever types —
   no start code, no secret word, no Google, no email. Collin sets the
   PIN (its hash lives in the backend's Script Properties, never in the
   shop). The shop sends the PIN's hash to the server, which checks it
   and gives her phone a session (30 days). The PIN itself never leaves
   her phone and is never stored there.
   ADD PRODUCT wizard: up to 5 photos + name + price only (rest optional,
   with defaults). The first photo is the cover in the shop grid; the
   others are extra angles in the product view. The wizard posts to the
   Apps Script backend (Code.gs), which saves the photos to Drive and
   writes the Sheet row — mum never opens Drive or the Sheet. Nothing
   here touches delivery or rates — those are Collin's, in the
   Delivery tab. */
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const WA_SHOP = '255713626943';
const SHEET_ID = '1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY';
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit';
const GVIZ_PRODUCTS = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Products';
const GVIZ_SETTINGS = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Settings';
const GVIZ_DELIVERY = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Delivery';
/* Upload backend (Apps Script web app, Code.gs in this project). The
   shop reads its URL from the Sheet's Settings tab ("uploadUrl").
   There is NO shared key anywhere — the server checks the owner's PIN
   (its hash, in Script Properties) and mints a session; every save /
   delete / setting change must send that session. The script only ever
   touches this spreadsheet and the photos folder. */
const LS = { lang: 'ac_lang', cart: 'ac_cart_', account: 'ac_account', cred: 'ac_owner_cred', lock: 'ac_owner_lock', accts: 'ac_accounts', session: 'ac_session', ownerSession: 'ac_owner_session' };
/* Shop point: Rose Garden Road, Mikocheni — the road's mapped point in
   Mikocheni (OpenStreetMap/Nominatim, Dec 2026). The business centre
   itself is not mapped by name, so the road point is the start of every
   delivery route. */
const SHOP_LAT = -6.7679642, SHOP_LON = 39.2475089;
const NOMINATIM = 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=3&countrycodes=tz&q=';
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
sw: { install: 'Weka app', cart: 'Kikapu', heroTitle: 'Vaa kama malkia', heroBase: 'Nguo za kike kutoka Uturuki, Dar es Salaam. Nunua mtandaoni, lipa kwa M-Pesa', soonMen: 'nguo za kiume', soonChildren: 'watoto', soonShoes: 'viatu', soonSuffix: 'zinakuja', andWord: 'na', shopNow: 'Anza kununua ↓', tiktokLive: 'Tazama LIVE TikTok', searchPh: 'Tafuta gauni au nguo…', emptyTitle: 'Bado hakuna bidhaa hapa', emptySub: 'Bidhaa mpya zinakuja — rudi tena hivi karibuni.', aboutTitle: 'Kuhusu duka', aboutText: 'Angel Collection ni duka la nguo za kike kutoka Uturuki. Tunapatikana Mikocheni kwa Nyerere na Mwenge TRA, Dar es Salaam. Tunatuma delivery Dar es Salaam na maeneo ya jirani — ukiwa nje ya Dar es Salaam, uliza WhatsApp.', callUs: 'Tupigie:', footerNote: 'Nunua mtandaoni • Lipa kwa M-Pesa • Delivery Dar es Salaam', shop: '🛍️ Duka', myCart: 'Kikapu changu', cartSub: 'Bidhaa zako zimehifadhiwa hapa. Andika eneo lako — delivery inaonekana hapa yenyewe. Oda inatumwa kwa WhatsApp, halafu unalipa kwa M-Pesa.', cartEmptyTitle: 'Kikapu chako kiko wazi', cartEmptySub: 'Chagua bidhaa unayopenda na uweke kikapuni.', total: 'Jumla', yourDetails: 'Taarifa zako', fName: 'Jina lako', fPhone: 'Namba ya simu (WhatsApp)', fTown: 'Mji / eneo lako', fTownPh: 'Mf. Masaki, Mikocheni, Kariakoo…', fArea: 'Anwani kamili ya delivery', fAreaPh: 'Mf. Mikocheni, Rose Garden Road — namba ya nyumba, mlango wa…', sendWa: 'Tuma oda kwa WhatsApp', payMpesa: 'Lipa kwa M-Pesa', mpesaScan: 'Scan QR hii au andika namba — inafanya kazi kutoka mitandao yote na benki.', mpesaNote: 'Lipa kutoka mitandao yote na benki — si Vodacom tu.', iPaid: 'Nimelipa — Thibitisha WhatsApp', backShop: 'Rudi dukani', addCart: 'Weka kikapuni', share: 'Shiriki', ownerTitle: 'Eneo la mwenye duka', ownerSub: 'Hapa unaona bidhaa zote. Kuongeza bidhaa mpya: bonyeza "Ongeza bidhaa" — picha, jina na bei tu.', tabProducts: 'Bidhaa', tabSettings: 'Mipangilio',  openSheet: 'Fungua Google Sheet', sheetNote: 'Badilisha bidhaa kwenye Google Sheet — ongeza, futa au badilisha bei, size na stock. Ukimaliza, duka linajisasisha lenyewe baada ya dakika chache.', tiktokNote: 'Link ya TikTok LIVE inawekwa kwenye Google Sheet — kwenye tab ya "Settings", andika link kwenye mstari wa tiktokUrl.', watchVideo: 'Tazama video', save: 'Hifadhi', securityTitle: 'Usalama', changePin: 'Badilisha PIN', regFinger: 'Washa alama ya kidole / uso', changeWord: 'Badilisha neno la siri',  accountTitle: 'Akaunti yangu', accountSub: 'Akaunti na kikapu vyote vinakaa kwenye simu yako tu — hakuna akaunti kwenye seva. Au endelea kama mgeni.', saveAccount: 'Hifadhi akaunti', logout: 'Toka kwenye akaunti', installTitle: 'Weka app kwenye simu yako', useFinger: 'Tumia alama ya kidole / uso',
  all: 'Vyote', women: 'Wanawake', men: 'Wanaume', children: 'Watoto', shoes: 'Viatu', allSizes: 'Size zote', askWa: 'Bei: uliza WhatsApp', askShop: 'Size: uliza dukani', sizesLabel: 'Size', added: 'Imewekwa kikapuni ✓', chooseSize: 'Chagua size kwanza', needName: 'Andika jina lako', needPhone: 'Andika namba ya simu', needTown: 'Andika mji / eneo lako', needAddress: 'Andika anwani kamili ya delivery', needSize: 'Chagua size ya bidhaa', orderSent: 'Oda imetumwa WhatsApp ✓ — sasa subiri jumla kutoka Angel Collection.', paidOk: 'Asante! Angel Collection itathibitisha malipo yako WhatsApp.', copied: 'Imenakiliwa ✓',  pinWrong: 'PIN si sahihi — jaribu tena', locked: 'Imefungwa kwa dakika ', fingerOk: 'Alama ya kidole imewashwa ✓', fingerFail: 'Alama ya kidole haikufanya kazi — tumia PIN', enterPin: 'Weka PIN yako ya tarakimu 6', noStock: 'Hakuna stock', priceNoteAsk: 'Baadhi ya bidhaa bei yake utauliza WhatsApp — Angel Collection itajibu na jumla ya mwisho (gauni + delivery).', accountSaved: 'Akaunti imehifadhiwa ✓', loggedOut: 'Umetoka kwenye akaunti', productSaved: 'Bidhaa imehifadhiwa ✓', productDeleted: 'Bidhaa imefutwa',  ourProducts: 'Bidhaa zetu', trust1: '✓ Malipo ya M-Pesa', trust2: '✓ Delivery Dar es Salaam', trust3: '✓ Nguo kutoka Uturuki', saleFilter: '🔖 Punguzo',
  accountNav: 'Ingia', loginSignup: 'Ingia / Jiandikishe', acctNote: 'Akaunti inakaa kwenye simu yako — ni yako tu. Ukibadilisha simu, jiandikishe tena.', myOrders: 'Oda zangu', noOrders: 'Hakuna oda bado.', hello: 'Karibu, ', needAcct: 'Jaza jina, simu na PIN ya tarakimu 4', payIntro: 'Malipo ni rahisi — hatua 4 tu, na unalipa baada ya kupata jumla.', payWaitTotal: 'Usilipe bado — subiri Angel Collection ikutumie jumla kwenye WhatsApp kwanza.', payStep1t: 'Tuma oda kwa WhatsApp', payStep1s: 'Bonyeza kitufe cha kijani chini.', payStep2t: 'Tunajibu na jumla', payStep2s: 'Bei ya bidhaa + delivery. Delivery inategemea mahali ulipo.', payStep3t: 'Lipa kwa M-Pesa', payStep3s: 'Lipa jumla hiyo kwa namba au QR hapa chini.', payStep4t: 'Tuma uthibitisho WhatsApp', payStep4s: 'Tuma screenshot ya malipo — tunathibitisha na kutuma gauni lako.', tDress: 'Bidhaa', tDelivery: 'Delivery', tGrand: 'Jumla ya kulipa', delAsk: 'Uliza WhatsApp', delFinding: 'Inatafuta umbali wa delivery…', delUnknown: 'Hatukupata eneo hilo — delivery itajulikana WhatsApp.', delGpsFail: 'Hatukupata eneo lako — andika eneo kwa mkono.', useLocation: 'Tumia eneo langu', findDelivery: 'Tafuta delivery', totalNoteAsk: 'Jumla ya mwisho itathibitishwa WhatsApp.', addProduct: 'Ongeza bidhaa', addProductNote: 'Kuongeza bidhaa ni rahisi: picha, jina na bei tu — mengine ni hiari.', wizTitle: 'Ongeza bidhaa', wizSub: 'Picha, jina na bei tu — mengine ni hiari.', wizPick: 'Chagua picha za bidhaa (hadi 5)', wizDriveHelp: 'Ili picha ionekane dukani: 1. Fungua Google Drive, pakia picha hii. 2. Bonyeza ⋮ kwenye picha → Share → Copy link. 3. Bandika link hapa chini. (Picha hapo juu ni kwa kuangalia tu — link ndiyo inayotumika dukani.)', wizLink: 'Link ya picha (kutoka Google Drive)', wizName: 'Jina la bidhaa *', wizPrice: 'Bei (TZS) — ukiiacha tupu, duka linaandika "uliza WhatsApp"', wizOptional: 'Hizi hapa chini ni hiari — ukiziacha tupu, duka linatumia chaguo za kawaida.', wizCat: 'Aina', wizSizes: 'Size (mf. 44,46,48 au S,M,L)', wizSale: 'Bei ya punguzo (TZS) — hiari', wizDesc: 'Maelezo mafupi — hiari', wizVideo: 'Link ya video — hiari', wizPasteHelp: '1. Bonyeza "Nakili mstari". 2. Fungua Google Sheet. 3. Gusa seli ya kwanza kwenye mstari ulio wazi, bandika. 4. Subiri dakika chache — bidhaa inaonekana dukani.', wizCopy: 'Nakili mstari', next: 'Endelea →', wizBadLink: 'Link hii si ya picha — tumia link kutoka Google Drive', wizNeedPhoto: 'Weka link ya picha kwanza', wizNeedNamePrice: 'Andika jina la bidhaa na bei', wizCopied: 'Imenakiliwa ✓ — sasa bandika kwenye Sheet', orderStatusSent: 'Imetumwa WhatsApp ✓', orderStatusPaid: 'Imelipwa ✓', pricedItems: 'Bidhaa zenye bei', unpricedItems: 'Bidhaa bila bei', delOut: 'Eneo hilo liko nje ya Dar es Salaam — delivery itajulikana WhatsApp.', delBare: 'Andika eneo kamili — mf. barabara na eneo (Masaki, Mikocheni, Kariakoo).', yourSpot: 'Eneo lako', delFound: 'Tumepata: {name} — {km} km • delivery {fee}', paidNeedOrder: 'Tuma oda kwanza, halafu thibitisha malipo.', paidNeedCode: 'Andika namba ya muamala wa M-Pesa na kiasi ulicholipa.', txnCode: 'Namba ya muamala (M-Pesa)', amountPaid: 'Kiasi ulicholipa (TZS)', paidTitle: 'Umelipa? Thibitisha hapa', clearCart: 'Futa kikapu', cartCleared: 'Kikapu kimefutwa', noSizeAsk: 'Uliza dukani — bidhaa hii haina size bado', contactLineLabel: 'Msaada? Tupigie', missingFields: 'Tafadhali jaza: ', fNameShort: 'jina', fPhoneShort: 'simu', fTownShort: 'mji', fAreaShort: 'anwani', ownerWelcome: 'Karibu — hapa ndipo unaposimamia duka lako.', ownerProductsTitle: 'Bidhaa zako', ownerSettingsTitle: 'Mipangilio', tiktokLabel: 'Link ya TikTok LIVE', tiktokHelp: 'Wateja wakibonyeza "Tazama LIVE TikTok" dukani, wanaenda kwenye live yako.', ownerLock: 'Funga — toka kwenye eneo hili', editProduct: 'Hariri', deleteProduct: 'Futa', confirmDelete: 'Una uhakika unataka kufuta "{name}"? Kitendo hiki hakiwezi kutenduliwa.', yesDelete: 'Ndiyo, futa', cancel: 'Ghairi', formTitleAdd: 'Ongeza bidhaa', formTitleEdit: 'Hariri bidhaa', saveProduct: 'Hifadhi bidhaa ✓', saving: 'Inahifadhi…', needBackend: 'Upakiaji wa picha unaandaliwa bado — Collin anakamilisha usanidi, jaribu tena hivi karibuni.', photoHint: 'Chagua hadi picha 5 kutoka simu yako — ya kwanza ndiyo inayoonekana dukani, nyingine ni pembe nyingine za gauni. Picha zinapakiwa zenyewe, hakuna link wala kunakili.', galleryBtn: '🖼️ Chagua picha kutoka Gallery', galleryHint: 'Ukibonyeza, simu itakuuliza wapi kuchukua picha — gusa Gallery (Android) au Photos (iPhone). Usiguse Files wala Camera.', photoRequired: 'Chagua picha au video ya bidhaa kwanza', photosCount: 'Picha {n}', photoCover: 'Jalada', tooManyPhotos: 'Picha 5 tu kwa bidhaa — chagua chache zaidi', photosTooBig: 'Picha ni kubwa sana kwa pamoja (zaidi ya MB 20)', wizPickVideo: 'Chagua video (hiari, hadi dakika 2)', videoHint: 'Video inapakiwa yenyewe dukani, kama picha — hadi dakika 2, hadi MB 20.', videoTooLong: 'Video ni ndefu kuliko dakika 2 — chagua fupi zaidi', videoTooBig: 'Video ni kubwa kuliko MB 20 — chagua ndogo zaidi', nameRequired: 'Andika jina la bidhaa', saveFailed: 'Haikuhifadhiwa — angalia mtandao na ujaribu tena.', tiktokSaved: 'Link ya TikTok imehifadhiwa ✓', lockedOut: 'Umetoka kwenye eneo la mwenye duka', loading: 'Inapakia…', newBadge: 'Mpya', wizStock: 'Idadi iliyopo (hiari)', orderPrepared: 'Oda imetayarishwa ✓ — itume kwa WhatsApp, kisha rudi hapa kuthibitisha umetuma.', orderStatusPrepared: 'Imetayarishwa — haijatuma bado', confirmSendQ: 'Umetuma oda hii kwa WhatsApp?', confirmSendYes: 'Ndiyo, nimetuma ✓', confirmSendNo: 'Bado sijatuma', oneSize: 'Size moja', oneSizeCheck: 'Hakuna size — one size', removedNoSize: 'Bidhaa moja imeondolewa kikapuni — haina size, uliza dukani.', acctPin: 'PIN (tarakimu 4)', typesWord: 'aina', totalWord: 'kwa jumla', stockLabel: 'Idadi', wizStep1: '1. Picha', wizStep2: '2. Jina na bei', wizStep3: '3. Maliza', saleWord: 'Punguzo', wasPrice: 'ilikuwa', remove: '✕ Ondoa', txnWord: 'Muamala', ownerBioNoteYes: 'Simu hii inasaidia alama ya kidole / uso.', ownerBioNoteNo: 'Simu hii haiungi alama ya kidole hapa — PIN inatosha.', close: 'Funga', clearSearch: 'Futa utafutaji', galPrev: 'Picha iliyotangulia', galNext: 'Picha inayofuata', copyNumber: 'Nakili namba', confirmClearCart: 'Una uhakika unataka kufuta kikapu chote?', badPhone: 'Namba ya simu si sahihi — andika kama 0713 626 943 au +1 437 992 2993', noResults: 'Hakuna bidhaa inayolingana na "{q}"', noResultsSub: 'Jaribu neno lingine au futa utafutaji.', delFeeNote: 'Delivery inahesabiwa kutokana na anwani yako — kuanzia TZS 4,000 ndani ya Dar es Salaam.', photoWord: 'Picha', sessionExpired: 'Kipindi kimeisha — andika PIN yako tena.', signOut: 'Toka kwenye simu hii', signedOut: 'Umetoka — ingia tena ukirudi', pinManagedBy: 'PIN yako inabadilishwa na Collin — ukisahau, mwambie.', ownerSummary: 'Bidhaa {total} • Bila bei {noPrice} • Zimeisha {gone}', financeTitle: 'Fedha', finStockValue: 'Thamani ya bidhaa dukani', finPriced: 'Bidhaa zenye bei', finUnpriced: 'Bidhaa bila bei', finGone: 'Zimeisha', finUnits: 'Jumla ya vipande', stmtUnits: 'Jumla ya vipande', wizSizeStock: 'Idadi kwa kila size (hiari)', wizSizeStockHint: 'Andika ngapi zipo kwa kila size. Ukiacha tupu, hakuna kikomo. 0 inamaanisha zimeisha.', wizSizeQty: 'Idadi', sizeLeft: 'zimebaki', finNote: 'Hii ni thamani ya bidhaa zilizopo dukani. Pesa uliyopokea iko WhatsApp na M-Pesa — duka halioni malipo.', stmtTitle: 'Taarifa ya Bidhaa', stmtOpen: '📄 Pakua taarifa ya bidhaa (PDF)', stmtDownload: '📄 Pakua PDF', stmtPrintHint: 'Bonyeza "Pakua PDF", kisha chagua "Save as PDF" — PDF itapakuliwa kwenye simu yako.', stmtTotal: 'Bidhaa kwa jumla', stmtValue: 'Thamani ya jumla', stmtEmpty: 'Hakuna bidhaa bado.', stmtToday: 'Leo',  },
en: { install: 'Get app', cart: 'Cart', heroTitle: 'Dress like a queen', heroBase: "Women's fashion from Turkey, Dar es Salaam. Shop online, pay with M-Pesa", soonMen: "men's", soonChildren: "children's", soonShoes: "shoes", soonSuffix: "coming soon", andWord: "and", shopNow: 'Start shopping ↓', tiktokLive: 'Watch LIVE on TikTok', searchPh: 'Search dresses or clothes…', emptyTitle: 'Nothing here yet', emptySub: 'New items are coming — check back soon.', aboutTitle: 'About the shop', aboutText: "Angel Collection is a women's fashion shop from Turkey. Find us in Mikocheni kwa Nyerere and Mwenge TRA, Dar es Salaam. We deliver in Dar es Salaam and nearby areas — outside Dar es Salaam, ask on WhatsApp.", callUs: 'Call us:', footerNote: 'Shop online • Pay with M-Pesa • Delivery in Dar es Salaam', shop: '🛍️ Shop', myCart: 'My cart', cartSub: 'Your items are saved here. Type your area — the delivery price appears by itself. The order goes to WhatsApp, then you pay with M-Pesa.', cartEmptyTitle: 'Your cart is empty', cartEmptySub: 'Choose an item you love and add it to the cart.', total: 'Total', yourDetails: 'Your details', fName: 'Your name', fPhone: 'Phone number (WhatsApp)', fTown: 'Your town / area', fTownPh: 'E.g. Masaki, Mikocheni, Kariakoo…', fArea: 'Full delivery address', fAreaPh: 'E.g. Mikocheni, Rose Garden Road — house number, gate…', sendWa: 'Send order on WhatsApp', payMpesa: 'Pay with M-Pesa', mpesaScan: 'Scan this QR or type the number — it works from all networks and banks.', mpesaNote: 'Pay from all networks and banks — not Vodacom only.', iPaid: 'I have paid — Confirm on WhatsApp', backShop: 'Back to shop', addCart: 'Add to cart', share: 'Share', ownerTitle: 'Owner area', ownerSub: 'See all products here. To add a new product, tap "Add product" — photo, name and price only.', tabProducts: 'Products', tabSettings: 'Settings',  openSheet: 'Open Google Sheet', sheetNote: 'Change products in the Google Sheet — add, delete or change prices, sizes and stock. When you finish, the shop updates itself after a few minutes.', tiktokNote: 'The TikTok LIVE link is set in the Google Sheet — on the "Settings" tab, write the link on the tiktokUrl row.', watchVideo: 'Watch video', save: 'Save', securityTitle: 'Security', changePin: 'Change PIN', regFinger: 'Turn on fingerprint / face', changeWord: 'Change secret word',  accountTitle: 'My account', accountSub: 'Your account and cart live only on this phone — there is no account on a server. Or keep shopping as a guest.', saveAccount: 'Save account', logout: 'Log out', installTitle: 'Put the app on your phone', useFinger: 'Use fingerprint / face',
  all: 'All', women: 'Women', men: 'Men', children: 'Children', shoes: 'Shoes', allSizes: 'All sizes', askWa: 'Price: ask on WhatsApp', askShop: 'Size: ask in the shop', sizesLabel: 'Sizes', added: 'Added to cart ✓', chooseSize: 'Choose a size first', needName: 'Write your name', needPhone: 'Write your phone number', needTown: 'Write your town / area', needAddress: 'Write the full delivery address', needSize: 'Choose the product size', orderSent: 'Order sent on WhatsApp ✓ — now wait for the total from Angel Collection.', paidOk: 'Thank you! Angel Collection will confirm your payment on WhatsApp.', copied: 'Copied ✓',  pinWrong: 'Wrong PIN — try again', locked: 'Locked for ', fingerOk: 'Fingerprint turned on ✓', fingerFail: 'Fingerprint did not work — use your PIN', enterPin: 'Enter your 6-digit PIN', noStock: 'Out of stock', priceNoteAsk: 'Some items have no price here — ask on WhatsApp. Angel Collection will reply with the final total (dress + delivery).', accountSaved: 'Account saved ✓', loggedOut: 'Logged out', productSaved: 'Product saved ✓', productDeleted: 'Product deleted',  ourProducts: 'Our products', trust1: '✓ M-Pesa payment', trust2: '✓ Delivery in Dar es Salaam', trust3: '✓ Clothes from Turkey', saleFilter: '🔖 Sale',
  accountNav: 'Log in', loginSignup: 'Log in / Sign up', acctNote: 'Your account lives on your phone — only yours. If you change phones, sign up again.', myOrders: 'My orders', noOrders: 'No orders yet.', hello: 'Welcome, ', needAcct: 'Fill name, phone and a 4-digit PIN', payIntro: 'Paying is simple — just 4 steps, and you pay after you get the total.', payWaitTotal: 'Do not pay yet — wait until Angel Collection sends you the total on WhatsApp first.', payStep1t: 'Send your order on WhatsApp', payStep1s: 'Tap the green button below.', payStep2t: 'We reply with the total', payStep2s: 'Item + delivery. Delivery depends on where you live.', payStep3t: 'Pay with M-Pesa', payStep3s: 'Pay that total with the number or QR below.', payStep4t: 'Send the confirmation on WhatsApp', payStep4s: 'Send a screenshot of the payment — we confirm and send your dress.', tDress: 'Items', tDelivery: 'Delivery', tGrand: 'Total to pay', delAsk: 'Ask on WhatsApp', delFinding: 'Checking the delivery distance…', delUnknown: 'We could not find that place — delivery will be confirmed on WhatsApp.', delGpsFail: 'We could not get your location — please type your area.', useLocation: 'Use my location', findDelivery: 'Find delivery', totalNoteAsk: 'The final total will be confirmed on WhatsApp.', addProduct: 'Add product', addProductNote: 'Adding a product is simple: photo, name and price only — the rest is optional.', wizTitle: 'Add product', wizSub: 'Photo, name and price only — the rest is optional.', wizPick: 'Choose the product photos (up to 5)', wizDriveHelp: 'For the photo to show in the shop: 1. Open Google Drive, upload this photo. 2. Tap ⋮ on the photo → Share → Copy link. 3. Paste the link below. (The photo above is just a preview — the link is what the shop uses.)', wizLink: 'Photo link (from Google Drive)', wizName: 'Product name *', wizPrice: 'Price (TZS) — leave empty and the shop says "ask on WhatsApp"', wizOptional: 'These below are optional — leave them empty and the shop uses the usual defaults.', wizCat: 'Category', wizSizes: 'Sizes (e.g. 44,46,48 or S,M,L)', wizSale: 'Sale price (TZS) — optional', wizDesc: 'Short description — optional', wizVideo: 'Video link — optional', wizPasteHelp: '1. Tap "Copy row". 2. Open the Google Sheet. 3. Tap the first cell of an empty row and paste. 4. Wait a few minutes — the product appears in the shop.', wizCopy: 'Copy row', next: 'Continue →', wizBadLink: 'That link is not a photo — use a link from Google Drive', wizNeedPhoto: 'Add the photo link first', wizNeedNamePrice: 'Write the product name and price', wizCopied: 'Copied ✓ — now paste it into the Sheet', orderStatusSent: 'Sent on WhatsApp ✓', orderStatusPaid: 'Paid ✓', pricedItems: 'Priced items', unpricedItems: 'Unpriced items', delOut: 'That place is outside Dar es Salaam — delivery will be confirmed on WhatsApp.', delBare: 'Type a full address — e.g. street and area (Masaki, Mikocheni, Kariakoo).', yourSpot: 'Your location', delFound: 'Found: {name} — {km} km • delivery {fee}', paidNeedOrder: 'Send the order first, then confirm payment.', paidNeedCode: 'Enter the M-Pesa transaction code and the amount you paid.', txnCode: 'Transaction code (M-Pesa)', amountPaid: 'Amount you paid (TZS)', paidTitle: 'Have you paid? Confirm here', clearCart: 'Clear cart', cartCleared: 'Cart cleared', noSizeAsk: 'Ask in the shop — this item has no size yet', contactLineLabel: 'Need help? Call', missingFields: 'Please fill in: ', fNameShort: 'name', fPhoneShort: 'phone', fTownShort: 'town', fAreaShort: 'address', ownerWelcome: 'Welcome — this is where you run your shop.', ownerProductsTitle: 'Your products', ownerSettingsTitle: 'Settings', tiktokLabel: 'TikTok LIVE link', tiktokHelp: 'When customers tap "Watch LIVE on TikTok" in the shop, they go to your live.', ownerLock: 'Lock — leave this area', editProduct: 'Edit', deleteProduct: 'Delete', confirmDelete: 'Are you sure you want to delete "{name}"? This cannot be undone.', yesDelete: 'Yes, delete', cancel: 'Cancel', formTitleAdd: 'Add product', formTitleEdit: 'Edit product', saveProduct: 'Save product ✓', saving: 'Saving…', needBackend: 'Photo upload is still being set up — Collin is finishing it, please try again soon.', photoHint: 'Pick up to 5 photos from your phone — the first is the cover in the shop, the others are extra angles. Photos upload themselves, no link and no copying.', galleryBtn: '🖼️ Choose photos from Gallery', galleryHint: 'After you tap, your phone will ask where to get the photo — tap Gallery (Android) or Photos (iPhone). Don\'t tap Files or Camera.', photoRequired: 'Choose a product photo or video first', photosCount: '{n} photos', photoCover: 'Cover', tooManyPhotos: 'Only 5 photos per product — choose fewer', photosTooBig: 'The photos are too big together (over 20 MB)', wizPickVideo: 'Choose a video (optional, up to 2 minutes)', videoHint: 'The video uploads itself to the shop, like the photo — up to 2 minutes, up to 20 MB.', videoTooLong: 'Video is longer than 2 minutes — choose a shorter one', videoTooBig: 'Video is bigger than 20 MB — choose a smaller one', nameRequired: 'Write the product name', saveFailed: 'Not saved — check your connection and try again.', tiktokSaved: 'TikTok link saved ✓', lockedOut: 'You have left the owner area', loading: 'Loading…', newBadge: 'New', wizStock: 'Stock available (optional)', orderPrepared: 'Order prepared ✓ — send it on WhatsApp, then come back here to confirm you sent it.', orderStatusPrepared: 'Prepared — not sent yet', confirmSendQ: 'Did you send this order on WhatsApp?', confirmSendYes: 'Yes, I sent it ✓', confirmSendNo: 'Not yet', oneSize: 'One size', oneSizeCheck: 'No size needed — one size', removedNoSize: 'One item was removed from your cart — it has no size, ask in the shop.', acctPin: 'PIN (4 digits)', typesWord: 'items', totalWord: 'in total', stockLabel: 'Stock', wizStep1: '1. Photo', wizStep2: '2. Name and price', wizStep3: '3. Done', saleWord: 'Sale', wasPrice: 'was', remove: '✕ Remove', txnWord: 'Transaction', ownerBioNoteYes: 'This phone supports fingerprint / face.', ownerBioNoteNo: 'This phone does not support fingerprint here — the PIN is enough.', close: 'Close', clearSearch: 'Clear search', galPrev: 'Previous photo', galNext: 'Next photo', copyNumber: 'Copy number', confirmClearCart: 'Are you sure you want to clear the whole cart?', badPhone: 'That phone number does not look right — write it like 0713 626 943 or +1 437 992 2993', noResults: 'No products match "{q}"', noResultsSub: 'Try another word or clear the search.', delFeeNote: 'Delivery is calculated from your address — from TZS 4,000 inside Dar es Salaam.', photoWord: 'Photo', sessionExpired: 'Your session ended — type your PIN again.', signOut: 'Sign out on this phone', signedOut: 'Signed out — sign in again when you come back', pinManagedBy: 'Your PIN is changed by Collin — if you forget it, tell him.', ownerSummary: '{total} products • {noPrice} without price • {gone} gone', financeTitle: 'Money', finStockValue: 'Value of goods in the shop', finPriced: 'Priced items', finUnpriced: 'Items without a price', finGone: 'Gone', finUnits: 'Total pieces', stmtUnits: 'Total pieces', wizSizeStock: 'Quantity for each size (optional)', wizSizeStockHint: 'Write how many there are for each size. Leave blank for no limit. 0 means sold out.', wizSizeQty: 'Quantity', sizeLeft: 'left', finNote: 'This is the value of the goods listed in the shop. Money you received is on WhatsApp and M-Pesa — the shop does not see payments.', stmtTitle: 'Product Statement', stmtOpen: '📄 Download product statement (PDF)', stmtDownload: '📄 Download PDF', stmtPrintHint: 'Tap "Download PDF", then choose "Save as PDF" — the PDF will download to your phone.', stmtTotal: 'Total products', stmtValue: 'Total value', stmtEmpty: 'No products yet.', stmtToday: 'Today',  },
};

let lang = localStorage.getItem(LS.lang) || 'sw';
const t = k => (STRINGS[lang] && STRINGS[lang][k]) || STRINGS.sw[k] || k;
/* A key that is missing from the dictionaries must never reach the
   screen as a raw key ("tDress"): applyLang leaves the HTML default
   (Swahili) in place instead. */
function hasStr(k) { return (STRINGS[lang] && STRINGS[lang][k] != null) || STRINGS.sw[k] != null; }
const fmtTZS = n => 'TZS ' + Number(n).toLocaleString('en-US');
async function sha256hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3200); }
/* A toast must never outlive the thing it warned about: closing the
   add-product form clears any toast it left behind. */
function hideToast() { const el = $('#toast'); el.classList.remove('show'); clearTimeout(el._t); }
function imgFor(p) {
  if (p.image && window.AC_IMAGES && window.AC_IMAGES[p.image]) return window.AC_IMAGES[p.image];
  if (p.photoUrl) return p.photoUrl;
  return '';
}
/* One photo reference (an image key like 'gown-brown', or a Drive URL)
   -> the URL an <img> can use. */
function photoSrc(ref) {
  if (!ref) return '';
  if (window.AC_IMAGES && window.AC_IMAGES[ref]) return window.AC_IMAGES[ref];
  return /^https?:\/\//.test(ref) ? ref : '';
}
/* All photos of a product, cover first. p.photos holds the raw refs
   (cover, then the extra angles from the Sheet's "extra photo URLs"
   column). A product with one photo returns just the cover — the
   gallery controls stay hidden for it. */
function productPhotos(p) {
  if (!p) return [];
  const list = [];
  if (Array.isArray(p.photos)) p.photos.forEach(r => { const s = photoSrc(r); if (s && !list.includes(s)) list.push(s); });
  const cover = imgFor(p);
  if (cover && !list.includes(cover)) list.unshift(cover);
  return list;
}
/* A video the shop can play inline: a direct video file, or a Google
   Drive file served through the uc download link (what the upload
   backend returns). Any other link (TikTok, YouTube...) stays a link. */
function isPlayableVideo(u) {
  if (!u) return false;
  return /\.(mp4|webm|mov)(\?|#|$)/i.test(u) || /drive\.google\.com\/uc\?/i.test(u);
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- data ---------- */
let SETTINGS = { whatsapp: WA_SHOP, phones: ['0713 626 943', '0757 307 603'], instagram: '@angelcollection_tz', locations: ['Mikocheni kwa Nyerere', 'Mwenge TRA'], tiktokUrl: '', uploadUrl: '', mpesa: { number: '50612917', name: 'ANGEL COLLECTION MIKOCHENI' } };
let PRODUCTS = [];
let productsLoaded = false; /* true once a real list (Sheet or fallback) arrived — before that the grid shows "Loading…", never "0 products" */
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
/* Sizes are STRINGS, not numbers: "44" stays "44" and letters stay
   letters ("s" -> "S"), so a t-shirt with sizes "S,M,L" keeps its
   sizes instead of ending up with none. */
function normSizeToken(x) { const s = String(x == null ? '' : x).trim(); if (!s) return null; return /^[a-zA-Z]+$/.test(s) ? s.toUpperCase() : s; }
function truthy(v) { if (v === true) return true; const s = String(v == null ? '' : v).trim().toLowerCase(); return s === 'true' || s === 'yes' || s === '1'; }
/* Per-size stock: how many pieces Mum has of each size. The Sheet
   stores it in a "stock per size" column as "44:5;46:3;48:2" — one
   "size:qty" pair per size, separated by ";". A size with 0 is sold
   out; a size with no entry falls back to the product's total stock
   (the old "stock" column); a blank stock means no limit. */
function parseSizeStock(str) {
  const o = {};
  String(str || '').split(';').forEach(part => {
    const m = String(part).trim().match(/^([^:]+):\s*(\d+)\s*$/);
    if (m) o[m[1].trim()] = Number(m[2]);
  });
  return o;
}
function fmtSizeStock(o) {
  return Object.keys(o || {}).filter(k => o[k] != null && o[k] !== '').map(k => k + ':' + o[k]).join(';');
}
/* How many pieces of this size Mum has: the per-size count when she
   set one, else the product's total stock, else null (no limit). */
function sizeQty(p, size) {
  if (!p) return null;
  if (size != null && p.sizeStock && p.sizeStock[String(size)] != null) return p.sizeStock[String(size)];
  if (size == null) return totalQty(p);
  return p.stock != null ? p.stock : null;
}
/* Total pieces of this product: the sum of the per-size counts when
   she set them, else the product's total stock, else null. */
function totalQty(p) {
  if (!p) return null;
  const ss = p.sizeStock || {};
  const keys = Object.keys(ss);
  if (keys.length) return keys.reduce((a, k) => a + (Number(ss[k]) || 0), 0);
  return p.stock != null ? p.stock : null;
}
/* True when Mum set a stock and every piece is gone. */
function isSoldOut(p) {
  const t = totalQty(p);
  return t != null && t === 0;
}
/* How the stock reads in a line: the per-size counts when she set
   them ("44: 5 • 46: 3 • 48: 2"), else the total stock, else nothing. */
function stockText(p) {
  const ss = p.sizeStock || {};
  const keys = Object.keys(ss);
  if (keys.length) return keys.map(k => k + ': ' + ss[k]).join(' • ');
  if (p.stock != null) return t('stockLabel') + ': ' + p.stock;
  return '';
}
/* One size button: the size, how many pieces are left when Mum set a
   count ("44 · 5"), and a sold-out state (disabled, "44 ✕") when that
   size is gone. A size with no count set shows just the size. */
function sizeBtnHTML(p, s, selected) {
  const q = sizeQty(p, s);
  const soldOut = q === 0;
  /* The count gets the word "zimebaki"/"left" after it, so it can never
     read as one number: "46 · 3" looked like "46.3" (forty-six point
     three) and confused customers. Now it reads "46 · 3 zimebaki" —
     size 46, three left. */
  const label = q == null ? esc(s) : (soldOut ? esc(s) + ' ✕' : esc(s) + ' · ' + q + ' ' + t('sizeLeft'));
  return `<button data-size="${esc(s)}" class="${selected ? 'on' : ''}${soldOut ? ' soldout' : ''}"${soldOut ? ' disabled' : ''}>${label}</button>`;
}
/* A product can be ordered when it has sizes to choose from, or when
   it is a one-size product (belts, socks — no size is normal there).
   A dress with no sizes and no one-size flag cannot be ordered, and
   neither can one whose stock has run out. A size with 0 pieces is
   sold out and cannot be picked, but the dress stays orderable while
   any other size still has pieces. */
function canOrder(p) {
  if (!p) return false;
  if (p.oneSize) return totalQty(p) !== 0;
  if (!((p.sizes || []).length > 0)) return false;
  return (p.sizes || []).some(s => sizeQty(p, s) !== 0);
}
function normalizeProduct(p) {
  if (!p) return p;
  p.sizes = (p.sizes || []).map(normSizeToken).filter(Boolean);
  if (Array.isArray(p.photos)) p.photos = p.photos.map(x => String(x || '').trim()).filter(Boolean);
  p.oneSize = !!p.oneSize;
  p.category = String(p.category || 'Women').trim().toLowerCase();
  return p;
}
function parseSheetProducts(rows) {
  return rows.filter(r => r['name']).map(r => {
    const photo = String(r['photo'] || r['photo url'] || '').trim();
    const isKey = !!(photo && window.AC_IMAGES && window.AC_IMAGES[photo]);
    /* Extra angles live in the "extra photo URLs" column (comma
       separated). Cover first, then the extras, no duplicates. */
    const extras = String(r['extra photo urls'] || '').split(',').map(s => s.trim()).filter(Boolean);
    const photos = [];
    if (photo) photos.push(photo);
    extras.forEach(u => { if (!photos.includes(u)) photos.push(u); });
    return {
      id: String(r['id'] || '').trim() || ('p' + Math.random().toString(36).slice(2)),
      image: isKey ? photo : undefined,
      photoUrl: (!isKey && /^https?:\/\//.test(photo)) ? photo : undefined,
      photos: photos.length ? photos : undefined,
      name: r['name'],
      category: String(r['category'] || 'women').toLowerCase(),
      price: numOrNull(r['price (tzs)']),
      sizes: String(r['sizes'] || '').split(',').map(normSizeToken).filter(Boolean),
      stock: numOrNull(r['stock']),
      sizeStock: parseSizeStock(r['stock per size']),
      videoUrl: String(r['video url'] || '').trim() || undefined,
      salePrice: numOrNull(r['sale price']),
      discountPct: numOrNull(r['discount %']),
      isNew: r['mpya'] === true || String(r['mpya']).toLowerCase() === 'true',
      oneSize: truthy(r['one size']),
      desc: r['description'] || '',
      descEn: r['description (en)'] || '',
      sizeNote: r['size note'] || ''
    };
  });
}
/* Fingerprint of a product list: every field the shop shows or uses.
   Compared after each background fetch — the grid only re-renders when
   something actually changed, so a quiet check never disturbs the page. */
let lastProductsSig = '';
function productsSig(list) {
  return JSON.stringify((list || []).map(p => [p.id, p.name, p.category, p.price, p.salePrice, p.discountPct, (p.sizes || []).join(','), p.stock, fmtSizeStock(p.sizeStock), p.isNew, p.oneSize, p.image, p.photoUrl, (p.photos || []).join('|'), p.videoUrl, p.desc, p.descEn, p.sizeNote]));
}
/* The last good product data this phone saw, saved so the shop still
   works offline with FRESH products — not just the old products.json
   snapshot from when the shop was built. Every successful Sheet fetch
   refreshes it; offline, the shop reads it back instead of the stale
   snapshot. */
const LS_PRODUCTS = 'ac_products_cache';
function saveProductsCache(list, settings) {
  try { localStorage.setItem(LS_PRODUCTS, JSON.stringify({ t: Date.now(), products: list, settings: settings || null })); } catch (e) { /* storage full */ }
}
function readProductsCache() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_PRODUCTS) || 'null');
    if (c && Array.isArray(c.products) && c.products.length) return c;
  } catch (e) { /* ignore */ }
  return null;
}
/* Fetch the newest product data (Sheet first, this phone's last good
   copy second, products.json fallback last — the same source as the
   first load) without touching the page. Returns
   { products, settings } or null when nothing usable came back. */
async function fetchProductData() {
  let fromSheet = false, list = null, settings = null;
  try {
    const l = parseSheetProducts(gvizRows(await fetchGviz(GVIZ_PRODUCTS)));
    if (l.length) { list = l.map(normalizeProduct); fromSheet = true; }
    try {
      const srows = gvizRows(await fetchGviz(GVIZ_SETTINGS));
      settings = {};
      srows.forEach(r => {
      const k = String(r['key'] || '').trim();
      if (k === 'tiktokUrl' && r['value']) settings.tiktokUrl = String(r['value']).trim();
      if (k === 'uploadUrl' && r['value']) settings.uploadUrl = String(r['value']).trim();
    });
    } catch (e) { /* settings tab optional */ }
  } catch (e) { /* Sheet unreadable: fall back to the phone's last good copy */ }
  if (fromSheet) {
    /* Online and fresh — save it so this phone can use it offline. */
    saveProductsCache(list, settings);
  }
  if (!fromSheet) {
    /* Offline (or the Sheet is down): use the last good copy this
       phone saved — it is fresher than the built-in snapshot. */
    const cached = readProductsCache();
    if (cached) {
      list = cached.products.map(normalizeProduct);
      if (cached.settings) settings = Object.assign(settings || {}, cached.settings);
      fromSheet = true;
    }
  }
  if (!fromSheet) {
    try {
      const res = await fetch('products.json', { cache: 'no-store' });
      const data = await res.json();
      if (data.settings) settings = Object.assign(settings || {}, data.settings);
      if (Array.isArray(data.products)) { list = data.products.map(normalizeProduct); fromSheet = true; }
    } catch (e) { /* offline / file open: grid stays empty */ }
  }
  return fromSheet ? { products: list, settings: settings } : null;
}
async function loadProducts() {
  const data = await fetchProductData();
  if (data) {
    PRODUCTS = data.products;
    if (data.settings) SETTINGS = Object.assign(SETTINGS, data.settings);
    lastProductsSig = productsSig(PRODUCTS);
  }
  productsLoaded = true;
  purgeUnorderableCart();
  applyTikTok();
  renderChips();
  renderProducts();
  renderOwnerList();
  loadDeliverySettings();
}
/* Silent background refresh: every few minutes, re-read the products
   and refresh the grid only if something actually changed. Nothing
   visible happens otherwise — no toast, no banner, no reload. It only
   runs when it is safe — the same gate as a safe reload (no drawer,
   modal or form open, no field focused, owner page not open) — checked
   once before the fetch and again after it, so nobody who opened a
   dialog or started typing mid-fetch gets interrupted. If it is not
   safe, it simply waits for the next check. */
async function silentProductRefresh() {
  if (document.hidden || !productsLoaded) return;
  /* A code update (a new shop version) is checked on the same
     30-second beat as the products, so an installed app picks up a
     new build on its own — no close, no reinstall, no tap. Checking
     is harmless even while a dialog is open; the reload below only
     happens when it is safe. If a new worker is already waiting,
     reload now if it is safe. */
  checkForUpdate();
  maybeReloadForUpdate();
  if (!updateSafeToReload()) return;
  let data;
  try { data = await fetchProductData(); } catch (e) { return; }
  if (!data || !data.products) return;
  const sig = productsSig(data.products);
  if (sig === lastProductsSig) return;
  if (!updateSafeToReload()) return;
  const oldSel = new Map(PRODUCTS.map(p => [p.id, p._selSize]));
  PRODUCTS = data.products;
  PRODUCTS.forEach(p => { const s = oldSel.get(p.id); if (s != null && (p.sizes || []).includes(s)) p._selSize = s; });
  if (data.settings) SETTINGS = Object.assign(SETTINGS, data.settings);
  lastProductsSig = sig;
  purgeUnorderableCart();
  applyTikTok();
  renderChips();
  renderProducts();
  renderOwnerList();
  loadDeliverySettings();
}
setInterval(silentProductRefresh, 30 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) silentProductRefresh(); });
function applyTikTok() {
  const s = effSettings();
  const btn = $('#tiktokBtn');
  if (s.tiktokUrl) { btn.href = s.tiktokUrl; btn.classList.add('show'); } else { btn.classList.remove('show'); }
}
/* Old cart entries for a product that cannot be ordered (no sizes,
   no one-size flag — e.g. the burgundy dress) must never reach an
   order. Remove them once, with a short note, the first time a real
   product list is loaded. Never purge on an empty/failed load, or a
   failed Sheet read would wipe a good cart. */
function purgeUnorderableCart() {
  if (!PRODUCTS.length) return;
  const cart = getCart();
  const kept = [], removed = [];
  cart.forEach(i => {
    const p = PRODUCTS.find(x => x.id === i.id);
    if (p && canOrder(p)) kept.push(i); else removed.push(i);
  });
  if (removed.length) { setCart(kept); toast(t('removedNoSize')); }
}

/* ---------- language ---------- */
function applyLang() {
  document.documentElement.lang = lang;
  localStorage.setItem(LS.lang, lang);
  $('#langToggle').textContent = lang === 'sw' ? 'EN' : 'SW';
  $$('[data-i18n]').forEach(el => { const k = el.dataset.i18n; if (hasStr(k)) el.textContent = t(k); });
  $$('[data-i18n-ph]').forEach(el => { const k = el.dataset.i18nPh; if (hasStr(k)) el.placeholder = t(k); });
  $$('[data-i18n-aria]').forEach(el => { const k = el.dataset.i18nAria; if (hasStr(k)) el.setAttribute('aria-label', t(k)); });
  renderChips(); renderProducts(); renderCart(); updateAccountBtn();
  /* Dynamic content must follow the language too: the owner list rows
     and the open product dialog are built by code, not by data-i18n,
     so re-render them on every language change. */
  renderOwnerList(); refreshModalText(); updateBioNote(); updateSearchClear(); pinToolbar();
}
$('#langToggle').addEventListener('click', () => { lang = lang === 'sw' ? 'en' : 'sw'; applyLang(); });

/* ---------- shop: filters + grid ---------- */
let catFilter = 'all', sizeFilter = 'all', searchQ = '';
/* Size chips come from the products themselves — numbered sizes first
   (ascending), then letter sizes (XS, S, M, L, XL, XXL…) — so a new
   size the owner adds (S, M, L, …) gets its own chip automatically. */
const LETTER_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'XXXXL'];
function visibleSizes() {
  const seen = [];
  PRODUCTS.forEach(p => (p.sizes || []).forEach(s => { if (!seen.includes(s)) seen.push(s); }));
  const nums = seen.filter(s => /^\d+$/.test(s)).map(Number).sort((a, b) => a - b).map(String);
  const letters = seen.filter(s => !/^\d+$/.test(s));
  letters.sort((a, b) => {
    const ia = LETTER_ORDER.indexOf(a.toUpperCase()), ib = LETTER_ORDER.indexOf(b.toUpperCase());
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
  return ['all', ...nums, ...letters];
}
/* A category is whatever the owner types — 'Belts', 'Bags', 'Hijabs',
   anything. Known categories show their translated name; a new one
   shows as typed (first letter capitalised). */
function catLabel(c) { const v = t(c); return v === c ? c.charAt(0).toUpperCase() + c.slice(1) : v; }
const CAT_ORDER = ['women', 'men', 'children', 'shoes'];
function visibleCats() {
  /* Hide empty categories: the shop must not advertise products it does
     not have. 'all' always shows; a category shows only once it has at
     least one product. The four usual ones keep their order; any new
     category the owner typed follows in first-seen order. */
  const cats = PRODUCTS.map(p => p.category).filter((v, i, a) => v && a.indexOf(v) === i);
  const known = cats.filter(c => CAT_ORDER.includes(c)).sort((a, b) => CAT_ORDER.indexOf(a) - CAT_ORDER.indexOf(b));
  const extra = cats.filter(c => !CAT_ORDER.includes(c));
  return ['all', ...known, ...extra];
}
/* The "coming soon" line under the title must be TRUE: it names only
   the categories that have NO products yet. The category chips already
   hide empty categories; this line does the same for the words. When
   Mum adds men's clothes, "men" drops out of the line; when all three
   have products, the line disappears and only the base sentence shows.
   It runs inside renderChips, so it updates whenever the products or
   the language change — including on the 30-second self-refresh. */
const COMING_SOON = [['men', 'soonMen'], ['children', 'soonChildren'], ['shoes', 'soonShoes']];
function renderHeroSub() {
  const el = document.querySelector('[data-i18n="heroBase"]');
  if (!el) return;
  const have = new Set(PRODUCTS.map(p => p.category));
  const missing = COMING_SOON.filter(([c]) => !have.has(c)).map(([, k]) => t(k));
  let text = t('heroBase');
  if (missing.length) {
    const list = missing.length === 1 ? missing[0]
      : missing.length === 2 ? missing[0] + ' ' + t('andWord') + ' ' + missing[1]
      : missing.slice(0, -1).join(', ') + ' ' + t('andWord') + ' ' + missing[missing.length - 1];
    text += ' — ' + list + ' ' + t('soonSuffix') + '.';
  }
  el.textContent = text;
}
function renderChips() {
  renderHeroSub();
  if (!visibleCats().includes(catFilter)) catFilter = 'all';
  $('#catChips').innerHTML = visibleCats().map(c => `<button class="chip${catFilter === c ? ' on' : ''}" data-cat="${esc(c)}">${c === 'all' ? t('all') : catLabel(c)}</button>`).join('') + (hasSale(PRODUCTS) ? `<button class="chip sale${saleOnly ? ' on' : ''}" data-sale="1">${t('saleFilter')}</button>` : '');
  $('#sizeChips').innerHTML = visibleSizes().map(s => `<button class="chip size${sizeFilter === s ? ' on' : ''}" data-size="${esc(s)}">${s === 'all' ? t('allSizes') : 'Size ' + esc(s)}</button>`).join('');
  $$('#catChips .chip').forEach(b => b.addEventListener('click', () => { catFilter = b.dataset.cat; renderChips(); renderProducts(); }));
  const saleBtn = $('#catChips [data-sale]');
  if (saleBtn) saleBtn.addEventListener('click', () => { saleOnly = !saleOnly; renderChips(); renderProducts(); });
  $$('#sizeChips .chip').forEach(b => b.addEventListener('click', () => { sizeFilter = b.dataset.size === 'all' ? 'all' : b.dataset.size; renderChips(); renderProducts(); }));
}
function sizeText(p) {
  if (p.oneSize) return t('oneSize');
  if (p.sizes && p.sizes.length) return t('sizesLabel') + ': ' + p.sizes.join(', ');
  /* "Uliza dukani" is a stored Swahili note — show its translation in
     English mode; any other note the owner typed shows as typed. */
  if (p.sizeNote) return p.sizeNote === 'Uliza dukani' ? t('askShop') : p.sizeNote;
  return t('askShop');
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
/* Search synonyms: customers type standard Swahili ("nyeusi" for
   black, "nyeupe" for white) but the catalogue data uses "jeusi" /
   "jeupe". Map the query and the searchable text the same way, so both
   spellings find the same dresses. There is no minimum length — even
   one letter filters (it just often matches everything). */
const SEARCH_SYNONYMS = [['nyeusi', 'jeusi'], ['nyeupe', 'jeupe']];
function normSearch(s) {
  let x = ' ' + String(s || '').toLowerCase() + ' ';
  SEARCH_SYNONYMS.forEach(([a, b]) => { x = x.split(' ' + a + ' ').join(' ' + b + ' '); });
  return x.trim();
}
function filteredProducts() {
  const q = normSearch(searchQ);
  return PRODUCTS.filter(p => {
    if (catFilter !== 'all' && p.category !== catFilter) return false;
    if (saleOnly && !saleInfo(p)) return false;
    if (sizeFilter !== 'all' && !(p.sizes || []).includes(sizeFilter)) return false;
    if (q && !normSearch(p.name + ' ' + (p.desc || '') + ' ' + (p.descEn || '')).includes(q)) return false;
    return true;
  });
}
function renderProducts() {
  const grid = $('#productGrid');
  /* Before the first list arrives, show a loading state — never "0
     products", and never an empty grid that only fills after scrolling. */
  if (!productsLoaded) {
    $('#emptyCat').classList.add('hidden');
    $('#productCount').textContent = t('loading');
    grid.innerHTML = '<p class="loading-note">' + esc(t('loading')) + '</p>';
    return;
  }
  const list = filteredProducts();
  /* An empty result shows a message, never a blank grid: a search that
     matches nothing says so (with the word searched for), and an empty
     category says the shop has nothing there yet. */
  const emptyEl = $('#emptyCat');
  emptyEl.classList.toggle('hidden', list.length !== 0);
  if (list.length === 0) {
    const b = emptyEl.querySelector('b'), s = emptyEl.querySelector('span');
    if (searchQ.trim()) { b.textContent = t('noResults').replace('{q}', searchQ.trim()); s.textContent = t('noResultsSub'); }
    else { b.textContent = t('emptyTitle'); s.textContent = t('emptySub'); }
  }
  $('#productCount').textContent = list.length + (lang === 'sw' ? ' bidhaa' : ' products');
  grid.innerHTML = list.map(p => {
    const s = saleInfo(p);
    const photo = imgFor(p);
    const media = photo ? `<img src="${esc(photo)}" alt="${esc(p.name)}" loading="lazy">`
      : (p.videoUrl && isPlayableVideo(p.videoUrl) ? `<video src="${p.videoUrl}" muted playsinline preload="metadata"></video>`
      : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--gold);font-family:var(--font-display);font-size:20px">Angel Collection</div>`);
    return `<article class="card" data-id="${esc(p.id)}">
    <div class="card-img">${media}${p.isNew ? `<span class="badge-new">${esc(t('newBadge'))}</span>` : ''}${s ? `<span class="badge-sale">-${s.pct}%</span>` : ''}${p.videoUrl ? `<span class="badge-video">▶ Video</span>` : ''}</div>
    <div class="card-body">
      <h3>${esc(p.name)}</h3>
      <p class="card-sizes">${esc(sizeText(p))}</p>
      <p class="card-price">${priceText(p)}</p>
    </div></article>`;
  }).join('');
  $$('.card', grid).forEach(card => {
    const p = PRODUCTS.find(x => x.id === card.dataset.id);
    if (!p) return;
    /* The card is short — photo, name, sizes, price — and tapping it
       anywhere opens the dress, where she picks a size (with the
       "zimebaki" counts) and adds it to the basket. */
    card.addEventListener('click', () => openProduct(p));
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
function updateSearchClear() { const b = $('#searchClear'); if (b) b.classList.toggle('hidden', !searchQ.trim()); }
/* The header height changes with the screen (the logo wraps on narrow
   phones), so the sticky search bar must sit exactly below it — never
   a hardcoded number. Measure on load, on resize, and on every
   language change (the button labels change width). */
function pinToolbar() {
  const h = document.querySelector('header');
  const tb = document.querySelector('.toolbar');
  if (h && tb) tb.style.top = h.offsetHeight + 'px';
}
window.addEventListener('load', pinToolbar);
window.addEventListener('resize', pinToolbar);
$('#searchInput').addEventListener('input', e => { searchQ = e.target.value; updateSearchClear(); renderProducts(); });
$('#searchClear').addEventListener('click', () => { searchQ = ''; $('#searchInput').value = ''; updateSearchClear(); renderProducts(); $('#searchInput').focus(); });
$('#shopNowBtn').addEventListener('click', () => { document.querySelector('.toolbar').scrollIntoView({ behavior: 'smooth' }); });
$('#navShop').addEventListener('click', () => { closeAll(); window.scrollTo({ top: 0, behavior: 'smooth' }); });

/* ---------- drawers ---------- */
/* Back button: opening a drawer pushes one history state, so Android
   Back closes the open panel instead of leaving the shop. Closing
   with ✕ / overlay / Escape consumes that state (history.back).
   The popstate handler only closes a drawer that is actually open;
   a state left by our own history.back() is ignored via the flag. */
let openDrawerEl = null, drawerStatePushed = false, suppressNextPop = false, lastFocusEl = null;
function openDrawer(el) {
  closeAll({ keepHistory: true });
  lastFocusEl = document.activeElement;
  el.classList.add('open'); $('#overlay').classList.add('open'); openDrawerEl = el;
  el.focus({ preventScroll: true });
  if (!drawerStatePushed) { try { history.pushState({ acDrawer: 1 }, ''); drawerStatePushed = true; } catch (e) { /* ignore */ } }
}
function closeAll(opts) {
  const wasOpen = !!openDrawerEl;
  $$('.drawer').forEach(d => d.classList.remove('open')); $('#overlay').classList.remove('open'); openDrawerEl = null;
  if (lastFocusEl && lastFocusEl.focus && document.contains(lastFocusEl)) { try { lastFocusEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  lastFocusEl = null;
  if (wasOpen && drawerStatePushed && !(opts && opts.keepHistory)) {
    drawerStatePushed = false; suppressNextPop = true;
    try { history.back(); } catch (e) { /* ignore */ }
  }
}
window.addEventListener('popstate', () => {
  if (suppressNextPop) { suppressNextPop = false; return; }
  if (openDrawerEl) { drawerStatePushed = false; closeAll({ keepHistory: true }); }
});
$('#overlay').addEventListener('click', closeAll);
$$('[data-close]').forEach(b => b.addEventListener('click', closeAll));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });

/* ---------- product modal ---------- */
let modalProduct = null, modalSize = null, modalPhotoIdx = 0;
/* Show one photo of the open product in the gallery: the counter,
   dots and arrows only appear when the product has more than one
   photo — a single photo looks exactly as it did before. */
function showModalPhoto() {
  const p = modalProduct;
  if (!p) return;
  const photos = productPhotos(p);
  if (!photos.length) { $('#pmImg').removeAttribute('src'); $('#pmImg').closest('.pmodal-img').style.display = 'none'; return; }
  modalPhotoIdx = Math.max(0, Math.min(modalPhotoIdx, photos.length - 1));
  $('#pmImg').src = photos[modalPhotoIdx];
  $('#pmImg').alt = p.name;
  $('#pmImg').closest('.pmodal-img').style.display = '';
  const multi = photos.length > 1;
  $('#pmGalCount').classList.toggle('hidden', !multi);
  $('#pmGalPrev').classList.toggle('hidden', !multi);
  $('#pmGalNext').classList.toggle('hidden', !multi);
  $('#pmGalDots').classList.toggle('hidden', !multi);
  if (multi) {
    $('#pmGalCount').textContent = (modalPhotoIdx + 1) + ' / ' + photos.length;
    $('#pmGalDots').innerHTML = photos.map((_, i) => `<button type="button" data-i="${i}" class="${i === modalPhotoIdx ? 'on' : ''}" aria-label="${t('photoWord')} ${i + 1}"></button>`).join('');
    $$('#pmGalDots button').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); modalPhotoIdx = Number(b.dataset.i); showModalPhoto(); }));
  }
}
function galStep(d) {
  const photos = modalProduct ? productPhotos(modalProduct) : [];
  if (photos.length < 2) return;
  modalPhotoIdx = (modalPhotoIdx + d + photos.length) % photos.length;
  showModalPhoto();
}
/* Re-apply the current language to the open product dialog — its text
   is set by code when it opens, so a language change while it is open
   would otherwise leave it in the old language. */
function refreshModalText() {
  if (!modalProduct) return;
  const p = modalProduct;
  $('#pmSizes').textContent = sizeText(p);
  $('#pmPrice').innerHTML = priceText(p);
  $('#pmDesc').textContent = descOf(p);
  const b = $('#pmAdd');
  b.disabled = !canOrder(p);
  b.textContent = canOrder(p) ? t('addCart') : (p.stock != null && p.stock <= 0 ? t('noStock') : t('askShop'));
  $('#pmShare').textContent = '↗ ' + t('share');
}
function openProduct(p) {
  /* No size is ever pre-chosen for the customer: use the size she
     already picked on the card, or the size she filtered for — otherwise
     nothing is selected and "Weka kikapuni" asks her to choose. */
  modalProduct = p; modalSize = (p._selSize != null ? p._selSize : ((sizeFilter !== 'all' && (p.sizes || []).includes(sizeFilter)) ? sizeFilter : null));
  modalPhotoIdx = 0;
  showModalPhoto();
  $('#pmName').textContent = p.name;
  refreshModalText();
  const pv = $('#pmVideo'), pvp = $('#pmVideoPlayer');
  if (p.videoUrl && isPlayableVideo(p.videoUrl)) { pvp.src = p.videoUrl; pvp.classList.remove('hidden'); pv.classList.add('hidden'); }
  else if (p.videoUrl) { pvp.removeAttribute('src'); pvp.classList.add('hidden'); pv.href = p.videoUrl; pv.classList.remove('hidden'); }
  else { pvp.removeAttribute('src'); pvp.classList.add('hidden'); pv.classList.add('hidden'); }
  const sp = $('#pmSizePick');
  sp.innerHTML = (p.sizes && p.sizes.length) ? p.sizes.map(s => sizeBtnHTML(p, s, modalSize === s)).join('') : '';
  $$('button', sp).forEach(b => b.addEventListener('click', () => { modalSize = b.dataset.size; p._selSize = modalSize; $$('button', sp).forEach(x => x.classList.toggle('on', x === b)); }));
  openDrawer($('#productModal'));
}
$('#pmAdd').addEventListener('click', () => { if ($('#pmAdd').disabled) return; if (modalProduct) addToCart(modalProduct, modalSize); });
$('#pmShare').addEventListener('click', async () => {
  if (!modalProduct) return;
  const p = modalProduct;
  const price = effPrice(p) ? fmtTZS(effPrice(p)) : t('askWa');
  const text = p.name + ' — ' + price + ' • Angel Collection, Dar es Salaam\nhttps://angelcollection.github.io/';
  if (navigator.share) {
    try { await navigator.share({ title: 'Angel Collection', text }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; /* user closed the sheet: do nothing */ }
  }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
});
$('#pmGalPrev').addEventListener('click', e => { e.stopPropagation(); galStep(-1); });
$('#pmGalNext').addEventListener('click', e => { e.stopPropagation(); galStep(1); });
/* Swipe left/right through the photos (touch). A short drag is a tap,
   not a swipe — it must not change the photo. */
let galTouchX = null;
const galBox = document.querySelector('.pmodal-img');
if (galBox) {
  galBox.addEventListener('touchstart', e => { galTouchX = e.changedTouches[0].clientX; }, { passive: true });
  galBox.addEventListener('touchend', e => {
    if (galTouchX == null) return;
    const dx = e.changedTouches[0].clientX - galTouchX;
    galTouchX = null;
    if (Math.abs(dx) < 40) return;
    galStep(dx < 0 ? 1 : -1);
  }, { passive: true });
}

/* ---------- cart (per customer) ---------- */
function normPhone(p) {
  const raw = String(p || '').trim();
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('255')) return '0' + d.slice(3);
  /* International: keep the + country code (E.164), so +1 437... and
     1437... are the same account. A plain 10-digit number stays as is. */
  if (raw.charAt(0) === '+' && d.length >= 7 && d.length <= 15) return '+' + d;
  if (d.length === 11 && d.charAt(0) === '1') return '+' + d;
  return d;
}
/* A real phone number. Tanzanian mobile first (the shop's customers):
   10 digits starting with 0 (0713...), 9 digits starting with 6/7,
   or 12 digits starting with 255. But customers and family abroad
   also use the shop, so an international number counts too: a +
   country-code number (7–15 digits), an 11-digit number starting
   with 1 (+1...), or a 10-digit number (area code + number, as in
   North America). Anything else ("abc", too short) is not a number. */
function isValidPhone(p) {
  const raw = String(p || '').trim();
  const d = raw.replace(/\D/g, '');
  if ((d.length === 10 && d.charAt(0) === '0') || (d.length === 9 && /^[67]/.test(d)) || (d.length === 12 && d.startsWith('255'))) return true;
  if (raw.charAt(0) === '+' && d.length >= 7 && d.length <= 15) return true;
  if (d.length === 11 && d.charAt(0) === '1') return true;
  if (d.length === 10 && /^[2-9]/.test(d)) return true;
  return false;
}
function loadAccounts() { try { return JSON.parse(localStorage.getItem(LS.accts) || '{}'); } catch (e) { return {}; } }
function saveAccounts(a) { localStorage.setItem(LS.accts, JSON.stringify(a)); }
function sessionPhone() { return localStorage.getItem(LS.session) || ''; }
function sessionAccount() { const p = sessionPhone(); if (!p) return null; return loadAccounts()[p] || null; }
/* ONE cart per phone: logging in or out never touches the cart, and the
   header badge always equals what the cart drawer shows. (Accounts still
   own their orders; the cart belongs to the phone.) */
const CART_KEY = 'ac_cart_device', ORDERS_KEY = 'ac_orders_device';
function cartKey() { return CART_KEY; }
function getCart() { try { return JSON.parse(localStorage.getItem(cartKey()) || '[]'); } catch (e) { return []; } }
function setCart(c) { localStorage.setItem(cartKey(), JSON.stringify(c)); updateCartBadge(); }
function cartCount() { return getCart().reduce((n, i) => n + i.qty, 0); }
function updateCartBadge() { const n = cartCount(); $('#cartCount').textContent = n; $('#navCartCount').textContent = n; }
function addToCart(p, size) {
  /* A product with no sizes and no one-size flag cannot be ordered —
     the order would arrive with no size, and Mum would have to chase
     the customer. A one-size product needs no size choice at all. */
  if (!canOrder(p)) { toast(t('noSizeAsk')); return; }
  if (size == null && !p.oneSize) { toast(t('chooseSize')); return; }
  const cart = getCart();
  const key = p.id + '|' + (size == null ? '' : size);
  /* Stock is a real limit when the owner set one: never add more of a
     size than she has. A blank stock cell means "no limit set" — the
     product stays orderable, exactly as before. The limit is per size:
     a dress with 5 of size 44 and 2 of size 48 lets you add 5 of 44
     and 2 of 48, not 5 of each. */
  const limit = sizeQty(p, size);
  if (limit != null) {
    const inCart = cart.filter(i => (i.id + '|' + (i.size == null ? '' : i.size)) === key).reduce((n, i) => n + i.qty, 0);
    if (inCart >= limit) { toast(t('noStock')); return; }
  }
  const found = cart.find(i => (i.id + '|' + (i.size == null ? '' : i.size)) === key);
  if (found) found.qty++; else cart.push({ id: p.id, size: size == null ? null : size, qty: 1 });
  setCart(cart);
  /* The basket gives a little jump when a dress lands in it — the shop feels alive. */
  ['#cartBtn', '#navCart'].forEach(sel => { const b = $(sel); if (!b) return; b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); });
  toast(t('added'));
}
function renderCart() {
  const cart = getCart();
  const box = $('#cartItems');
  const cc = $('#cartClearConfirm'); if (cc) cc.classList.add('hidden');
  $('#cartEmpty').classList.toggle('hidden', cart.length > 0);
  $('#cartFooter').classList.toggle('hidden', cart.length === 0);
  const qi = $('#mpesaQrImg');
  if (qi && !qi.getAttribute('src')) qi.src = (window.AC_IMAGES && window.AC_IMAGES['mpesa-qr']) || '';
  box.innerHTML = cart.map((i, idx) => {
    const p = PRODUCTS.find(x => x.id === i.id);
    if (!p) return '';
    return `<div class="cart-item">
      <img src="${esc(imgFor(p))}" alt="">
      <div class="ci-info">
        <div class="ci-name">${esc(p.name)}</div>
        <div class="ci-size">${i.size != null ? 'Size ' + esc(i.size) : esc(sizeText(p))} • ${p.price ? fmtTZS(p.price) : t('askWa')}</div>
        <div class="qty"><button data-act="dec" data-idx="${idx}">−</button><span>${i.qty}</span><button data-act="inc" data-idx="${idx}">+</button></div>
        <button class="ci-remove" data-act="del" data-idx="${idx}">${t('remove')}</button>
      </div></div>`;
  }).join('');
  $$('[data-act]', box).forEach(b => b.addEventListener('click', () => {
    const c = getCart(); const i = c[Number(b.dataset.idx)]; if (!i) return;
    /* The + button must respect the same per-size stock limit as
       addToCart — without this, a customer could press + past the
       stock (ChatGPT found 4 in the basket when only 2 existed for
       size 48). A blank stock cell means "no limit set", exactly as
       in addToCart. */
    if (b.dataset.act === 'inc') {
      const p = PRODUCTS.find(x => x.id === i.id);
      const limit = p ? sizeQty(p, i.size) : null;
      if (limit != null && i.qty >= limit) { toast(t('noStock')); return; }
      i.qty++;
    }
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
  /* If the town field already holds an address but no lookup has run
     yet (restored from an earlier visit, filled by the browser), run
     one now — otherwise the delivery price never appears. */
  const tv0 = $('#coTown').value.trim();
  if (tv0.length >= 3 && delState.status === 'idle') scheduleDeliveryLookup();
  renderDelivery();
  updateCartBadge();
  validateOrderForm();
  updateConfirmSend();
}
/* Clear the whole basket — with an inline confirm (not window.confirm:
   the native popup does not reliably show on phones, and it left the
   basket stuck at 5 in a live test). Tapping "Futa kikapu" shows the
   question inside the basket; "Ndiyo, futa" empties it. */
$('#clearCartBtn').addEventListener('click', () => {
  if (!getCart().length) return;
  const box = $('#cartClearConfirm');
  box.innerHTML = `<b>${esc(t('confirmClearCart'))}</b><div class="row"><button type="button" class="btn btn-burg" id="clearYes">${t('yesDelete')}</button><button type="button" class="btn btn-ghost" id="clearNo">${t('cancel')}</button></div>`;
  box.classList.remove('hidden');
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#clearYes').addEventListener('click', () => { setCart([]); renderCart(); box.classList.add('hidden'); toast(t('cartCleared')); });
  $('#clearNo').addEventListener('click', () => box.classList.add('hidden'));
});
$('#cartBtn').addEventListener('click', () => { renderCart(); openDrawer($('#cartDrawer')); });
$('#navCart').addEventListener('click', () => { renderCart(); openDrawer($('#cartDrawer')); });

/* ---------- checkout: WhatsApp order, then M-Pesa ---------- */
let lastOrder = null;
let confirmDismissed = false; /* "Bado sijatuma" hides the confirm question until the next page load */
/* Orders recorded before this fix have no status — they were recorded
   as sent, so treat a missing status as 'sent'. Only 'prepared' is
   still waiting for the customer's confirmation. */
function lastOrderStatus() { return (lastOrder && lastOrder.status) || (lastOrder ? 'sent' : null); }
/* The "Did you send it?" question shows only for a prepared order;
   the "I have paid" section shows only after the order is confirmed
   sent. Neither shows when there is no order at all. */
function updateConfirmSend() {
  const st = lastOrderStatus();
  const cs = $('#confirmSend');
  if (cs) cs.classList.toggle('hidden', !(st === 'prepared' && !confirmDismissed));
  $('#paidStep').classList.toggle('hidden', st !== 'sent');
}
$('#waOrderBtn').addEventListener('click', () => {
  const cart = getCart();
  if (!cart.length) return;
  /* Re-check right here, at click time: the disabled state can go stale
     (a field cleared without an input event, browser autofill), and a
     stale enabled button must still never send an incomplete order. */
  validateOrderForm();
  const name0 = $('#coName').value.trim(), phone0 = $('#coPhone').value.trim();
  const town0 = $('#coTown').value.trim(), addr0 = $('#coArea').value.trim();
  if (!name0 || !phone0 || !town0 || !addr0) { toast(t('missingFields') + [!name0 ? t('fNameShort') : '', !phone0 ? t('fPhoneShort') : '', !town0 ? t('fTownShort') : '', !addr0 ? t('fAreaShort') : ''].filter(Boolean).join(', ')); return; }
  const name = name0, phone = phone0;
  const town = town0, addr = addr0;
  if (!name) { toast(t('needName')); $('#coName').focus(); return; }
  if (!phone) { toast(t('needPhone')); $('#coPhone').focus(); return; }
  if (!isValidPhone(phone)) { toast(t('badPhone')); $('#coPhone').focus(); return; }
  if (!town && !delGps) { toast(t('needTown')); $('#coTown').focus(); return; }
  if (!addr) { toast(t('needAddress')); $('#coArea').focus(); return; }
  /* Stock is re-checked right before the order is prepared — the stock
     may have changed since the customer added items (another customer
     bought the last pieces, or Mum updated the counts). If any line is
     now over stock, clamp it to what is left, show the corrected basket
     and stop — the WhatsApp message must never promise more than the
     shop has. A line that clamps to zero (sold out since it was added)
     is dropped from the basket. */
  let overStock = false;
  cart.forEach(i => {
    const p = PRODUCTS.find(x => x.id === i.id);
    const limit = p ? sizeQty(p, i.size) : null;
    if (limit != null && i.qty > limit) { i.qty = limit; overStock = true; }
  });
  if (overStock) {
    const kept = cart.filter(i => i.qty > 0);
    setCart(kept); renderCart();
    toast(t('noStock'));
    return;
  }
  /* The message must NEVER show "Size —": a one-size product shows
     "Size moja", and a sizeless product that is not one-size is left
     out of the message entirely (the cart purge should already have
     removed it). */
  const lines = cart.map((i, n) => {
    const p = PRODUCTS.find(x => x.id === i.id); if (!p) return '';
    const sizePart = i.size != null ? 'Size ' + i.size : (p.oneSize ? t('oneSize') : null);
    if (sizePart == null) return '';
    const s = saleInfo(p);
    const priceStr = p.price ? (s ? `~${fmtTZS(p.price * i.qty)}~ ${fmtTZS(s.sale * i.qty)} (-${s.pct}%)` : fmtTZS(p.price * i.qty)) : t('askWa');
    return `${n + 1}. ${p.name} — ${sizePart} × ${i.qty} — ${priceStr}`;
  }).filter(Boolean);
  const priced = cart.reduce((s, i) => { const p = PRODUCTS.find(x => x.id === i.id); const u = p ? effPrice(p) : null; return s + (u ? u * i.qty : 0); }, 0);
  const askTypes = cart.filter(i => { const p = PRODUCTS.find(x => x.id === i.id); return p && !p.price; }).length;
  const askCount = cart.reduce((n, i) => { const p = PRODUCTS.find(x => x.id === i.id); return n + ((p && !p.price) ? i.qty : 0); }, 0);
  const hasAsk = askCount > 0;
  const d = delState.status === 'found' ? delState : null;
  /* A firm JUMLA only when every item is priced AND delivery is known.
     Otherwise the message states the priced subtotal and the delivery
     clearly, and says the final total comes on WhatsApp — it never asks
     Mum to confirm a number that is not in the message. No emoji in the
     WhatsApp text: some phones show them as broken characters. */
  const firm = priced > 0 && d && !hasAsk;
  const total = firm ? priced + d.fee : null;
  const dressLine = t('pricedItems') + ': ' + (priced > 0 ? fmtTZS(priced) : '—');
  /* Unpriced count, unambiguously: how many different unpriced
     products, and how many pieces in total. */
  const askLine = hasAsk ? t('unpricedItems') + ': ' + askTypes + ' ' + t('typesWord') + (askCount !== askTypes ? ' (' + askCount + ' ' + t('totalWord') + ')' : '') : null;
  const delLine = d ? 'Delivery (' + d.km.toFixed(1) + ' km): ' + fmtTZS(d.fee) : 'Delivery: tutakujibu WhatsApp';
  const totalLine = firm ? 'JUMLA: ' + fmtTZS(total) : 'Jumla ya mwisho: ' + t('totalNoteAsk');
  const closeLine = firm ? 'Tafadhali thibitisha jumla hii. Asante!' : 'Tafadhali nijibu na jumla ya mwisho. Asante!';
  /* A GPS order carries a map pin, so Mum can see exactly where to
     deliver — the town line never shows the button label "Tumia eneo
     langu". */
  const townLine = town || (delGps ? t('yourSpot') : '');
  const mapLine = delGps ? '\nRamani: https://maps.google.com/?q=' + delGps.lat + ',' + delGps.lon : '';
  const msg = `Habari Angel Collection! Oda yangu:\n${lines.join('\n')}\n${dressLine}\n${askLine ? askLine + '\n' : ''}${delLine}\n${totalLine}\nJina: ${name}\nSimu: ${phone}\nMji: ${townLine}\nAnwani: ${addr}${mapLine}\n\n${closeLine}`;
  /* Opening the WhatsApp link does NOT send the order — the customer
     still has to press send in WhatsApp. So the order is recorded as
     "prepared — not sent yet", and only becomes "sent" when the
     customer confirms it here after coming back. The cart is never
     cleared on preview. */
  confirmDismissed = false;
  lastOrder = { name, phone, town, addr, lines, priced, askCount, delivery: d ? { km: d.km, fee: d.fee } : null, total, firm, status: 'prepared' };
  saveOrder(lastOrder);
  try { localStorage.setItem('ac_last_order', JSON.stringify(lastOrder)); } catch (e) { /* ignore */ }
  updateConfirmSend();
  window.open('https://wa.me/' + WA_SHOP + '?text=' + encodeURIComponent(msg), '_blank');
  toast(t('orderPrepared'));
});
/* "Did you send it?" — the confirm step that turns a prepared order
   into a sent one. Only then does the "I have paid" section appear. */
$('#confirmSendYes').addEventListener('click', () => {
  if (!lastOrder) return;
  lastOrder.status = 'sent';
  const list = getOrders();
  const idx = list.findIndex(o => o.date === lastOrder.date);
  if (idx >= 0) { list[idx].status = 'sent'; try { localStorage.setItem(ordersKey(), JSON.stringify(list.slice(0, 20))); } catch (e) { /* ignore */ } }
  try { localStorage.setItem('ac_last_order', JSON.stringify(lastOrder)); } catch (e) { /* ignore */ }
  updateConfirmSend();
  toast(t('orderSent'));
});
$('#confirmSendNo').addEventListener('click', () => { confirmDismissed = true; updateConfirmSend(); });
/* "I have paid" only exists after an order was confirmed sent — and
   it can never fake a payment: it asks for the M-Pesa transaction code
   and the amount paid, lists the items, sizes and total, and uses the
   CURRENT form details. It never clears the cart: if the customer
   closes WhatsApp without sending, the order is still there. */
$('#paidBtn').addEventListener('click', () => {
  if (!lastOrder || lastOrderStatus() !== 'sent') { toast(t('paidNeedOrder')); return; }
  const code = $('#txnCode').value.trim().toUpperCase();
  const amount = Number(String($('#paidAmount').value).replace(/[^0-9]/g, ''));
  if (!code || !amount) { toast(t('paidNeedCode')); return; }
  const name = $('#coName').value.trim() || lastOrder.name;
  const phone = $('#coPhone').value.trim() || lastOrder.phone;
  const town = $('#coTown').value.trim() || lastOrder.town;
  const addr = $('#coArea').value.trim() || lastOrder.addr;
  const totalLine = lastOrder.total ? 'JUMLA ya oda: ' + fmtTZS(lastOrder.total) : 'Jumla ya mwisho: ' + t('totalNoteAsk');
  const msg = `Habari Angel Collection! Nimelipa kwa M-Pesa.\nNamba ya muamala: ${code}\nKiasi nilicholipa: ${fmtTZS(amount)}\n\nOda yangu:\n${lastOrder.lines.join('\n')}\n${totalLine}\nJina: ${name}\nSimu: ${phone}\nMji: ${town}\nAnwani: ${addr}\n\nTafadhali thibitisha malipo yangu. Asante!`;
  markOrderPaid(lastOrder, code, amount);
  window.open('https://wa.me/' + WA_SHOP + '?text=' + encodeURIComponent(msg), '_blank');
  toast(t('paidOk'));
});
function markOrderPaid(order, code, amount) {
  const list = getOrders();
  const idx = list.findIndex(o => o.date === order.date);
  if (idx >= 0) {
    list[idx].status = 'paid'; list[idx].txnCode = code; list[idx].amountPaid = amount;
    try { localStorage.setItem(ordersKey(), JSON.stringify(list.slice(0, 20))); } catch (e) { /* ignore */ }
  }
  if (lastOrder && lastOrder.date === order.date) {
    lastOrder.status = 'paid';
    try { localStorage.setItem('ac_last_order', JSON.stringify(lastOrder)); } catch (e) { /* ignore */ }
  }
  updateConfirmSend();
}
/* "Nakili namba": copy the M-Pesa number — a customer cannot point
   her own phone camera at her own screen to scan the QR. */
$('#copyMpesaBtn').addEventListener('click', async () => {
  const num = '50612917';
  try { await navigator.clipboard.writeText(num); toast(t('copied')); }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = num; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(t('copied')); } catch (e2) { /* no clipboard */ }
    document.body.removeChild(ta);
  }
});
$('#backShopBtn').addEventListener('click', closeAll);

/* ---------- delivery: LIVE road distance, never guessed ----------
   No distances are stored anywhere — the area list is only typing
   suggestions. The customer types an address (or uses GPS); the shop
   geocodes it live with Nominatim, then measures the real driving route
   from the shop with OSRM. If either lookup fails, delivery is "ask on
   WhatsApp" — the shop never invents a distance or a price. */
let delState = { status: 'idle', km: null, fee: null, label: '', short: '' };
/* GPS delivery point, when the customer used "Tumia eneo langu": the
   real coordinates, so the WhatsApp order can carry a map pin and the
   price survives a typed address the map cannot find. */
let delGps = null;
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
/* Dar es Salaam only: lat -7.15..-6.35, lon 38.95..39.55. Any point
   outside this box — or a route longer than 60 km — is upcountry:
   delivery is quoted by Mum on WhatsApp (bus/courier), never priced
   from ride-hailing rates. */
const DSM_BOX = { latMin: -7.15, latMax: -6.35, lonMin: 38.95, lonMax: 39.55 };
const MAX_DELIVERY_KM = 60;
/* Towns outside Dar es Salaam. Typing one of these on its own must never
   price a delivery: Nominatim matches town names to streets named after
   them inside Dar es Salaam ("Arusha" -> Arusha Street, Ilala;
   "Mwanza" -> Mwanza Street, Ilala). */
const UPCOUNTRY_TOWNS = ['arusha', 'mwanza', 'mbeya', 'dodoma', 'morogoro', 'tanga', 'moshi', 'iringa', 'singida', 'tabora', 'kigoma', 'shinyanga', 'musoma', 'bukoba', 'sumbawanga', 'songea', 'lindi', 'mtwara', 'njombe', 'babati', 'karatu', 'geita', 'kahama', 'bariadi', 'handeni', 'korogwe', 'same', 'rombo', 'hai', 'siha', 'mpanda', 'kasulu', 'kibondo', 'uvinza', 'nzega', 'igunga', 'manyoni', 'kondoa', 'mpwapwa', 'kilosa', 'ifakara', 'mahenge', 'kyela', 'tukuyu', 'chunya', 'mbozi', 'ileje', 'kilimanjaro', 'tarime', 'bunda', 'serengeti', 'ngorongoro', 'monduli', 'meru', 'mkuranga', 'kibaha', 'bagamoyo', 'pwani', 'zanzibar', 'pemba', 'unguja', 'chake', 'wete', 'mkoani'];
function normQ(q) { return String(q || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function inDsmBox(lat, lon) { return lat >= DSM_BOX.latMin && lat <= DSM_BOX.latMax && lon >= DSM_BOX.lonMin && lon <= DSM_BOX.lonMax; }
function straightKm(lat, lon) {
  const R = 6371, dLa = (lat - SHOP_LAT) * Math.PI / 180, dLo = (lon - SHOP_LON) * Math.PI / 180;
  const a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(SHOP_LAT * Math.PI / 180) * Math.cos(lat * Math.PI / 180) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}
function shortPlace(r) {
  const a = r.address || {};
  const parts = [a.road, a.suburb || a.neighbourhood || a.quarter || a.subward, a.city || a.town || a.village].filter(Boolean);
  return parts.join(', ') || (r.display_name || '').split(',').slice(0, 2).join(',').trim();
}
/* Decide whether a Nominatim result may be priced. Returns 'ok',
   'out' (outside Dar es Salaam / upcountry) or 'bare' (too vague — no
   street or area the customer actually typed). */
function geocodeVerdict(q, r) {
  if (!r) return 'unknown';
  const a = r.address || {};
  const lat = parseFloat(r.lat), lon = parseFloat(r.lon);
  const words = normQ(q).split(' ').filter(Boolean);
  const first = words[0] || '';
  const generic = new Set(['town', 'city', 'tanzania', 'dar', 'es', 'salaam']);
  const meaningful = words.filter(w => !generic.has(w));
  /* A bare upcountry town name must never price: it matches a street
     named after it inside Dar es Salaam. */
  if (UPCOUNTRY_TOWNS.includes(first) && meaningful.length <= 1) return 'out';
  if (!inDsmBox(lat, lon) && a['ISO3166-2-lvl4'] !== 'TZ-02') return 'out';
  if (straightKm(lat, lon) > MAX_DELIVERY_KM) return 'out';
  /* A bare area name must never get a centroid price — the same
     neighbourhood would then price differently depending on the words
     typed ("Masaki" 4,100 vs "Haile Selassie Road, Masaki" 5,500).
     Area-level matches need a specific street, road or place before a
     price is shown; until then it is "ask on WhatsApp". */
  const qn = normQ(q);
  if (DELIVERY.suggestions.some(x => normQ(x) === qn)) return 'bare';
  const road = (a.road || '').toLowerCase();
  const sub = ((a.suburb || '') + ' ' + (a.neighbourhood || '') + ' ' + (a.quarter || '') + ' ' + (a.subward || '')).toLowerCase();
  const hasRoadWord = road && meaningful.some(w => w.length > 2 && road.includes(w));
  const hasSubWord = sub && meaningful.some(w => w.length > 2 && sub.includes(w));
  if (hasRoadWord) {
    /* One word that only matched a street named after it ("Arusha" ->
       Arusha Street) is not a real address. */
    if (words.length === 1 && road && road.includes(words[0]) && !hasSubWord) return 'out';
    return 'ok';
  }
  /* A specific place (shop, mall, hotel, building…) matched by name
     prices at its own spot — but a bare suburb/ward name does not. */
  const name0 = (r.name || (r.display_name || '').split(',')[0] || '').toLowerCase().trim();
  const hasNameWord = name0 && meaningful.some(w => w.length > 2 && name0.includes(w));
  if (hasNameWord && (r.class !== 'boundary' && r.class !== 'place')) return 'ok';
  return 'bare';
}
/* Same typed address -> same coordinates, every time: the resolved place
   is cached on the phone, so the price never changes between visits.
   (Roads are split into segments in the map data, and different segments
   have different representative points — without the cache the same
   street could price differently on different days.) */
/* Geo cache, versioned: the delivery verdict rules changed (bare area
   names no longer price), so old cached verdicts must not be reused. */
function geoCacheGet(q) { try { return JSON.parse(localStorage.getItem('ac_geo2_' + normQ(q)) || 'null'); } catch (e) { return null; } }
function geoCacheSet(q, v) { try { localStorage.setItem('ac_geo2_' + normQ(q), JSON.stringify(v)); } catch (e) { /* storage full */ } }
async function geocodePlace(q) {
  const cached = geoCacheGet(q);
  if (cached) return cached;
  const res = await fetch(NOMINATIM + encodeURIComponent(q + ', Dar es Salaam, Tanzania'));
  const data = await res.json();
  if (!data || !data.length) return null;
  /* Deterministic pick: among the results the verdict accepts, take the
     one closest to the shop. Nominatim ranks the same road's segments
     differently on different calls, and the closest segment is the same
     on every phone — so the same typed address always prices the same,
     even before the cache below has anything stored. */
  let picked = null, why = 'unknown', bestKm = Infinity;
  for (const r of data) {
    const v = geocodeVerdict(q, r);
    if (v === 'ok') {
      const d = straightKm(parseFloat(r.lat), parseFloat(r.lon));
      if (d < bestKm) { bestKm = d; picked = r; why = 'ok'; }
    } else if (!picked) { picked = r; why = v; }
  }
  const out = picked ? { lat: parseFloat(picked.lat), lon: parseFloat(picked.lon), name: shortPlace(picked), verdict: why } : null;
  if (out) geoCacheSet(q, out);
  return out;
}
/* Reverse-geocode a GPS point to a short place name for the town
   field. Returns null when the map does not know the spot — the GPS
   coordinates are still kept (see delGps), never invented. */
async function reverseGeocode(lat, lon) {
  try {
    const res = await fetch('https://nominatim.openstreetmap.org/reverse?format=json&lat=' + lat + '&lon=' + lon);
    const d = await res.json();
    return shortPlace(d) || null;
  } catch (e) { return null; }
}
async function routeKm(lat, lon) {
  const res = await fetch(OSRM + SHOP_LON + ',' + SHOP_LAT + ';' + lon + ',' + lat + '?overview=false');
  const data = await res.json();
  if (!data || data.code !== 'Ok' || !data.routes || !data.routes.length) return null;
  return data.routes[0].distance / 1000;
}
let delTimer = null, delSeq = 0, delSkipNext = false, delAutoFor = '';
/* The delivery lookup reads the FULL address when the customer typed
   one (the "Anwani" field), otherwise the town/area field. Either
   field can trigger it — typing the full address alone must price the
   delivery just as typing the town does. */
function deliveryQuery() {
  const a = ($('#coArea') && $('#coArea').value.trim()) || '';
  const tw = ($('#coTown') && $('#coTown').value.trim()) || '';
  return a || tw;
}
function scheduleDeliveryLookup() {
  clearTimeout(delTimer);
  delTimer = setTimeout(() => lookupDelivery(deliveryQuery()), 800);
}
async function lookupDelivery(q) {
  const mySeq = ++delSeq;
  /* A GPS price is the most reliable location the shop has: a typed
     address the map cannot find must never erase it. Keep it unless a
     typed lookup actually succeeds. */
  const prevGps = (delState.status === 'found' && delState.gps && delGps) ? delState : null;
  if (!q || q.length < 3) { delGps = null; delState = { status: 'idle', km: null, fee: null, label: '', short: '' }; renderDelivery(); return; }
  delState = { status: 'finding', km: null, fee: null, label: q, short: '' }; renderDelivery();
  try {
    const place = await geocodePlace(q);
    if (mySeq !== delSeq) return;
    if (!place) { if (prevGps) { delState = prevGps; renderDelivery(); return; } delState = { status: 'unknown', km: null, fee: null, label: q, short: '' }; renderDelivery(); return; }
    if (place.verdict !== 'ok') { if (prevGps) { delState = prevGps; renderDelivery(); return; } delState = { status: place.verdict === 'out' ? 'out' : 'bare', km: null, fee: null, label: q, short: '' }; renderDelivery(); return; }
    const km = await routeKm(place.lat, place.lon);
    if (mySeq !== delSeq) return;
    if (km == null || km > MAX_DELIVERY_KM) { if (prevGps) { delState = prevGps; renderDelivery(); return; } delState = { status: 'out', km: null, fee: null, label: q, short: '' }; renderDelivery(); return; }
    delGps = null;
    delState = { status: 'found', km: km, fee: deliveryFee(km), label: place.name || q, short: place.name || q };
    renderDelivery();
  } catch (e) {
    if (mySeq !== delSeq) return;
    if (prevGps) { delState = prevGps; renderDelivery(); return; }
    delState = { status: 'unknown', km: null, fee: null, label: q, short: '' }; renderDelivery();
  }
}
function lookupDeliveryGPS() {
  if (!navigator.geolocation) { toast(t('delGpsFail')); return; }
  delState = { status: 'finding', km: null, fee: null, label: '', short: '' }; renderDelivery();
  navigator.geolocation.getCurrentPosition(async pos => {
    const lat = pos.coords.latitude, lon = pos.coords.longitude;
    if (!inDsmBox(lat, lon) || straightKm(lat, lon) > MAX_DELIVERY_KM) { delGps = null; delState = { status: 'out', km: null, fee: null, label: '', short: '' }; renderDelivery(); return; }
    let km = null;
    try { km = await routeKm(lat, lon); } catch (e) { km = null; }
    if (km == null || km > MAX_DELIVERY_KM) { delGps = null; delState = { status: 'out', km: null, fee: null, label: '', short: '' }; }
    else {
      delGps = { lat, lon, km, fee: deliveryFee(km) };
      delState = { status: 'found', km: km, fee: delGps.fee, label: '', short: t('yourSpot'), gps: true };
      /* The town field must hold a real place, never the button label.
         Reverse-geocode it; if the map does not know the spot, leave
         the field as it is — the GPS coordinates are kept in delGps
         and the order still goes through. */
      const place = await reverseGeocode(lat, lon);
      if (place) { delSkipNext = true; $('#coTown').value = place; }
      validateOrderForm();
    }
    renderDelivery();
  }, () => { delGps = null; delState = { status: 'unknown', km: null, fee: null, label: '', short: '' }; renderDelivery(); toast(t('delGpsFail')); }, { timeout: 15000 });
}
function renderDelivery() {
  /* Self-healing: if an address field already holds an address but no
     lookup ever ran (the browser filled it in without firing an input
     event, or the value was set without events), start one now instead
     of leaving the delivery line on "—" forever. */
  if (delState.status === 'idle') {
    const tv = deliveryQuery();
    if (tv.length >= 3 && tv !== delAutoFor) { delAutoFor = tv; scheduleDeliveryLookup(); }
    else if (tv.length < 3) { delAutoFor = ''; }
  }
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
    statusHtml = esc(t('delFound').replace('{name}', delState.short || delState.label).replace('{km}', delState.km.toFixed(1)).replace('{fee}', fmtTZS(delState.fee)));
    if (!firmTotal) note = t('totalNoteAsk');
  }
  else if (delState.status === 'out') { delText = t('delAsk'); grand = t('askWa'); statusHtml = esc(t('delOut')); note = t('totalNoteAsk'); }
  else if (delState.status === 'bare') { delText = t('delAsk'); grand = t('askWa'); statusHtml = esc(t('delBare')); note = t('totalNoteAsk'); }
  else if (delState.status === 'unknown') { delText = t('delAsk'); grand = t('askWa'); statusHtml = esc(t('delUnknown')); note = t('totalNoteAsk'); }
  /* Before any lookup runs, say plainly how delivery is priced — the
     basket must not show "Delivery —" with no explanation. */
  if (delState.status === 'idle') note = t('delFeeNote');
  if (st) st.innerHTML = statusHtml;
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  /* The "Bidhaa" row is only a subtotal of the priced items — say so
     plainly when an unpriced item is in the cart. The grand-total row
     stays hidden until the total is firm. */
  const dressLabel = cartHasAsk ? t('pricedItems') : t('tDress');
  set('#cartDressLabel', dressLabel);
  set('#payDressLabel', dressLabel);
  set('#cartTotal', dress);
  set('#cartDelivery', delText);
  set('#cartGrandTotal', grand);
  set('#payDressTotal', dress);
  set('#payDeliveryTotal', delText);
  set('#payGrandTotal', grand);
  set('#payTotalNote', note);
  const cg = $('#cartGrandRow'); if (cg) cg.classList.toggle('hidden', !firmTotal);
  const pg = $('#payGrandRow'); if (pg) pg.classList.toggle('hidden', !firmTotal);
}
/* The lookup must run however the address gets into the field: typing
   (input), picking a suggestion or autofill (change), leaving the field
   (blur), or the "Tafuta delivery" button — a value set without any
   event (browser autofill, a script) must never leave the delivery
   line stuck on "—". */
function townChanged() {
  if (delSkipNext) { delSkipNext = false; return; }
  /* Clearing the fields must clear the delivery price at once — the old
     total must not linger while the debounced lookup waits 800 ms.
     Only clear when BOTH fields are empty: the full address alone is
     enough to price a delivery. */
  if (!deliveryQuery()) { clearTimeout(delTimer); lookupDelivery(''); return; }
  scheduleDeliveryLookup();
}
/* The full-address field triggers the lookup exactly like the town
   field does — it does not share the GPS one-time skip (GPS never
   writes into this field). */
function areaChanged() {
  if (!deliveryQuery()) { clearTimeout(delTimer); lookupDelivery(''); return; }
  scheduleDeliveryLookup();
}
$('#coTown').addEventListener('input', townChanged);
$('#coTown').addEventListener('change', townChanged);
$('#coTown').addEventListener('blur', townChanged);
$('#coArea').addEventListener('input', areaChanged);
$('#coArea').addEventListener('change', areaChanged);
$('#coArea').addEventListener('blur', areaChanged);
$('#findDelBtn').addEventListener('click', () => { delSkipNext = false; lookupDelivery(deliveryQuery()); });
$('#gpsBtn').addEventListener('click', lookupDeliveryGPS);
/* The order button stays disabled until name, phone, town and full
   address are all filled — and the hint names exactly what is missing.
   A phone that is filled but not a real number ("abc") keeps the button
   disabled too, with its own message. GPS counts as the town. */
function validateOrderForm() {
  const btn = $('#waOrderBtn');
  const name = $('#coName').value.trim(), phone = $('#coPhone').value.trim();
  const town = $('#coTown').value.trim(), addr = $('#coArea').value.trim();
  const missing = [];
  if (!name) missing.push(t('fNameShort'));
  if (!phone) missing.push(t('fPhoneShort'));
  if (!town && !delGps) missing.push(t('fTownShort'));
  if (!addr) missing.push(t('fAreaShort'));
  const badPhone = !!phone && !isValidPhone(phone);
  btn.disabled = missing.length > 0 || badPhone;
  const hint = $('#formHint');
  if (hint) hint.textContent = badPhone ? t('badPhone') : (missing.length ? t('missingFields') + missing.join(', ') : '');
}
['coName', 'coPhone', 'coTown', 'coArea'].forEach(id => {
  $('#' + id).addEventListener('input', validateOrderForm);
  $('#' + id).addEventListener('change', validateOrderForm);
});

/* ---------- customer accounts (device-local — no server) ----------
   Accounts live on this phone only. Each account is keyed by phone
   number; its cart and its orders belong to that number, so one customer
   never sees another customer's cart or orders. Signing in on a new phone
   starts fresh there — the customer signs up again. */
function ordersKey() { return ORDERS_KEY; }
function getOrders() { try { return JSON.parse(localStorage.getItem(ordersKey()) || '[]'); } catch (e) { return []; } }
function saveOrder(o) {
  o.date = o.date || new Date().toISOString();
  const list = getOrders();
  list.unshift(Object.assign({ status: 'sent' }, o));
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
    const st = o.status === 'paid' ? t('orderStatusPaid') : (o.status === 'prepared' ? t('orderStatusPrepared') : t('orderStatusSent'));
    return `<div class="ord"><b>${esc(when)}</b> • ${st}<br>${o.lines.map(esc).join('<br>')}<br>${o.txnCode ? t('txnWord') + ': ' + esc(o.txnCode) + ' • ' + (o.amountPaid ? fmtTZS(o.amountPaid) : '—') + '<br>' : ''}${o.total ? '<b>JUMLA: ' + fmtTZS(o.total) + '</b>' : esc(o.delivery ? 'Delivery: ' + fmtTZS(o.delivery.fee) : t('delAsk'))}</div>`;
  }).join('') : `<p style="color:var(--muted)">${t('noOrders')}</p>`;
}
async function loginOrSignup() {
  const name = $('#acName').value.trim(), phone = $('#acPhone').value.trim(), pin = $('#acPin').value.trim();
  if (!name || !phone || pin.length !== 4) { toast(t('needAcct')); return; }
  if (!isValidPhone(phone)) { toast(t('badPhone')); return; }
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
  $('#acName').value = ''; $('#acPhone').value = ''; $('#acPin').value = '';
  toast(t('accountSaved')); renderAccountDrawer(); updateAccountBtn(); updateCartBadge(); renderCart();
}
$('#navAccount').addEventListener('click', () => { renderAccountDrawer(); openDrawer($('#accountDrawer')); });
$('#acSaveBtn').addEventListener('click', loginOrSignup);
$('#acLogoutBtn').addEventListener('click', () => {
  /* Logging out never touches the cart — it stays exactly as it was.
     The last order stays too, so "I have paid" is still there after
     logging back in. The account dialog closes on logout. */
  localStorage.removeItem(LS.session);
  $('#acName').value = ''; $('#acPhone').value = ''; $('#acPin').value = '';
  toast(t('loggedOut')); renderAccountDrawer(); updateAccountBtn(); updateCartBadge(); renderCart();
  closeAll();
});

/* ---------- owner: 5-tap entry + lock screen ---------- */
let pinEntry = '', bioFails = 0;
function getLockState() { try { return JSON.parse(localStorage.getItem(LS.lock) || '{"fails":0,"until":0}'); } catch (e) { return { fails: 0, until: 0 }; } }
function setLockState(s) { localStorage.setItem(LS.lock, JSON.stringify(s)); }
function lockRemaining() { const s = getLockState(); if (s.fails >= 5 && Date.now() < s.until) return Math.ceil((s.until - Date.now()) / 60000); if (s.fails >= 5) { setLockState({ fails: 0, until: 0 }); } return 0; }
function noteFail() { const s = getLockState(); s.fails++; if (s.fails >= 5) s.until = Date.now() + 15 * 60 * 1000; setLockState(s); }
function clearFails() { setLockState({ fails: 0, until: 0 }); }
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
      /* Keep the box in step with the keypad: it shows the same digits
         (as dots), so typing and tapping never disagree. */
      { const box = $('#secretBox'); if (box && /^[0-9]*$/.test(box.value)) box.value = pinEntry; }
    });
    pad.appendChild(b);
  });
}
/* The PIN can be typed in the box as well as tapped on the keypad.
   The box takes digits only — it is the PIN, nothing else. */
$('#secretBox').addEventListener('input', e => {
  const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
  if (v !== e.target.value) e.target.value = v;
  if (lockRemaining() > 0) { $('#lockErr').textContent = t('locked') + lockRemaining() + ' min'; return; }
  pinEntry = v;
  setDots();
  if (pinEntry.length === 6) { const p = pinEntry; pinEntry = ''; e.target.value = ''; setDots(); setTimeout(() => handlePin(p), 120); }
});
/* The PIN is the only thing mum types. The shop sends the PIN's hash
   to the server; the server checks it (5 wrong tries locks it for 15
   minutes, here and on the server) and returns a session. The PIN
   itself never leaves the phone and is never stored on it. */
async function handlePin(v) {
  const err = $('#lockErr'); err.textContent = '';
  if (lockRemaining() > 0) { err.textContent = t('locked') + lockRemaining() + ' min'; return; }
  const h = await sha256hex('pin:' + v);
  try {
    const data = await requestPinSession(h);
    setOwnerSession(data.session);
    clearFails();
    closeAll({ keepHistory: true });
    openOwner();
  } catch (e) {
    if (e.message === 'no-backend') { err.textContent = t('needBackend'); return; }
    noteFail();
    const r = lockRemaining();
    err.textContent = r > 0 ? t('locked') + r + ' min' : t('pinWrong');
  }
}
/* Enter in the PIN box submits the PIN when it has 6 digits (the input
   listener above usually submits at the 6th digit already). */
$('#secretBox').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.replace(/[^0-9]/g, ''); if (v.length === 6) handlePin(v); } });
function openLock() {
  pinEntry = ''; bioFails = 0;
  $('#lockErr').textContent = '';
  $('#secretBox').value = '';
  setDots();
  /* The lock screen is PIN-only: mum types the 6 digits Collin gave
     her. No setup, no change, no Google — the server checks the PIN. */
  lockSub(t('enterPin'));
  $('#secretBox').setAttribute('aria-label', t('enterPin'));
  const canBio = window.PublicKeyCredential && localStorage.getItem(LS.cred) && window.isSecureContext;
  $('#bioBtn').classList.toggle('hidden', !canBio);
  $('#pinPad').style.display = ''; $('#lockDots').style.display = '';
  $('#pinPad').classList.remove('hidden'); $('#lockDots').classList.remove('hidden');
  $('#secretBox').classList.remove('hidden');
  const sbox = $('#secretBox');
  sbox.placeholder = '• • • • • •';
  sbox.inputMode = 'numeric';
  sbox.maxLength = 6;
  openDrawer($('#lockDrawer'));
}
/* 5 taps on the shop name — forgiving on purpose: any 5 taps within 30
   seconds, at any human speed (even several seconds apart, even a slow
   press held down for a second or more). pointerdown counts the tap; a
   click only counts when it did NOT just follow a pointer tap (keyboard
   / synthetic clicks), so one real tap — however slow — is counted
   exactly once and never missed. No visible hint — the door stays
   hidden. */
let tapTimes = [], lastBrandPointer = 0, lastBrandPointerUp = 0;
function brandTap() {
  const now = Date.now();
  tapTimes = tapTimes.filter(x => now - x <= 30000);
  tapTimes.push(now);
  if (tapTimes.length >= 5) { tapTimes = []; openLock(); }
}
/* The listeners live on the document (capture phase, delegated via
   closest('#brandName')), NOT on the button itself — so the door keeps
   working no matter what else the page is doing. It must also work
   while a drawer is open: the header sits above the overlay (z-95 vs
   z-90), so taps on the shop name reach the button even with the cart
   open — a tap that only closed the drawer used to eat one of the five. */
function isBrandTap(e) { return e.target && e.target.closest && !!e.target.closest('#brandName'); }
document.addEventListener('pointerdown', e => { if (isBrandTap(e)) { lastBrandPointer = Date.now(); brandTap(); } }, true);
document.addEventListener('pointerup', e => { if (isBrandTap(e)) lastBrandPointerUp = Date.now(); }, true);
document.addEventListener('click', e => {
  if (!isBrandTap(e)) return;
  const now = Date.now();
  if (now - lastBrandPointer > 1200 && now - lastBrandPointerUp > 700) brandTap();
}, true);
/* The footer angel mark is now decoration only — it opens nothing.
   A single tap on it used to open the PIN lock, and because the mark
   sits in a full-width footer strip, a customer scrolling past could
   open the lock just by brushing near it. The ONLY door now is the
   secret 5-tap on the shop name (above) — nothing visible to find,
   nothing to open by accident. */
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
    clearFails();
    /* Fingerprint proves it is her phone. If this phone already has a
       live session, go straight in; otherwise she types her PIN (the
       session may have expired after 30 days). */
    if (ownerSession()) { openOwner(); return; }
    openLock();
  } catch (e) {
    bioFails++;
    if (bioFails >= 3) $('#bioBtn').classList.add('hidden');
    toast(t('fingerFail'));
  }
}
$('#bioBtn').addEventListener('click', tryBio);
$('#ownerRegBio').addEventListener('click', registerBio);

/* ---------- owner page (full view, not a drawer) ----------
   Mum's door is the little gold angel in the footer (one tap) or the
   5-tap on the shop name (backup). The PIN lock is the security.
   The owner page is a full view: shop name + photo at the top, her
   products with Edit on each, a big "Add product" button, and Settings
   (TikTok link, PIN, secret word, fingerprint) as a proper section.
   Mum never opens the Sheet or Drive: adding / editing / deleting a
   product posts to the Apps Script backend (Code.gs), which saves the
   photo to Drive and writes the Sheet row. The shop then shows it. */
let ownerUnlocked = false;
function showOwnerPage() {
  document.body.classList.add('owner-open');
  $('#ownerPage').classList.remove('hidden');
  $('#ownerHome').classList.remove('hidden');
  $('#ownerForm').classList.add('hidden');
  if (location.hash !== '#owner') history.pushState(null, '', '#owner');
  const tk = $('#ownerTiktok'); if (tk) tk.value = SETTINGS.tiktokUrl || '';
  updateBackendNote();
  renderOwnerList();
  /* The owner page is her own dashboard — show today's date so she
     can see at a glance that it is live and current. */
  const od = $('#ownerDate'); if (od) od.textContent = t('stmtToday') + ': ' + new Date().toLocaleDateString(lang === 'sw' ? 'sw-TZ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  window.scrollTo({ top: 0 });
}
/* Owner statement (PDF): a business statement of everything in the
   shop — every product with its photo, price, sizes and stock, plus
   the totals. Built live from the products, so it is always current.
   It is a full view of its own (not a pop-up) and never leaves the
   shop. Mum taps "Pakua PDF" and chooses "Save as PDF" in the print
   sheet — the PDF downloads to her phone. */
function renderStatement() {
  const list = effProducts();
  const now = new Date();
  const dateStr = now.toLocaleDateString(lang === 'sw' ? 'sw-TZ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const sd = $('#stmtDate'); if (sd) sd.textContent = dateStr;
  const priced = list.filter(p => p.price);
  /* Total value: price x pieces when Mum set a count, else one piece
     — the true value of the goods on the shelf. */
  const total = priced.filter(p => !isSoldOut(p)).reduce((a, p) => { const t = totalQty(p); return a + Number(p.price || 0) * (t == null ? 1 : t); }, 0);
  const units = list.reduce((a, p) => { const t = totalQty(p); return a + (t == null ? 0 : t); }, 0);
  const hasUnits = list.some(p => totalQty(p) != null);
  const ss = $('#stmtSummary');
  if (ss) ss.innerHTML = `<div class="stmt-sum"><b>${list.length}</b><span>${esc(t('stmtTotal'))}</span></div><div class="stmt-sum"><b>${total ? fmtTZS(total) : '—'}</b><span>${esc(t('stmtValue'))}</span></div><div class="stmt-sum"><b>${priced.length}</b><span>${esc(t('finPriced'))}</span></div><div class="stmt-sum"><b>${list.length - priced.length}</b><span>${esc(t('finUnpriced'))}</span></div>${hasUnits ? `<div class="stmt-sum wide"><b>${units}</b><span>${esc(t('stmtUnits'))}</span></div>` : ''}`;
  const el = $('#stmtList');
  if (!el) return;
  if (!list.length) { el.innerHTML = `<p class="note">${esc(t('stmtEmpty'))}</p>`; return; }
  el.innerHTML = list.map(p => {
    const s = saleInfo(p);
    const price = s ? `<span style="text-decoration:line-through;font-weight:400">${fmtTZS(p.price)}</span> ${fmtTZS(s.sale)}` : (p.price ? fmtTZS(p.price) : t('askWa'));
    const st = stockText(p);
    const meta = `${catLabel(p.category)} • ${esc(sizeText(p))}${st ? ' • ' + esc(st) : ''}${isSoldOut(p) ? ' • ' + t('finGone') : ''}`;
    const img = imgFor(p);
    return `<div class="stmt-item">${img ? `<img src="${esc(img)}" alt="">` : '<span style="width:64px;height:64px"></span>'}<div><div class="nm">${esc(p.name)}</div><div class="meta">${meta}</div></div><div class="pr">${price}</div></div>`;
  }).join('');
}
function openStatement() {
  renderStatement();
  $('#ownerPage').classList.add('hidden');
  $('#stmtView').classList.remove('hidden');
  if (location.hash !== '#statement') history.pushState(null, '', '#statement');
  window.scrollTo({ top: 0 });
}
function closeStatement() {
  $('#stmtView').classList.add('hidden');
  $('#ownerPage').classList.remove('hidden');
  /* Only add a history entry when the hash is not already #owner
     (e.g. the "Funga" button). When Back already moved the hash to
     #owner, pushing again would stack a duplicate entry. */
  if (location.hash !== '#owner') history.pushState(null, '', '#owner');
  window.scrollTo({ top: 0 });
}
$('#ownerStmtBtn').addEventListener('click', openStatement);
$('#stmtPrintBtn').addEventListener('click', () => window.print());
$('#stmtCloseBtn').addEventListener('click', closeStatement);
function showShopPage() {
  document.body.classList.remove('owner-open');
  $('#ownerPage').classList.add('hidden');
  $('#stmtView').classList.add('hidden');
  if (location.hash === '#owner' || location.hash === '#statement') history.replaceState(null, '', location.pathname + location.search);
  window.scrollTo({ top: 0 });
}
function lockOwner() { ownerUnlocked = false; showShopPage(); toast(t('lockedOut')); }
function openOwner() { ownerUnlocked = true; closeAll({ keepHistory: true }); showOwnerPage(); }
window.addEventListener('hashchange', () => {
  if (location.hash === '#statement' && ownerUnlocked) {
    /* The statement is part of the owner area, not a way out of it —
       stay signed in. If it is not already open (e.g. a direct link),
       open it. */
    if ($('#stmtView').classList.contains('hidden')) openStatement();
    return;
  }
  if (location.hash === '#owner' && ownerUnlocked && !$('#stmtView').classList.contains('hidden')) {
    /* Back from the statement — return to her product list. */
    closeStatement();
    return;
  }
  if (location.hash !== '#owner' && ownerUnlocked) {
    /* Never throw Mum out of a half-filled product form on a stray hash
       change (e.g. the phone's back gesture while the form is open):
       close the form back to her product list, stay in the owner area,
       and put the hash back — her owner session is never lost mid-form. */
    if (!$('#ownerForm').classList.contains('hidden')) { closeForm(); history.replaceState(null, '', '#owner'); return; }
    lockOwner();
  }
});
$('#ownerBackBtn').addEventListener('click', lockOwner);
$('#ownerLockBtn').addEventListener('click', lockOwner);
function updateBackendNote() {
  const note = $('#ownerBackendNote');
  if (!note) return;
  if ((SETTINGS.uploadUrl || '').trim()) { note.classList.add('hidden'); note.textContent = ''; }
  else { note.textContent = t('needBackend'); note.classList.remove('hidden'); }
}
function updateBioNote() {
  const el = $('#ownerBioNote');
  if (!el) return;
  el.textContent = (window.PublicKeyCredential && window.isSecureContext) ? t('ownerBioNoteYes') : t('ownerBioNoteNo');
}
/* A short count for mum at the top of her products: how many are
   listed, how many still need a price, and how many are gone (stock
   set to 0). The shop cannot know a sale happened — payment is agreed
   on WhatsApp — so "gone" means a dress whose stock she set to 0. */
function renderOwnerSummary() {
  const list = effProducts();
  const total = list.length;
  const noPrice = list.filter(p => !p.price).length;
  const gone = list.filter(p => isSoldOut(p)).length;
  const el = $('#ownerSummary');
  if (el) el.textContent = t('ownerSummary').replace('{total}', total).replace('{noPrice}', noPrice).replace('{gone}', gone);
}
/* Mum's money view — a simple CEO report from the shop's own data:
   the value of the goods listed (priced dresses, not gone), how many
   are priced, how many still need a price, and how many are gone.
   The shop cannot see money received — payment is agreed on WhatsApp
   and M-Pesa, outside the shop — so this is the value of her stock,
   not cash in hand. */
function renderOwnerFinance() {
  const list = effProducts();
  const priced = list.filter(p => p.price);
  const gone = list.filter(p => isSoldOut(p));
  /* Stock value: price x pieces when Mum set a count, else one piece
     (the old behaviour) — so the number is the true value of the
     goods on the shelf, not one of each. */
  const value = priced.filter(p => !isSoldOut(p)).reduce((s, p) => { const t = totalQty(p); return s + Number(p.price || 0) * (t == null ? 1 : t); }, 0);
  const units = list.reduce((a, p) => { const t = totalQty(p); return a + (t == null ? 0 : t); }, 0);
  const hasUnits = list.some(p => totalQty(p) != null);
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('#finStockValue', fmtTZS(value));
  set('#finPriced', String(priced.length));
  set('#finUnpriced', String(list.length - priced.length));
  set('#finGone', String(gone.length));
  set('#finUnits', hasUnits ? String(units) : '—');
}
function renderOwnerList() {
  renderOwnerSummary();
  renderOwnerFinance();
  const list = effProducts();
  $('#ownerList').innerHTML = list.map(p => { const s = saleInfo(p); const ph = productPhotos(p).length; const st = stockText(p); return `<div class="own-row">
    <img src="${esc(imgFor(p))}" alt="">
    <div class="or-info"><div class="or-name">${esc(p.name)}</div><div class="or-meta">${catLabel(p.category)} • ${p.price ? fmtTZS(p.price) : t('askWa')}${s ? ` • ${t('saleWord')} -${s.pct}% → ${fmtTZS(s.sale)}` : ''} • ${esc(sizeText(p))}${st ? ' • ' + esc(st) : ''}${ph > 1 ? ' • ' + t('photosCount').replace('{n}', ph) : ''}</div></div>
    <div class="or-btns"><button type="button" data-edit="${esc(p.id)}">${t('editProduct')}</button><button type="button" class="danger" data-del="${esc(p.id)}">${t('deleteProduct')}</button></div>
    </div>`; }).join('') || `<p class="empty">${t('emptyTitle')}</p>`;
  $$('#ownerList [data-edit]').forEach(b => b.addEventListener('click', () => openFormForEdit(b.dataset.edit)));
  $$('#ownerList [data-del]').forEach(b => b.addEventListener('click', () => askDelete(b.dataset.del)));
}
/* ---------- upload backend client ---------- */
/* The owner's session token, kept only on her phone. It is the one
   thing that lets this phone change the catalogue — it is never in the
   shop's code and never sent to anyone but the backend. */
function ownerSession() { return localStorage.getItem(LS.ownerSession) || ''; }
function setOwnerSession(t) { localStorage.setItem(LS.ownerSession, t); }
function clearOwnerSession() { localStorage.removeItem(LS.ownerSession); }
/* One place for the three owner-write error paths: an 'auth' answer
   means the session is gone, so the owner types her PIN again. */
function handleApiError(e) {
  if (e && e.message === 'auth') { toast(t('sessionExpired')); openLock(); return; }
  toast(t(e && e.message === 'no-backend' ? 'needBackend' : 'saveFailed'));
}
async function apiCall(body) {
  const url = (SETTINGS.uploadUrl || '').trim();
  if (!url) throw new Error('no-backend');
  /* Every write to the catalogue sends the owner's session token, never
     a key. When the server answers 'auth' (no session, or it expired),
     the stored session is dropped so the owner signs in again. */
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ session: ownerSession() || '' }, body)) });
  let data = null;
  try { data = await res.json(); } catch (e) { /* Apps Script may not return readable JSON cross-origin — the write is then verified by re-reading the Sheet below */ }
  if (data && data.ok === false) {
    if (data.error === 'auth') { clearOwnerSession(); throw new Error('auth'); }
    throw new Error(data.error || 'backend-error');
  }
  return data || { ok: true, assumed: true };
}
/* Ask the server for a session using the PIN's hash. This is the one
   call that does NOT send a session — it sends the hash and gets a
   session back. A wrong PIN (or a locked-out PIN) answers {ok:false}. */
async function requestPinSession(pinHash) {
  const url = (SETTINGS.uploadUrl || '').trim();
  if (!url) throw new Error('no-backend');
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'session', pinHash: pinHash }) });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'api');
  return data;
}
/* After a save/delete, re-read the Sheet until the change is actually
   there (or give up after ~20 s) — never claim it worked on a guess. */
async function verifySaved(id, expectPrice) {
  for (let i = 0; i < 3; i++) {
    await loadProducts();
    const p = PRODUCTS.find(x => x.id === id);
    if (p && (expectPrice == null || p.price === expectPrice)) { renderOwnerList(); renderProducts(); return true; }
    if (i < 2) await new Promise(r => setTimeout(r, 7000));
  }
  renderOwnerList(); renderProducts();
  return false;
}
async function verifyDeleted(id) {
  for (let i = 0; i < 3; i++) {
    await loadProducts();
    if (!PRODUCTS.find(x => x.id === id)) { renderOwnerList(); renderProducts(); return true; }
    if (i < 2) await new Promise(r => setTimeout(r, 7000));
  }
  renderOwnerList(); renderProducts();
  return false;
}
function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      let q = 0.82, out = canvas.toDataURL('image/jpeg', q);
      while (out.length > 2200000 && q > 0.55) { q -= 0.1; out = canvas.toDataURL('image/jpeg', q); }
      resolve({ dataUrl: out, name: (file.name || 'picha.jpg').replace(/\.[^.]+$/, '') + '.jpg' });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad photo')); };
    img.src = url;
  });
}
/* ---------- delete (with confirm) ---------- */
let pendingDelId = null;
function askDelete(id) {
  const p = effProducts().find(x => x.id === id);
  if (!p) return;
  pendingDelId = id;
  const box = $('#ownerDelConfirm');
  box.innerHTML = `<b>${esc(t('confirmDelete').replace('{name}', p.name))}</b><div class="row"><button type="button" class="btn btn-burg" id="delYes">${t('yesDelete')}</button><button type="button" class="btn btn-ghost" id="delNo">${t('cancel')}</button></div>`;
  box.classList.remove('hidden');
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#delYes').addEventListener('click', doDelete);
  $('#delNo').addEventListener('click', () => { pendingDelId = null; box.classList.add('hidden'); });
}
async function doDelete() {
  if (!pendingDelId) return;
  const id = pendingDelId; pendingDelId = null;
  $('#ownerDelConfirm').classList.add('hidden');
  try {
    await apiCall({ action: 'delete', id });
    if (await verifyDeleted(id)) toast(t('productDeleted'));
    else toast(t('saveFailed'));
  } catch (e) { handleApiError(e); }
}
/* ---------- add / edit form (same 3-step form, prefilled for edits) ----------
   Step 1: pick a photo from her phone — the shop compresses it and the
   backend saves it to Drive. No Drive link, no copy-paste, no Sheet.
   Step 2: name (required) + price (optional — empty means "ask on
   WhatsApp") + the optional rest. Step 3: review + save. Saving writes
   the Sheet row by id for edits, or appends a new row for adds. */
let fmEditId = null, fmPhotoFiles = [], fmKeepUrls = [], fmIsNew = true, fmSizeNote = '', fmVideoFile = null;
const VIDEO_MAX_MB = 20, VIDEO_MAX_SEC = 120, MAX_PHOTOS = 5, PHOTOS_MAX_MB = 20;
function fileToDataURL(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('bad file')); r.readAsDataURL(f); }); }
/* Raw photo refs of a product, cover first (image keys like
   'gown-brown' or Drive URLs) — what the backend stores verbatim. */
function photoRefs(p) {
  if (!p) return [];
  if (Array.isArray(p.photos) && p.photos.length) return [...p.photos];
  const c = p.photoUrl || p.image || '';
  return c ? [c] : [];
}
function fmPhotoCount() { return fmKeepUrls.length + fmPhotoFiles.length; }
/* Thumbnails for step 1: kept photos first (cover first), then the new
   files. The first thumb carries the "Jalada / Cover" badge; every
   thumb has an ✕ to remove it before saving. */
function renderFmThumbs() {
  const box = $('#fmPhotoThumbs');
  if (!box) return;
  let html = '';
  fmKeepUrls.forEach((u, i) => {
    const src = photoSrc(u) || u;
    html += `<div class="fm-thumb"><img src="${esc(src)}" alt="">${i === 0 ? `<span class="fm-cover">${esc(t('photoCover'))}</span>` : ''}<button type="button" class="fm-x" data-kept="${i}" aria-label="${esc(t('close'))}">✕</button></div>`;
  });
  fmPhotoFiles.forEach((o, i) => {
    const n = fmKeepUrls.length + i;
    html += `<div class="fm-thumb"><img src="${esc(o.preview)}" alt="">${n === 0 ? `<span class="fm-cover">${esc(t('photoCover'))}</span>` : ''}<button type="button" class="fm-x" data-file="${i}" aria-label="${esc(t('close'))}">✕</button></div>`;
  });
  box.innerHTML = html;
  $$('#fmPhotoThumbs [data-kept]').forEach(b => b.addEventListener('click', () => { fmKeepUrls.splice(Number(b.dataset.kept), 1); renderFmThumbs(); }));
  $$('#fmPhotoThumbs [data-file]').forEach(b => b.addEventListener('click', () => { const o = fmPhotoFiles.splice(Number(b.dataset.file), 1)[0]; if (o) URL.revokeObjectURL(o.preview); renderFmThumbs(); }));
}
/* A category is free text. The four usual ones have a Swahili name mum
   may type instead — map those back so a new dress does not land in a
   separate 'wanawake' category apart from the 'women' dresses. */
const CAT_ALIAS = { wanawake: 'women', wanaume: 'men', watoto: 'children', viatu: 'shoes' };
function normCategory(raw) { const v = String(raw || '').trim(); if (!v) return 'Women'; return CAT_ALIAS[v.toLowerCase()] || v; }
function populateCatList() {
  const seen = [...new Set(PRODUCTS.map(x => x.category).filter(Boolean))];
  const std = [['women', 'Wanawake'], ['men', 'Wanaume'], ['children', 'Watoto'], ['shoes', 'Viatu']];
  const extra = seen.filter(c => !CAT_ORDER.includes(c)).map(c => [c, catLabel(c)]);
  $('#fmCatList').innerHTML = [...std, ...extra].map(([v, l]) => `<option value="${esc(v)}" label="${esc(l)}">`).join('');
}
/* Per-size quantities in the owner form: one small number box for each
   size Mum typed (or one box for a one-size product). Re-rendered
   whenever the sizes change — values already typed are kept, so
   typing a size never wipes a count she already entered. */
let fmEditSizeStock = {};
function renderFmSizeStock() {
  const box = $('#fmSizeStock');
  if (!box) return;
  const kept = {};
  $$('#fmSizeStock [data-qty]').forEach(inp => { if (inp.value.trim() !== '') kept[inp.dataset.qty] = inp.value.trim(); });
  const sizes = $('#fmOneSize').checked ? [''] : String($('#fmSizes').value || '').split(',').map(normSizeToken).filter(Boolean);
  if (!sizes.length) { box.innerHTML = ''; return; }
  box.innerHTML = sizes.map(s => {
    const key = s || 'one';
    const v = kept[key] ?? (fmEditSizeStock[key] != null ? String(fmEditSizeStock[key]) : '');
    const label = s ? ('Size ' + s) : t('wizSizeQty');
    return `<div class="fm-qty-row"><label for="fmQty_${esc(key)}">${esc(label)}</label><input id="fmQty_${esc(key)}" data-qty="${esc(key)}" inputmode="numeric" min="0" value="${esc(v)}" placeholder="—"></div>`;
  }).join('');
}
function collectFmSizeStock() {
  const o = {};
  $$('#fmSizeStock [data-qty]').forEach(inp => {
    const v = inp.value.trim();
    if (v !== '' && !isNaN(Number(v))) o[inp.dataset.qty] = Math.max(0, Math.floor(Number(v)));
  });
  return o;
}
function fmShow(n) {
  [1, 2, 3].forEach(i => $('#fmStep' + i).classList.toggle('hidden', i !== n));
  [1, 2, 3].forEach(i => $('#fmS' + i).classList.toggle('on', i === n));
}
function fmResetFields() {
  $('#fmPhotoFile').value = '';
  fmPhotoFiles.forEach(o => URL.revokeObjectURL(o.preview));
  fmPhotoFiles = [];
  fmKeepUrls = [];
  renderFmThumbs();
  fmVideoFile = null;
  $('#fmVideoFile').value = '';
  $('#fmVideoPreview').classList.add('hidden');
  $('#fmVideoPreview').removeAttribute('src');
  $('#fmName').value = ''; $('#fmPrice').value = ''; $('#fmCat').value = '';
  $('#fmSizes').value = ''; $('#fmSizes').disabled = false; $('#fmOneSize').checked = false; $('#fmSale').value = ''; $('#fmDesc').value = '';
  $('#fmVideo').value = '';
}
function openFormForAdd() {
  fmEditId = null; fmIsNew = true; fmSizeNote = '';
  fmEditSizeStock = {};
  fmResetFields();
  renderFmSizeStock();
  $('#ownerFormTitle').textContent = t('formTitleAdd');
  $('#fmPhotoNote').textContent = t('photoHint');
  $('#fmVideoNote').textContent = t('videoHint');
  populateCatList();
  $('#ownerHome').classList.add('hidden');
  $('#ownerForm').classList.remove('hidden');
  fmShow(1);
  window.scrollTo({ top: 0 });
}
function openFormForEdit(id) {
  const p = effProducts().find(x => x.id === id);
  if (!p) return;
  fmEditId = id; fmIsNew = !!p.isNew; fmSizeNote = p.sizeNote || '';
  fmResetFields();
  fmKeepUrls = photoRefs(p);
  renderFmThumbs();
  const vp = $('#fmVideoPreview');
  if (p.videoUrl && isPlayableVideo(p.videoUrl)) { vp.src = p.videoUrl; vp.classList.remove('hidden'); }
  $('#fmName').value = p.name || '';
  $('#fmPrice').value = p.price != null ? String(p.price) : '';
  $('#fmCat').value = (p.category || 'women').toLowerCase();
  $('#fmSizes').value = (p.sizes || []).join(',');
  $('#fmOneSize').checked = !!p.oneSize;
  $('#fmSizes').disabled = !!p.oneSize;
  $('#fmSale').value = p.salePrice != null ? String(p.salePrice) : '';
  $('#fmDesc').value = p.desc || '';
  $('#fmVideo').value = p.videoUrl || '';
  /* Pre-fill the per-size counts: the per-size stock when she set it,
     or the single total for a one-size product. */
  fmEditSizeStock = p.oneSize ? { one: (p.stock != null ? p.stock : null) } : { ...(p.sizeStock || {}) };
  renderFmSizeStock();
  $('#ownerFormTitle').textContent = t('formTitleEdit');
  $('#fmPhotoNote').textContent = t('photoHint');
  $('#fmVideoNote').textContent = t('videoHint');
  populateCatList();
  $('#ownerHome').classList.add('hidden');
  $('#ownerForm').classList.remove('hidden');
  fmShow(1);
  window.scrollTo({ top: 0 });
}
function closeForm() {
  $('#ownerForm').classList.add('hidden');
  $('#ownerHome').classList.remove('hidden');
  fmEditId = null;
  fmPhotoFiles.forEach(o => URL.revokeObjectURL(o.preview));
  fmPhotoFiles = []; fmKeepUrls = []; fmVideoFile = null;
  hideToast();
}
$('#fmOneSize').addEventListener('change', e => { $('#fmSizes').disabled = e.target.checked; renderFmSizeStock(); });
$('#fmSizes').addEventListener('input', () => renderFmSizeStock());
/* The Gallery button is the photo picker: it opens the phone's own
   image picker (the file input is hidden, this button triggers it).
   The phone still shows its own menu (Camera / Gallery / Files) — a
   website cannot skip that menu — so the hint above the button tells
   mum exactly which one to tap: Gallery on Android, Photos on iPhone. */
$('#fmPhotoBtn').addEventListener('click', () => { $('#fmPhotoFile').click(); });
$('#fmPhotoFile').addEventListener('change', e => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length) return;
  const room = Math.max(0, MAX_PHOTOS - fmPhotoCount());
  if (files.length > room) toast(t('tooManyPhotos'));
  files.slice(0, room).forEach(f => {
    if (!/^image\//.test(f.type || '')) return;
    fmPhotoFiles.push({ file: f, preview: URL.createObjectURL(f) });
  });
  renderFmThumbs();
});
$('#fmVideoFile').addEventListener('change', e => {
  const f = e.target.files && e.target.files[0];
  const prev = $('#fmVideoPreview');
  fmVideoFile = null;
  prev.classList.add('hidden'); prev.removeAttribute('src');
  if (!f) return;
  if (f.size > VIDEO_MAX_MB * 1024 * 1024) { toast(t('videoTooBig')); e.target.value = ''; return; }
  /* Check the length before accepting it: a phone video must be 2
     minutes or less. The preview only shows once it passes. */
  const probe = document.createElement('video');
  probe.preload = 'metadata';
  probe.onloadedmetadata = () => {
    URL.revokeObjectURL(probe.src);
    if (probe.duration && probe.duration > VIDEO_MAX_SEC) { toast(t('videoTooLong')); e.target.value = ''; return; }
    fmVideoFile = f;
    prev.src = URL.createObjectURL(f);
    prev.classList.remove('hidden');
  };
  probe.onerror = () => { URL.revokeObjectURL(probe.src); toast(t('saveFailed')); e.target.value = ''; };
  probe.src = URL.createObjectURL(f);
});
$('#fmTo2').addEventListener('click', () => {
  /* A product needs a photo, a video, or both — either one is enough. */
  if (fmPhotoCount() === 0 && !fmVideoFile && !$('#fmVideo').value.trim()) { toast(t('photoRequired')); return; }
  fmShow(2);
});
$('#fmTo3').addEventListener('click', () => {
  const name = $('#fmName').value.trim();
  if (!name) { toast(t('nameRequired')); $('#fmName').focus(); return; }
  const price = Number(String($('#fmPrice').value).replace(/[^0-9]/g, '')) || null;
  const sale = Number(String($('#fmSale').value).replace(/[^0-9]/g, '')) || null;
  $('#fmPrevImg').src = fmPhotoFiles.length ? fmPhotoFiles[0].preview : (fmKeepUrls.length ? (photoSrc(fmKeepUrls[0]) || fmKeepUrls[0]) : '');
  $('#fmPrevImg').style.display = (fmPhotoFiles.length || fmKeepUrls.length) ? '' : 'none';
  const pv3 = $('#fmPrevVideo');
  const v3 = fmVideoFile ? URL.createObjectURL(fmVideoFile) : $('#fmVideo').value.trim();
  /* A picked file is a local blob URL (no .mp4 ending) but it always
     plays — it came from the video picker. A pasted link must be a
     playable video URL to show here. */
  if (fmVideoFile || (v3 && isPlayableVideo(v3))) { pv3.src = v3; pv3.classList.remove('hidden'); } else { pv3.removeAttribute('src'); pv3.classList.add('hidden'); }
  $('#fmPrevName').textContent = name;
  /* Review must show everything entered on step 2 — category, sizes
     (or "one size") and stock — so the owner can verify before saving. */
  const revParts = [];
  const revCat = normCategory($('#fmCat').value);
  if (revCat) revParts.push(catLabel(revCat));
  revParts.push($('#fmOneSize').checked ? t('oneSize') : ($('#fmSizes').value.trim() || t('askShop')));
  const revQty = collectFmSizeStock();
  const revStockText = $('#fmOneSize').checked
    ? (revQty.one != null ? t('stockLabel') + ': ' + revQty.one : '')
    : Object.keys(revQty).map(k => k + ': ' + revQty[k]).join(' • ');
  if (revStockText) revParts.push(revStockText);
  const pc = fmPhotoCount();
  if (pc > 1) revParts.push(t('photosCount').replace('{n}', pc));
  $('#fmPrevMeta').textContent = revParts.join(' • ');
  $('#fmPrevPrice').textContent = price ? (sale ? fmtTZS(sale) + '  (' + t('wasPrice') + ' ' + fmtTZS(price) + ')' : fmtTZS(price)) : t('askWa');
  fmShow(3);
});
$('#fmSaveBtn').addEventListener('click', async () => {
  const btn = $('#fmSaveBtn');
  if (btn.disabled) return;
  btn.disabled = true;
  const orig = btn.textContent; btn.textContent = t('saving');
  try {
    if (!(SETTINGS.uploadUrl || '').trim()) { toast(t('needBackend')); return; }
    /* Compress every new photo the same way as before (max 1200px,
       ~2.2 MB each). The first new photo is also sent as photoData so
       an older backend still saves the cover. */
    const photoDatas = [], photoNames = [];
    for (const o of fmPhotoFiles) { const c = await compressPhoto(o.file); photoDatas.push(c.dataUrl); photoNames.push(c.name); }
    const totalBytes = photoDatas.reduce((n, d) => n + Math.round(d.length * 0.75), 0);
    if (totalBytes > PHOTOS_MAX_MB * 1024 * 1024) { toast(t('photosTooBig')); return; }
    let videoData = null, videoName = '';
    if (fmVideoFile) { videoData = await fileToDataURL(fmVideoFile); videoName = fmVideoFile.name || 'video.mp4'; }
    const price = Number(String($('#fmPrice').value).replace(/[^0-9]/g, '')) || null;
    /* Per-size stock: what Mum typed for each size. For a one-size
       product the single count is the total; for sizes, the total is
       the sum of the per-size counts (the "stock" column stays the
       total, so the old totals still read right). */
    const fmQty = collectFmSizeStock();
    const fmQtySum = Object.values(fmQty).reduce((a, v) => a + v, 0);
    const res = await apiCall({
      action: 'save',
      id: fmEditId || '',
      name: $('#fmName').value.trim(),
      category: normCategory($('#fmCat').value),
      price: price == null ? '' : price,
      sizes: $('#fmOneSize').checked ? '' : $('#fmSizes').value.trim(),
      oneSize: $('#fmOneSize').checked,
      stock: $('#fmOneSize').checked ? (fmQty.one != null ? String(fmQty.one) : '') : (Object.keys(fmQty).length ? String(fmQtySum) : ''),
      sizeStock: $('#fmOneSize').checked ? '' : fmtSizeStock(fmQty),
      videoUrl: fmVideoFile ? '' : $('#fmVideo').value.trim(),
      videoData: videoData,
      videoName: videoName,
      salePrice: Number(String($('#fmSale').value).replace(/[^0-9]/g, '')) || '',
      discountPct: '',
      isNew: fmIsNew,
      desc: $('#fmDesc').value.trim(),
      descEn: '',
      sizeNote: fmSizeNote,
      photoUrls: fmKeepUrls,
      photoDatas: photoDatas,
      photoNames: photoNames,
      photoUrl: fmPhotoFiles.length ? '' : (fmKeepUrls[0] || ''),
      photoData: photoDatas.length ? photoDatas[0] : null,
      photoName: photoNames.length ? photoNames[0] : ''
    });
    const savedId = (res && res.id) || fmEditId;
    if (savedId && await verifySaved(savedId, price)) { toast(t('productSaved')); closeForm(); }
    else toast(t('saveFailed'));
  } catch (e) { handleApiError(e); }
  finally { btn.disabled = false; btn.textContent = orig; }
});
$('#fmCancelBtn').addEventListener('click', closeForm);
$$('[data-wiz-cancel]').forEach(b => b.addEventListener('click', closeForm));
$('#ownerAddBtn').addEventListener('click', openFormForAdd);
$('#ownerSignOut').addEventListener('click', () => { clearOwnerSession(); lockOwner(); toast(t('signedOut')); });
$('#ownerTiktokSave').addEventListener('click', async () => {
  const v = $('#ownerTiktok').value.trim();
  try {
    await apiCall({ action: 'setSetting', settingKey: 'tiktokUrl', value: v });
    SETTINGS.tiktokUrl = v; applyTikTok(); toast(t('tiktokSaved'));
  } catch (e) { handleApiError(e); }
});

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
/* ---------- silent app updates: installed users always get the newest build ----------
   A fresh open already fetches the shell network-first, but a phone that
   leaves the app open would never learn an update exists. So the worker is
   asked to check whenever the page is seen again, and every 30 minutes
   while it stays open. When a new worker takes control, the page reloads
   by itself — silently, with no message and nothing to tap — but only at
   a safe moment: no drawer, modal or form open, and no field focused, so
   nobody is ever reloaded out of checkout or out of adding a product.
   If the moment is not safe, the reload waits until the page is seen
   again in a safe state. */
let swReg = null, swUpdatePending = false;
function updateSafeToReload() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return false;
  if (document.body.classList.contains('owner-open')) return false;
  if (document.querySelector('.drawer.open')) return false;
  if (document.querySelector('#ownerForm:not(.hidden)')) return false;
  return true;
}
function maybeReloadForUpdate() {
  if (!swUpdatePending) return;
  if (document.hidden || !updateSafeToReload()) return;
  swUpdatePending = false;
  location.reload();
}
function checkForUpdate() { if (swReg) swReg.update().catch(() => {}); }
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => { swReg = reg; checkForUpdate(); }).catch(() => { /* install still works via browser menu */ });
  });
  /* A new worker that finished installing takes over (skipWaiting +
     clients.claim in sw.js) and fires controllerchange. The page already
     loaded is still the old build, so reload — at a safe moment. */
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    swUpdatePending = true;
    maybeReloadForUpdate();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    maybeReloadForUpdate();
    checkForUpdate();
  });
  window.addEventListener('focus', () => { maybeReloadForUpdate(); checkForUpdate(); });
  setInterval(checkForUpdate, 30 * 60 * 1000);
}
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
/* One cart per phone (and one orders list): merge the old per-account
   keys into the single device keys once, so nobody's cart or orders
   vanish when the key changes. */
try {
  if (!localStorage.getItem('ac_cart_migrated_v2')) {
    const merged = {};
    const mergeInto = key => { try { (JSON.parse(localStorage.getItem(key) || '[]') || []).forEach(i => { const k = i.id + '|' + (i.size == null ? '' : i.size); if (merged[k]) merged[k].qty += i.qty || 1; else merged[k] = { id: i.id, size: i.size == null ? null : i.size, qty: i.qty || 1 }; }); } catch (e) { /* ignore */ } };
    mergeInto('ac_cart_guest');
    const sp = sessionPhone();
    if (sp) mergeInto('ac_cart_' + sp);
    const items = Object.values(merged);
    if (items.length) localStorage.setItem(CART_KEY, JSON.stringify(items));
    const mergedOrders = [];
    const mergeOrders = key => { try { (JSON.parse(localStorage.getItem(key) || '[]') || []).forEach(o => mergedOrders.push(o)); } catch (e) { /* ignore */ } };
    mergeOrders('ac_orders_guest');
    if (sp) mergeOrders('ac_orders_' + sp);
    if (mergedOrders.length) localStorage.setItem(ORDERS_KEY, JSON.stringify(mergedOrders.slice(0, 20)));
    localStorage.setItem('ac_cart_migrated_v2', '1');
  }
} catch (e) { /* ignore */ }
/* Restore the last sent order so "I have paid" survives a reload. */
try { const lo = JSON.parse(localStorage.getItem('ac_last_order') || 'null'); if (lo && lo.lines) { lastOrder = lo; } } catch (e) { /* ignore */ }
buildPad();
updateBioNote();
if (window.PublicKeyCredential && window.isSecureContext) $('#ownerRegBio').classList.remove('hidden');
applyLang();
loadProducts();
updateCartBadge();
updateAccountBtn();
