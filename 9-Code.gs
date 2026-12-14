/**
 * SAVE ROOM · booking endpoint
 *
 * A Google Apps Script web app that reads and writes a Google Sheet.
 * Deploy: Deploy > New deployment > Web app
 *   Execute as: Me
 *   Who has access: Anyone
 * Then paste the /exec URL into config.js as `endpoint`.
 *
 * The sheet is created on first use and lives in your Drive as
 * "SAVE ROOM bookings". Columns: created, date, start, hours, name, phone, ref, status.
 * You can also type a booking straight into the sheet and the site will pick it up.
 *
 * GET  -> { updated, closedDates: [], booked: [{ date, start, hours }] }
 * POST -> { name, phone, date, start, hours } -> { ok, ref } or { ok: false, reason }
 */

var SHEET_NAME = 'SAVE ROOM bookings';
var OPEN_HOUR = 0;          // the room runs round the clock
var CLOSE_HOUR = 24;
var MAX_HOURS = 4;          // longest single booking
var MAX_HOURS_PER_DAY = 10; // a date closes itself at this many booked hours

function sheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(SHEET_NAME);
    props.setProperty('SHEET_ID', ss.getId());
    var sh = ss.getSheets()[0];
    sh.appendRow(['created', 'date', 'start', 'hours', 'name', 'phone', 'ref', 'status']);
    sh.getRange('A1:H1').setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return ss.getSheets()[0];
}

function bookings_() {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var rows = sh.getRange(2, 1, last - 1, 8).getValues();
  var out = [];
  rows.forEach(function (r) {
    var status = String(r[7] || 'confirmed').toLowerCase();
    if (status === 'cancelled' || status === 'canceled') return;
    var date = r[1];
    if (date instanceof Date) {
      date = Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    date = String(date).slice(0, 10);
    var start = r[2];
    if (start instanceof Date) {
      start = Utilities.formatDate(start, Session.getScriptTimeZone(), 'HH:mm');
    }
    start = String(start).slice(0, 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start)) return;
    var hours = parseInt(r[3], 10);
    if (isNaN(hours) || hours < 1) return;
    out.push({ date: date, start: start, hours: Math.min(hours, CLOSE_HOUR - parseInt(start.slice(0, 2), 10)) });
  });
  return out;
}

function closedDates_() {
  var ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  var sh = ss.getSheetByName('Closed');
  if (!sh || sh.getLastRow() < 2) return [];
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  var out = [];
  vals.forEach(function (r) {
    var d = r[0];
    if (d instanceof Date) d = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    d = String(d).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.push(d);
  });
  return out;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  var data = { updated: new Date().toISOString(), booked: bookings_(), closedDates: [] };
  try { data.closedDates = closedDates_(); } catch (e) { data.closedDates = []; }
  return json_(data);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ ok: false, reason: 'busy', message: 'The room is taking a lot of requests. Try again in a moment.' });
  }
  try {
    var body = JSON.parse(e.postData.contents);
    var name = String(body.name || '').trim();
    var phone = String(body.phone || '').replace(/\D/g, '');
    var date = String(body.date || '').slice(0, 10);
    var startHour = parseInt(String(body.start || '').slice(0, 2), 10);
    var hours = parseInt(body.hours, 10);

    if (name.length < 2) return json_({ ok: false, reason: 'name', message: 'Add a name.' });
    if (phone.length < 10) return json_({ ok: false, reason: 'phone', message: 'Add a 10 digit mobile number.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json_({ ok: false, reason: 'date', message: 'Pick a day.' });
    if (isNaN(startHour) || startHour < OPEN_HOUR || startHour >= CLOSE_HOUR) return json_({ ok: false, reason: 'start', message: 'Pick a start time.' });
    if (isNaN(hours) || hours < 1 || hours > MAX_HOURS || startHour + hours > CLOSE_HOUR) {
      return json_({ ok: false, reason: 'hours', message: 'That length does not fit.' });
    }
    if (closedDates_().indexOf(date) !== -1) return json_({ ok: false, reason: 'closed', message: 'The room is closed that day.' });

    var wanted = {};
    for (var h = 0; h < hours; h++) wanted[startHour + h] = true;

    var dayHours = bookings_().reduce(function (sum, b) {
      return b.date === date ? sum + b.hours : sum;
    }, 0);
    if (dayHours + hours > MAX_HOURS_PER_DAY) {
      return json_({ ok: false, reason: 'day-full', message: 'That day is already at ' + MAX_HOURS_PER_DAY + ' booked hours.' });
    }

    var taken = bookings_().some(function (b) {
      if (b.date !== date) return false;
      var s = parseInt(b.start.slice(0, 2), 10);
      for (var k = 0; k < b.hours; k++) if (wanted[s + k]) return true;
      return false;
    });
    if (taken) return json_({ ok: false, reason: 'taken', message: 'That hour is already booked.' });

    var ref = 'SR-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    var sh = sheet_();
    sh.appendRow([new Date(), date, pad_(startHour) + ':00', hours, name, phone, ref, 'confirmed']);

    return json_({ ok: true, ref: ref, date: date, start: pad_(startHour) + ':00', hours: hours });
  } catch (err) {
    return json_({ ok: false, reason: 'error', message: 'The booking sheet could not save that. Try again.' });
  } finally {
    lock.releaseLock();
  }
}

function pad_(n) {
  return (n < 10 ? '0' : '') + n;
}

/* Run once from the editor to create the sheet and the Closed tab. */
function setup() {
  var sh = sheet_();
  var ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  if (!ss.getSheetByName('Closed')) {
    var closed = ss.insertSheet('Closed');
    closed.appendRow(['date (days off)']);
    closed.getRange('A1').setFontWeight('bold');
  }
  return 'Ready. Sheet: ' + ss.getUrl();
}
