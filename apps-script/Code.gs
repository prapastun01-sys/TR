/**
 * ตรวจนับสต็อค — สคริปต์ฝั่ง Google Sheet
 * ติดตั้ง: เปิดชีต > ส่วนขยาย > Apps Script > วางไฟล์นี้ > ตั้ง ACCESS_KEY > Deploy เป็น Web app
 * (ดูขั้นตอนใน README.md)
 */
var DATA_GID = 1990566870;          // แท็บข้อมูล (gid ใน URL)
var LOG_SHEET = 'บันทึกตรวจนับ';
var SUMMARY_SHEET = 'สรุปตรวจนับ';
var COUNTED_COLOR = '#b7e1cd';                      // สีเขียว = เจอเครื่องแล้ว
var OLD_COLORS = ['#ffe599', '#f4a7a7', '#c9daf8']; // สีจากเวอร์ชันเดิม จะถูกเปลี่ยนเป็นเขียว
var TYPES = { '01': 'ใช้งานได้', '02': 'ตรวจสอบคุณภาพ', '07': 'ระงับ' };
var H = {
  serial: 'เลขที่ผลิตภัณฑ์', place: 'ที่เก็บสินค้า', type: 'ประเภทสต็อค',
  material: 'วัสดุ', desc: 'คำอธิบาย', maker: 'ชื่อผลิตภัณฑ์',
  makerNo: 'เลข-ผู้ผลิต', equip: 'อุปกรณ์', asset: 'สินทรัพย์', batch: 'แบทช์'
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ตรวจนับ')
    .addItem('อัปเดตสรุป', 'updateSummary')
    .addItem('เริ่มนับรอบใหม่ (ล้างสี)', 'resetCount')
    .addToUi();
}

function doGet() {
  return json_({ ok: true, message: 'พร้อมใช้งาน' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
    if (!key) return json_({ ok: false, error: 'ยังไม่ได้ตั้ง ACCESS_KEY ใน Script Properties' });
    if (req.key !== key) return json_({ ok: false, error: 'รหัสเข้าใช้งานไม่ถูกต้อง' });

    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var results = (req.changes && req.changes.length) ? applyChanges_(req.changes) : [];
      SpreadsheetApp.flush();
      return json_({ ok: true, results: results, items: readItems_().items });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

function dataSheet_() {
  var sheets = SpreadsheetApp.getActive().getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === DATA_GID) return sheets[i];
  }
  throw new Error('ไม่พบแท็บข้อมูล (ตรวจสอบค่า DATA_GID)');
}

function readItems_() {
  var sh = dataSheet_();
  var values = sh.getDataRange().getDisplayValues();
  var head = values[0].map(function (s) { return String(s).trim(); });
  var col = {};
  for (var k in H) col[k] = head.indexOf(H[k]);
  ['serial', 'place', 'type'].forEach(function (k) {
    if (col[k] < 0) throw new Error('ไม่พบคอลัมน์ "' + H[k] + '"');
  });

  var bg = values.length > 1
    ? sh.getRange(2, col.serial + 1, values.length - 1, 1).getBackgrounds() : [];
  var counted = [COUNTED_COLOR].concat(OLD_COLORS);

  var items = [];
  for (var r = 1; r < values.length; r++) {
    var o = { row: r + 1 };
    for (var f in H) o[f] = col[f] < 0 ? '' : String(values[r][col[f]]).trim();
    if (!o.serial) continue;
    var color = String(bg[r - 1][0]).toLowerCase();
    o.counted = counted.indexOf(color) >= 0;
    if (OLD_COLORS.indexOf(color) >= 0) sh.getRange(r + 1, col.serial + 1).setBackground(COUNTED_COLOR);
    items.push(o);
  }
  return { sheet: sh, col: col, items: items };
}

function applyChanges_(changes) {
  var data = readItems_();
  var bySerial = {};
  data.items.forEach(function (it) {
    var s = it.serial.toUpperCase();
    (bySerial[s] = bySerial[s] || []).push(it);
  });

  var logs = [];
  var results = changes.map(function (c) {
    var found = bySerial[String(c.serial).trim().toUpperCase()];
    if (!found) return { serial: c.serial, ok: false, error: 'ไม่พบในชีต' };
    found.forEach(function (it) {
      var cell = data.sheet.getRange(it.row, data.col.serial + 1);
      cell.setBackground(c.counted ? COUNTED_COLOR : null);
      logs.push([
        new Date(), c.counted ? 'นับแล้ว' : 'ยกเลิก', safe_(it.serial), safe_(it.place),
        safe_(c.countedAt || ''), safe_(it.type), TYPES[it.type] || '', safe_(c.by || ''), safe_(c.at || '')
      ]);
    });
    return { serial: c.serial, ok: true };
  });

  if (logs.length) {
    var log = logSheet_();
    var range = log.getRange(log.getLastRow() + 1, 1, logs.length, logs[0].length);
    range.offset(0, 2, logs.length, 4).setNumberFormat('@'); // เก็บเลข 0 นำหน้า
    range.setValues(logs);
  }
  updateSummary();
  return results;
}

// กันข้อความจากผู้ใช้ถูกตีความเป็นสูตร
function safe_(v) {
  v = String(v).slice(0, 100);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function logSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET, ss.getSheets().length);
    sh.appendRow(['เวลาบันทึก', 'สถานะ', H.serial, H.place, 'พบ/นับที่', H.type, 'ความหมาย', 'ผู้นับ', 'เวลาที่เครื่อง']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function updateSummary() {
  var items = readItems_().items;
  var map = {};
  items.forEach(function (it) {
    var k = it.place + '|' + it.type;
    var m = map[k] = map[k] || { place: it.place, type: it.type, total: 0, done: 0 };
    m.total++;
    if (it.counted) m.done++;
  });
  var rows = Object.keys(map).sort().map(function (k) {
    var m = map[k];
    return [m.place, m.type, TYPES[m.type] || '', m.total, m.done, m.total - m.done];
  });
  rows.unshift([H.place, H.type, 'ความหมาย', 'ทั้งหมด', 'นับแล้ว', 'คงเหลือ']);

  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SUMMARY_SHEET) || ss.insertSheet(SUMMARY_SHEET, ss.getSheets().length);
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 2).setNumberFormat('@');
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.setFrozenRows(1);
}

function resetCount() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('ล้างสีที่คอลัมน์ ' + H.serial + ' ทั้งหมด?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var data = readItems_();
  var last = data.sheet.getLastRow();
  if (last > 1) data.sheet.getRange(2, data.col.serial + 1, last - 1, 1).setBackground(null);
  updateSummary();
}
