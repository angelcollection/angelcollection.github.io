/********** Angel Collection — photo + product backend **********
 * Deploy this as a Web App (Execute as: Me, Who has access: Anyone)
 * and put its URL in the Sheet's Settings tab, key "uploadUrl".
 * The shop (angelcollection.github.io) then posts new / edited
 * products here. Mum only picks a photo on her phone — this script
 * saves the photo to Drive, writes the Sheet row, and the shop shows
 * it within minutes. No Drive links, no copy-paste for mum.
 *
 * The shared key below is a spam deterrent only (it is visible in the
 * shop's code) — the real gate is the shop's PIN lock. The script only
 * ever touches THIS spreadsheet and the "Angel Collection Photos"
 * folder, and only the actions below.
 */
var SHEET_ID = '1oBkIdGLPD3CuEDkZrniJRUTGgQqcaGDyUureDGmDewY';
var FOLDER_NAME = 'Angel Collection Photos';
var SHARED_KEY = 'ac-7DPqpzHvUsQZ'; // must match BACKEND_KEY in app.js
var HEADERS = ['id', 'photo URL', 'name', 'category', 'price (TZS)', 'sizes', 'stock', 'video URL', 'sale price', 'discount %', 'Mpya', 'description', 'description (EN)', 'size note'];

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

/* dataUrl "data:image/jpeg;base64,..." -> public Drive file -> direct
   thumbnail URL the shop can show in an <img>. */
function savePhoto(dataUrl, name) {
  var m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/);
  if (!m) throw new Error('bad photo');
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name || 'picha.jpg');
  var file = photoFolder().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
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
      if (body.photoData) photoUrl = savePhoto(body.photoData, body.photoName || 'picha.jpg');
      if (!photoUrl) throw new Error('no photo');
      var name = String(body.name || '').trim();
      if (!name) throw new Error('no name');
      var row = [
        id || ('p' + new Date().getTime().toString(36)),
        photoUrl,
        name,
        body.category || 'Women',
        numOrEmpty(body.price),
        String(body.sizes || '').trim(),
        numOrEmpty(body.stock),
        String(body.videoUrl || '').trim(),
        numOrEmpty(body.salePrice),
        numOrEmpty(body.discountPct),
        body.isNew ? 'TRUE' : 'FALSE',
        String(body.desc || '').trim(),
        String(body.descEn || '').trim(),
        String(body.sizeNote || '').trim()
      ];
      if (id) {
        var r = findRowById(sheet, id);
        if (r > 0) {
          sheet.getRange(r, 1, 1, row.length).setValues([row]);
          return jsonOut({ ok: true, id: id, photoUrl: photoUrl, updated: true });
        }
      }
      sheet.appendRow(row);
      return jsonOut({ ok: true, id: row[0], photoUrl: photoUrl, updated: false });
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
