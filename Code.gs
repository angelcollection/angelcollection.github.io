/********** Angel Collection — photo + video + product backend **********
 * Deploy this as a Web App (Execute as: Me, Who has access: Anyone)
 * and put its URL in the Sheet's Settings tab, key "uploadUrl".
 * The shop (angelcollection.github.io) then posts new / edited
 * products here. Mum only picks a photo or a video (up to 2 minutes)
 * on her phone — this script saves it to Drive, writes the Sheet
 * row, and the shop shows it within minutes. No Drive links,
 * no copy-paste for mum. A product can have a photo and/or a video.
 * Categories are free text: whatever mum types is stored as-is.
 *
 * The shared key below is a spam deterrent only (it is visible in the
 * shop's code) — the real gate is the shop's PIN lock. The script only
 * ever touches THIS spreadsheet and the "Angel Collection Photos"
 * folder, and only the actions below.
 */
var SHEET_ID = '1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY';
var FOLDER_NAME = 'Angel Collection Photos';
var SHARED_KEY = 'ac-7DPqpzHvUsQZ'; // must match BACKEND_KEY in app.js
var HEADERS = ['id', 'photo URL', 'name', 'category', 'price (TZS)', 'sizes', 'stock', 'video URL', 'sale price', 'discount %', 'Mpya', 'description', 'description (EN)', 'size note', 'one size'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOut({ ok: true, service: 'angel-collection-upload' });
}

function getSheet(name) {
  return SpreadsheetApp.openById(SHEET_ID).getSheetByName(name);
}

function photoFolder() {
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

function findRowById(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var vals = sheet.getRange(1, 1, last, 1).getValues();
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === String(id).trim()) return i + 1;
  }
  return -1;
}

function numOrEmpty(v) {
  if (v === null || v === undefined || v === '') return '';
  var n = Number(v);
  return isNaN(n) ? '' : n;
}

/* dataUrl "data:image/jpeg;base64,..." or "data:video/mp4;base64,..."
   -> public Drive file -> a URL the shop can use.
   Photos return a direct thumbnail URL for <img>; videos return the
   Drive download URL, which the shop plays inline in a <video>. */
function saveFile(dataUrl, name) {
  var m = String(dataUrl || '').match(/^data:((?:image|video)\/[a-zA-Z0-9.+-]+);base64,(.*)$/);
  if (!m) throw new Error('bad file');
  var isVideo = m[1].indexOf('video/') === 0;
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name || (isVideo ? 'video.mp4' : 'picha.jpg'));
  var file = photoFolder().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  if (isVideo) return 'https://drive.google.com/uc?id=' + file.getId() + '&export=download';
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1200';
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var body = JSON.parse(e.postData.contents);
    if (body.key !== SHARED_KEY) return jsonOut({ ok: false, error: 'bad key' });
    var sheet = getSheet('Products');

    if (body.action === 'save') {
      var id = String(body.id || '').trim();
      var photoUrl = String(body.photoUrl || '').trim();
      if (body.photoData) photoUrl = saveFile(body.photoData, body.photoName || 'picha.jpg');
      var videoUrl = String(body.videoUrl || '').trim();
      if (body.videoData) videoUrl = saveFile(body.videoData, body.videoName || 'video.mp4');
      /* A product needs a photo, a video, or both — either one is enough. */
      if (!photoUrl && !videoUrl) throw new Error('no media');
      var name = String(body.name || '').trim();
      if (!name) throw new Error('no name');
      var row = [
        id || ('p' + new Date().getTime().toString(36)),
        photoUrl,
        name,
        String(body.category || 'Women').trim(),
        numOrEmpty(body.price),
        String(body.sizes || '').trim(),
        numOrEmpty(body.stock),
        videoUrl,
        numOrEmpty(body.salePrice),
        numOrEmpty(body.discountPct),
        body.isNew ? 'TRUE' : 'FALSE',
        String(body.desc || '').trim(),
        String(body.descEn || '').trim(),
        String(body.sizeNote || '').trim(),
        body.oneSize ? 'TRUE' : 'FALSE'
      ];
      if (id) {
        var r = findRowById(sheet, id);
        if (r > 0) {
          sheet.getRange(r, 1, 1, row.length).setValues([row]);
          return jsonOut({ ok: true, id: id, photoUrl: photoUrl, videoUrl: videoUrl, updated: true });
        }
      }
      sheet.appendRow(row);
      return jsonOut({ ok: true, id: row[0], photoUrl: photoUrl, videoUrl: videoUrl, updated: false });
    }

    if (body.action === 'delete') {
      var r2 = findRowById(sheet, body.id);
      if (r2 > 0) sheet.deleteRow(r2);
      return jsonOut({ ok: true, deleted: r2 > 0 });
    }

    if (body.action === 'setSetting') {
      var s = getSheet('Settings');
      var keys = s.getRange(1, 1, s.getLastRow(), 1).getValues();
      for (var i = 1; i < keys.length; i++) {
        if (String(keys[i][0]).trim() === String(body.key).trim()) {
          s.getRange(i + 1, 2).setValue(body.value);
          return jsonOut({ ok: true });
        }
      }
      s.appendRow([body.key, body.value]);
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: 'unknown action' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}
