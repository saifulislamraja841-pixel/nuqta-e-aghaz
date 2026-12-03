/**
 * NUQTA-E-AGHAZ — Google Apps Script backend
 * -------------------------------------------------------------
 * Paste this whole file into the Apps Script editor of your MASTER
 * spreadsheet (the one all your Google Forms send responses to):
 *   Spreadsheet → Extensions → Apps Script → replace Code.gs → Save.
 * Then run `setup` once, and deploy as a Web App (see SETUP.md).
 */

/* ======================= EDIT THESE ======================= */
const ADMIN_KEY = "change-this-to-a-long-secret";        // password for the team dashboard
const SITE_URL  = "https://www.nuqtaeaghaz.org/";        // where index.html is hosted (ends with /)
const SEND_PARTICIPANT_EMAIL = true;                      // email new participants (main event, competitions, talent) their portal login
const SEND_AMBASSADOR_EMAIL = true;                       // email new ambassadors their reference number + portal login
const EMAIL_REPLIES = false;                              // messages and replies stay in the portal only (true = also email the reply)
/* WhatsApp alert to the official number for every new portal message (free CallMeBot API, see SETUP.md).
   Paste the API key here in the Apps Script editor only; do not commit it to GitHub. "" = alerts off. */
const WHATSAPP_ALERT_NUMBER = "923484243350";             // official number, international format, no +
const WHATSAPP_APIKEY = "";                               // the key CallMeBot sends to the official number

/* Tickets and the event-day gate */
const GATE_PIN = "change-this-gate-pin";                  // for gate volunteers (8+ characters). They can only record who came.
const TICKET_FEE = 1500;                                  // PKR
const AMBASSADOR_FEE = 1000;                              // PKR, with a valid ambassador referral code

/* Labels for each form (used in the dashboard) */
const TABS = {
  main:        "Main Event",
  ambassador:  "Ambassadors",
  competitions:"Competitions",
  talent:      "Talent Award",
  stall:       "Stalls",
};
const ANN_TAB = "Announcements";
/* Your existing Google Forms (the id between /d/ and /edit in the form's edit link) */
const FORM_IDS = {
  main:         "1kJBEDmjI8OOd1b74eWh59VjPNrvVxfPeLBrMFS-tBLA",   // Fiesta (Participants) Registration
  talent:       "1i0rWdSEtUtZt5hvKyZlXgEgXs21JVNTjF7j5u128geI",   // UET Talent Award 2026
  ambassador:   "1Bqs-XiIk80YuAV51vBtzQQLhhdT5dsLZ6K_C72IHBoY",   // UET Ambassador Registration
  competitions: "15u_eCT5mSdqM9g7YgKIjjf2ZcmDlgMiEm45PQS2LpZo",   // Competitions Form
  stall:        "1XnM0T57cLLN9I_4Dum2zpbtLAC6BzN4Bx0D69ckMx14",   // Stall Booking (created by the site)
};
const CODE_PREFIX = "NEA";   // only used if the Reference Number column is empty; otherwise the
const CODE_DIGITS = 2;       // highest number already in the sheet sets the format (NEA40 → NEA41, NEA99 → NEA100)
const COMPETITIONS = [
  ["Qirat", /qir|recitation/i],
  ["Naat", /naat|na'at|\bnat\b/i],
  ["Urdu Debate", /urdu.*debat/i],
  ["English Debate", /english.*debat/i],
  ["Painting", /paint/i],
  ["Calligraphy", /cal+ig+ra/i],
];
/* ========================================================== */

/* Column detection — works with whatever wording your forms use */
const COL = {
  email: /e-?mail/i,
  name: /^(full\s*)?name|your name|student name|name of/i,
  phone: /phone|whats\s*app|contact|mobile|cell/i,
  ref: /referr|ambassador.*code|ref(erral)?\s*code|code.*ambassador/i,
  comp: /competition|which.*(event|contest)|category/i,
  uni: /universit|institut|college|campus/i,
  code: /^ambassador code$/i,
  status: /^status$/i,
};

/* -------------------- one-time setup -------------------- */
/* Responses are read straight from the Google Forms (all old + new ones).
   Ambassador reference numbers, portal passwords and duplicate flags live in the
   Ambassador form's own response sheet (columns Reference Number, Portal Password,
   Login Sent, Status). This spreadsheet keeps the announcements. */
function setup() {
  annSheet_(); partSheet_(); msgSheet_(); logSheet_(); paySheet_();
  syncAmbassadors_(false);                                  // number existing rows, no emails
  PropertiesService.getScriptProperties().setProperty("LOGIN_EMAILS_FROM", String(Date.now()));
  ScriptApp.getProjectTriggers().forEach(tr => ScriptApp.deleteTrigger(tr));
  Object.keys(FORM_IDS).forEach(k => {
    ScriptApp.newTrigger("onAnySubmit").forForm(FORM_IDS[k]).onFormSubmit().create();
    Logger.log("✓ " + TABS[k] + ": " + FormApp.openById(FORM_IDS[k]).getResponses().length + " responses");
  });
  ScriptApp.newTrigger("onAmbassadorRow").forSpreadsheet(ambSheet_().getParent()).onFormSubmit().create();
  ScriptApp.newTrigger("refreshAll").timeBased().everyMinutes(5).create();
  refreshAll();
  Logger.log("✅ Setup complete. Now Deploy → New deployment → Web app.");
}

/* Runs on every form submission (installed by setup) */
function onAnySubmit(e) {
  refreshAll();
}
/* Runs when a new row lands in the Ambassador response sheet */
function onAmbassadorRow() {
  syncAmbassadors_(SEND_AMBASSADOR_EMAIL);
  CacheService.getScriptCache().removeAll(["stats", "rows_ambassador"]);
}

/* Google's cache holds at most 100 KB per item, so bigger results are stored in pieces.
   Without this, large results were never cached and every dashboard load recalculated everything. */
function bigPut_(key, str, ttl) {
  const cache = CacheService.getScriptCache(), size = 30000;                  // characters; Urdu takes up to 3 bytes each, the limit is 100 KB
  try {
    if (str.length <= size) { cache.put(key, str, ttl); return; }
    const parts = {}, n = Math.ceil(str.length / size);
    if (n > 120) return;                                    // over ~3.6 MB: don't cache
    for (let i = 0; i < n; i++) parts[key + "#" + i] = str.slice(i * size, (i + 1) * size);
    cache.putAll(parts, ttl);
    cache.put(key, "#parts:" + n, ttl);
  } catch (e) { Logger.log("Cache " + key + ": " + e); }
}
function bigGet_(key) {
  const cache = CacheService.getScriptCache(), v = cache.get(key);
  if (!v || v.indexOf("#parts:") !== 0) return v;
  const n = Number(v.slice(7)), keys = [];
  for (let i = 0; i < n; i++) keys.push(key + "#" + i);
  const got = cache.getAll(keys);
  if (keys.some(k => got[k] == null)) return null;           // a piece expired: recalculate
  return keys.map(k => got[k]).join("");
}

/* Reads every form once and keeps the results ready, so the dashboard and portal open instantly.
   setup() runs this every 5 minutes; it also runs after each form submission. */
const CACHE_SECONDS = 6 * 3600;
function refreshAll() {
  syncAmbassadors_(SEND_AMBASSADOR_EMAIL);                  // catches any row the submit trigger missed
  Object.keys(TABS).forEach(k => readTab_(k, true));        // replaced in place, so nobody waits for the forms
  try { syncParticipants_(SEND_PARTICIPANT_EMAIL); } catch (e) { Logger.log("Participants: " + e); }
  try { continueReminders_(); } catch (e) { Logger.log("Reminders: " + e); }
  const cache = CacheService.getScriptCache();
  cache.remove("stats");
  stats_();
  try { formPeople_(true); } catch (e) { Logger.log("Registrations: " + e); }
  try { cache.remove("activity"); activity_(); } catch (e) { Logger.log("Activity: " + e); }   // keep the dashboard's login data ready
}

/* Run this ONCE by hand to email every existing ambassador their reference number,
   username and password. Skips anyone already emailed (Login Sent filled in).
   Gmail allows about 100 emails a day from a normal account; run again tomorrow if it stops. */
function emailLoginsToExistingAmbassadors() {
  const n = syncAmbassadors_(true, true);
  Logger.log("Emails sent: " + n + ". Remaining Gmail quota today: " + mailLeft_());
}

/* -------------------- participant logins -------------------- */
/* "Participant Logins" tab in this spreadsheet: one row per email that registered for the
   main event, a competition or the Talent Award. Username = their email; the password is made
   automatically. New participants are emailed their login within 5 minutes.
   Write "skip" in Status to never email someone. Clear Login Sent to email them again. */
const PART_TAB = "Participant Logins";
const PART_FORMS = { main: "Main Event", competitions: "Competitions", talent: "Talent Award" };
const MAIL_RESERVE = 10;   // always keep this many of Gmail's daily emails for new ambassadors
function partSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(PART_TAB);
  if (!sh) { sh = ss.insertSheet(PART_TAB); sh.appendRow(["Email", "Name", "Registered for", "Portal Password", "Login Sent", "Status"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 6).setFontWeight("bold"); }
  return sh;
}
function partRows_() {
  const v = partSheet_().getDataRange().getValues().slice(1);
  return v.filter(r => r[0]).map(r => ({ email: String(r[0]).trim().toLowerCase(), name: String(r[1] || ""), forms: String(r[2] || ""), pass: String(r[3] || "").trim(), status: String(r[5] || "").toLowerCase(), sent: r[4] || "" }));
}
/* Adds new participants, then emails anyone not yet emailed. Existing participants are only
   emailed after emailLoginsToExistingParticipants() has been run once. Returns emails sent. */
function syncParticipants_(sendEmail) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 0;
  try {
    const pr = PropertiesService.getScriptProperties(), first = !pr.getProperty("PART_INIT");
    const backfill = pr.getProperty("PART_BACKFILL") === "on";
    const sh = partSheet_(), rows = sh.getDataRange().getValues().slice(1).map(r => { r = r.slice(0, 6); while (r.length < 6) r.push(""); return r; });
    const at = {}; rows.forEach((r, i) => (at[String(r[0]).trim().toLowerCase()] = i));
    const before = rows.length, edits = [], fresh = new Set();
    Object.keys(PART_FORMS).forEach(k => readTab_(k).forEach(r => {
      if (!r.email || r.email.indexOf("@") < 0) return;
      let i = at[r.email];
      if (i === undefined) {
        i = at[r.email] = rows.length; rows.push([r.email, r.name || "", PART_FORMS[k], newPassword_(), "", ""]);
        if (!first) fresh.add(i);
      } else {
        const f = String(rows[i][2] || "");
        if (f.split(", ").indexOf(PART_FORMS[k]) < 0) { rows[i][2] = f ? f + ", " + PART_FORMS[k] : PART_FORMS[k]; if (i < before) edits.push([i, 2]); }
        if (!rows[i][1] && r.name) { rows[i][1] = r.name; if (i < before) edits.push([i, 1]); }
        if (!String(rows[i][3]).trim()) { rows[i][3] = newPassword_(); if (i < before) edits.push([i, 3]); }
      }
    }));
    if (rows.length > before) sh.getRange(before + 2, 1, rows.length - before, 6).setValues(rows.slice(before));
    edits.forEach(([i, c]) => sh.getRange(i + 2, c + 1).setValue(rows[i][c]));
    if (first) pr.setProperty("PART_INIT", String(Date.now()));
    let sent = 0;
    if (sendEmail) rows.forEach((r, i) => {
      if (r[4] || /skip|stop/i.test(String(r[5])) || !(backfill || fresh.has(i))) return;
      if (mailLeft_() <= MAIL_RESERVE) return;
      if (sendParticipantEmail_(r[0], r[1], r[3], r[2])) { r[4] = new Date(); sh.getRange(i + 2, 5).setValue(r[4]); sent++; }
    });
    if (backfill && rows.every(r => r[4] || /skip|stop/i.test(String(r[5])))) pr.deleteProperty("PART_BACKFILL");
    return sent;
  } finally { lock.releaseLock(); }
}
/* Run this ONCE by hand to email every existing participant their login. Gmail allows about
   100 emails a day; whoever is left is emailed automatically over the next days. */
function emailLoginsToExistingParticipants() {
  PropertiesService.getScriptProperties().setProperty("PART_BACKFILL", "on");
  const n = syncParticipants_(true);
  const left = partSheet_().getDataRange().getValues().slice(1).filter(r => r[0] && !r[4] && !/skip|stop/i.test(String(r[5]))).length;
  Logger.log("Emails sent: " + n + ". Still to send: " + left + (left ? " (sent automatically when Gmail's daily limit resets)" : "") + ".");
}
function sendParticipantEmail_(to, name, pass, forms) {
  try {
    const portal = SITE_URL + "portal.html";
    mail_({
      to: String(to).trim(),
      subject: "Your Nuqta-e-Aghaz Portal Login",
      htmlBody: "Assalam o Alaikum " + (name || "") + ",<br><br>Thank you for registering for Nuqta-e-Aghaz 2026" + (forms ? " (" + forms + ")" : "") + ". " +
        "Your personal portal shows what you've registered for, plus event updates and announcements from the team.<br><br>" +
        "<table style='border-collapse:collapse;font-size:15px'>" +
        "<tr><td style='padding:4px 14px 4px 0'>Username</td><td><b>" + to + "</b></td></tr>" +
        "<tr><td style='padding:4px 14px 4px 0'>Password</td><td><b style='font-family:monospace;font-size:16px'>" + pass + "</b></td></tr>" +
        "<tr><td style='padding:4px 14px 4px 0'>Sign in here</td><td><a href='" + portal + "'>" + portal + "</a></td></tr></table><br>" +
        "Please don't share your password.<br><br>— Team Nuqta-e-Aghaz",
    });
    return true;
  } catch (err) { Logger.log("Email failed: " + err); return false; }
}

/* -------------------- SENDING EMAIL: Hostinger mailbox first, then Gmail, then Brevo -------------------- */
/* Hostinger is optional. To switch it on: Project Settings → Script properties → add HOSTINGER_MAIL_TOKEN
   (hPanel → Emails → your domain → Agentic Mail → API access). The token is never written in this file. */
/* Brevo is optional. To switch it on: Project Settings → Script properties → add BREVO_KEY (your Brevo API key)
   and BREVO_SENDER (the sender email verified in Brevo). The key is never written in this file. */
const BREVO_DAILY = 300;
const HOSTINGER_DAILY = 900;       // Starter Business Email allows 1000 a day, received mail included
const HOSTINGER_API = "https://api.mail.hostinger.com/api/v1/";
function hostinger_() { return String(PropertiesService.getScriptProperties().getProperty("HOSTINGER_MAIL_TOKEN") || "").trim(); }
function count_(key) {
  const v = String(PropertiesService.getScriptProperties().getProperty(key) || "").split(":");
  return v[0] === new Date().toISOString().slice(0, 10) ? Number(v[1]) || 0 : 0;
}
function counted_(key) { PropertiesService.getScriptProperties().setProperty(key, new Date().toISOString().slice(0, 10) + ":" + (count_(key) + 1)); }
/* The mailbox the token belongs to (remembered for this token only) */
function mailbox_(token) {
  const pr = PropertiesService.getScriptProperties(), saved = String(pr.getProperty("HOSTINGER_MAILBOX") || "").split(":");
  const mark = token.slice(-6);
  if (saved[0] === mark && saved[1]) return { id: saved[1], address: saved[2] };
  const res = UrlFetchApp.fetch(HOSTINGER_API + "me", { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error("Hostinger " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  const list = JSON.parse(res.getContentText()).data.mailboxes, want = String(pr.getProperty("HOSTINGER_SENDER") || "").trim().toLowerCase();
  const box = list.filter(x => !want || String(x.address).toLowerCase() === want)[0];
  if (!box) throw new Error("Hostinger: no mailbox for this token");
  pr.setProperty("HOSTINGER_MAILBOX", mark + ":" + box.resourceId + ":" + box.address);
  return { id: box.resourceId, address: box.address };
}
function hostingerSend_(token, m) {
  const body = { to: [String(m.to).trim()], displayName: m.name || "Nuqta-e-Aghaz", subject: m.subject };
  if (m.htmlBody) body.html = m.htmlBody; else body.text = m.body;
  if (m.inlineImages && m.inlineImages.qr) body.attachments = [{ filename: "ticket.png", contentType: "image/png", cid: "qr", encoding: "base64", content: Utilities.base64Encode(m.inlineImages.qr.getBytes()) }];
  const res = UrlFetchApp.fetch(HOSTINGER_API + "mailboxes/" + mailbox_(token).id + "/send", { method: "post", contentType: "application/json", headers: { Authorization: "Bearer " + token }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error("Hostinger " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  counted_("HOSTINGER_COUNT");
}
/* Run once from the editor after adding HOSTINGER_MAIL_TOKEN: a test email is sent from the mailbox to itself. */
function testHostinger() {
  const t = hostinger_();
  if (!t) return Logger.log("Add HOSTINGER_MAIL_TOKEN in Project Settings, Script properties, first.");
  const box = mailbox_(t);
  hostingerSend_(t, { to: box.address, subject: "Nuqta-e-Aghaz: Hostinger email is connected", body: "This test was sent from your website system." });
  Logger.log("Sent from and to " + box.address);
}
function brevo_() {
  const pr = PropertiesService.getScriptProperties(), key = String(pr.getProperty("BREVO_KEY") || "").trim(), from = String(pr.getProperty("BREVO_SENDER") || "").trim();
  return key && from ? { key, from } : null;
}
function mailLeft_() {
  return MailApp.getRemainingDailyQuota() + (brevo_() ? Math.max(0, BREVO_DAILY - count_("BREVO_COUNT")) : 0) +
    (hostinger_() ? Math.max(0, HOSTINGER_DAILY - count_("HOSTINGER_COUNT")) : 0);
}
/* If Hostinger is switched off, full or refuses an email, it goes through Gmail, then Brevo. */
function mail_(m) {
  const t = hostinger_();
  if (t && count_("HOSTINGER_COUNT") < HOSTINGER_DAILY) {
    try { return hostingerSend_(t, m); } catch (e) { Logger.log("Hostinger email failed: " + e); }
  }
  const b = MailApp.getRemainingDailyQuota() > 0 ? null : brevo_();
  if (!b) return MailApp.sendEmail(m);
  brevoSend_(b, m);
}
function brevoSend_(b, m) {
  const body = { sender: { email: b.from, name: m.name || "Nuqta-e-Aghaz" }, to: [{ email: String(m.to).trim() }], subject: m.subject };
  if (m.htmlBody) body.htmlContent = m.htmlBody; else body.textContent = m.body;
  if (m.inlineImages && m.inlineImages.qr) {          // Brevo has no inline pictures: attach the QR instead
    body.htmlContent = body.htmlContent.replace(/<img src='cid:qr'[^>]*>/, "Your QR code is attached to this email.");
    body.attachment = [{ name: "ticket.png", content: Utilities.base64Encode(m.inlineImages.qr.getBytes()) }];
  }
  const res = UrlFetchApp.fetch("https://api.brevo.com/v3/smtp/email", { method: "post", contentType: "application/json", headers: { "api-key": b.key }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error("Brevo " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  counted_("BREVO_COUNT");
}
/* Run once from the editor after adding the two properties: a test email goes to your sender address through Brevo. */
function testBrevo() {
  const b = brevo_();
  if (!b) return Logger.log("Add BREVO_KEY and BREVO_SENDER in Project Settings, Script properties, first.");
  brevoSend_(b, { to: b.from, subject: "Nuqta-e-Aghaz: Brevo backup is working", body: "This test was sent through Brevo." });
  Logger.log("Sent. Check the inbox (and spam) of " + b.from);
}

/* -------------------- ambassador reference numbers -------------------- */
/* The Ambassador form's response sheet is the source of truth:
   - Reference Number: numbers you typed by hand are kept as they are. Every new row gets
     the next number after the highest one (NEA40 → NEA41 …). Numbers are never reused or changed.
   - Only UET students get a number: their campus must be one of the form's campus options.
     Anyone who picked "Other" (e.g. UOL City Campus) gets Status "Not UET - no ambassador number".
   - Status: write "rejected" to remove someone. Repeat sign-ups (same email, WhatsApp
     number or UET registration number as an earlier row) get "Duplicate of NEAxx" and no number.
   - Portal Password: made automatically. Username = the reference number.
   - Login Sent: when the login email went out. Clear it to send the email again. */
const AMB_COLS = { ref: "Reference Number", pass: "Portal Password", sent: "Login Sent", status: "Status" };
function ambSheet_() {
  const ss = SpreadsheetApp.openById(FormApp.openById(FORM_IDS.ambassador).getDestinationId());
  const id = FORM_IDS.ambassador;
  return ss.getSheets().find(s => String(s.getFormUrl() || "").indexOf(id) >= 0)
      || ss.getSheets().find(s => /timestamp/i.test(String(s.getRange(1, 1).getValue()))) || ss.getSheets()[0];
}
/* Finds (or creates) the columns the script needs; returns 0-based indexes */
function ambColumns_(sh, head, data) {
  const H = head.map(h => String(h).trim());
  const find = re => H.findIndex(h => re.test(h));
  let ref = find(/^ref(erence)?\s*(no|number|#|code)?\.?$|reference/i);
  if (ref < 0) ref = H.findIndex((h, c) => !/timestamp|email/i.test(h) && data.some(r => /^NEA\s*-?\d+$/i.test(String(r[c]).trim())));
  if (ref >= 0 && H[ref] !== AMB_COLS.ref) sh.getRange(1, ref + 1).setValue(AMB_COLS.ref);
  const idx = { ref, email: find(/e-?mail/i), name: find(/^(full\s*)?name/i), phone: find(/phone|whats\s*app|mobile|contact/i),
    reg: find(/registration\s*(no|number)|roll/i), campus: find(/campus|universit/i), pass: find(/^portal password$/i), sent: find(/^login sent$/i), status: find(/^status$/i), ts: find(/^timestamp$/i) };
  ["ref", "pass", "sent", "status"].forEach(k => {
    if (idx[k] >= 0) return;
    const c = sh.getLastColumn() + 1;
    sh.getRange(1, c).setValue(AMB_COLS[k]).setFontWeight("bold");
    idx[k] = c - 1;
  });
  return idx;
}
function refKey_(s) {                         // NEA07, nea-7, "7" and NEA007 all mean the same ambassador
  const m = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^[A-Z]*?0*(\d+)$/);
  return m ? "#" + Number(m[1]) : "";
}
function newPassword_() {
  const a = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let p = ""; for (let i = 0; i < 8; i++) p += a[Math.floor(Math.random() * a.length)];
  return p;
}
/* Numbers new rows, flags duplicates, makes passwords and (optionally) sends login emails.
   Safe to run any number of times. Returns how many emails were sent. */
function syncAmbassadors_(sendEmail, includeOld) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 0;
  try {
    const sh = ambSheet_(), all = sh.getDataRange().getValues();
    if (all.length < 2) return 0;
    const data = all.slice(1), C = ambColumns_(sh, all[0], data);
    const width = Math.max(sh.getLastColumn(), all[0].length);
    const rows = data.map(r => { r = r.slice(); while (r.length < width) r.push(""); return r; });
    const cell = (r, k) => C[k] >= 0 ? String(r[C[k]] == null ? "" : r[C[k]]).trim() : "";
    // format of the highest existing number decides the next one (NEA40 → NEA41)
    let best = { prefix: CODE_PREFIX, n: 0, width: CODE_DIGITS };
    rows.forEach(r => { const m = cell(r, "ref").match(/^(.*?)(\d+)$/); if (m && +m[2] > best.n) best = { prefix: m[1], n: +m[2], width: m[2].length }; });
    const used = new Set(rows.map(r => refKey_(cell(r, "ref"))).filter(Boolean));
    const from = includeOld ? 0 : Number(PropertiesService.getScriptProperties().getProperty("LOGIN_EMAILS_FROM") || Date.now());
    const seen = {}, keysOf = r => {
      const k = [], e = cell(r, "email").toLowerCase(), p = cell(r, "phone").replace(/\D/g, "").slice(-10), g = cell(r, "reg").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (e) k.push("e:" + e); if (p.length >= 7) k.push("p:" + p); if (g.length >= 4) k.push("g:" + g);
      return k;
    };
    // Only UET students are ambassadors: the campus must be one of the form's own options
    // (Main Campus, KSK Campus, UET RCET Campus …). An "Other" answer such as "UOL City Campus" gets no number.
    const uetCampuses = campusChoices_();
    const isUet = r => {
      const c = cell(r, "campus"), all = (c + " " + cell(r, "reg")).toLowerCase();
      if (/not\s+(in|from|of)\s+uet/.test(all)) return false;
      return !c || !uetCampuses.length || uetCampuses.indexOf(c.toLowerCase()) >= 0 || /\buet\b/i.test(c);
    };
    let sent = 0;
    const edits = [], set = (r, k, v) => { r[C[k]] = v; edits.push([rows.indexOf(r), C[k], v]); };
    rows.forEach(r => {
      const status = cell(r, "status").toLowerCase(), keys = keysOf(r);
      let ref = cell(r, "ref");
      if (/reject/.test(status)) return;
      if (!ref && !isUet(r)) {                              // not a UET student: never numbered
        if (!status) set(r, "status", "Not UET - no ambassador number");
        return;
      }
      const firstRef = keys.map(k => seen[k]).find(Boolean);
      if (!ref && firstRef) {                               // repeat sign-up: no new number
        if (!status) set(r, "status", "Duplicate of " + firstRef);
        if (sendEmail && !cell(r, "sent") && r[C.ts] instanceof Date && r[C.ts].getTime() > from && mailLeft_() > 0) {
          const orig = rows.find(o => cell(o, "ref") === firstRef);
          if (sendLoginEmail_(cell(r, "email"), cell(r, "name"), firstRef, orig ? cell(orig, "pass") : "", true)) { set(r, "sent", new Date()); sent++; }
        }
        return;
      }
      if (/^duplicate|not uet/.test(status)) return;        // the team marked it by hand
      if (!ref) {
        do { best.n++; ref = best.prefix + String(best.n).padStart(best.width, "0"); } while (used.has(refKey_(ref)));
        used.add(refKey_(ref)); set(r, "ref", ref);
      }
      keys.forEach(k => { if (!seen[k]) seen[k] = ref; });
      if (!cell(r, "pass")) set(r, "pass", newPassword_());
      const isNew = r[C.ts] instanceof Date ? r[C.ts].getTime() > from : includeOld;
      if (sendEmail && isNew && !cell(r, "sent") && cell(r, "email") && mailLeft_() > 0) {
        if (sendLoginEmail_(cell(r, "email"), cell(r, "name"), ref, cell(r, "pass"), false)) { set(r, "sent", new Date()); sent++; }
      }
    });
    // write only the cells that changed: reference numbers already in the sheet are never rewritten
    edits.forEach(([i, c, v]) => sh.getRange(i + 2, c + 1).setValue(v));
    return sent;
  } finally { lock.releaseLock(); }
}
/* The campus options listed in the Ambassador form (lower-case) */
function campusChoices_() {
  try {
    const it = FormApp.openById(FORM_IDS.ambassador).getItems().find(i => /campus|universit/i.test(i.getTitle()));
    if (!it) return [];
    const t = it.getType(), T = FormApp.ItemType;
    const q = t === T.MULTIPLE_CHOICE ? it.asMultipleChoiceItem() : t === T.LIST ? it.asListItem() : t === T.CHECKBOX ? it.asCheckboxItem() : null;
    return q ? q.getChoices().map(c => String(c.getValue()).trim().toLowerCase()) : [];
  } catch (e) { return []; }
}
/* Reference number, password and status for every ambassador, keyed by email */
function ambRows_() {
  const sh = ambSheet_(), all = sh.getDataRange().getValues();
  if (all.length < 2) return [];
  const H = all[0].map(h => String(h).trim()), f = re => H.findIndex(h => re.test(h));
  const c = { ref: f(/^reference number$/i), pass: f(/^portal password$/i), status: f(/^status$/i), email: f(/e-?mail/i), name: f(/^(full\s*)?name/i), sent: f(/^login sent$/i) };
  const v = (r, k) => c[k] >= 0 ? String(r[c[k]] == null ? "" : r[c[k]]).trim() : "";
  return all.slice(1).map(r => ({ email: v(r, "email").toLowerCase(), name: v(r, "name"), code: v(r, "ref"), pass: v(r, "pass"), status: v(r, "status").toLowerCase(),
      sent: c.sent >= 0 ? r[c.sent] : "" }))
    .filter(a => a.email && a.code && !/reject|duplicate/.test(a.status));
}
function sendLoginEmail_(to, name, ref, pass, duplicate) {
  try {
    const link = SITE_URL + "index.html?ref=" + encodeURIComponent(ref), portal = SITE_URL + "portal.html";
    const intro = duplicate
      ? "You have already registered as a Nuqta-e-Aghaz Campus Ambassador, so we have not created a second entry. Here are your existing details:"
      : "Welcome to the Nuqta-e-Aghaz Campus Ambassador Program! Here are your details:";
    mail_({
      to: String(to).trim(),
      subject: (duplicate ? "You're already registered: " : "Your Nuqta-e-Aghaz Ambassador Login: ") + ref,
      htmlBody: "Assalam o Alaikum " + (name || "") + ",<br><br>" + intro + "<br><br>" +
        "<table style='border-collapse:collapse;font-size:15px'>" +
        "<tr><td style='padding:4px 14px 4px 0'>Reference number</td><td><b style='font-size:18px'>" + ref + "</b></td></tr>" +
        "<tr><td style='padding:4px 14px 4px 0'>Portal username</td><td><b>" + ref + "</b></td></tr>" +
        (pass ? "<tr><td style='padding:4px 14px 4px 0'>Portal password</td><td><b style='font-family:monospace;font-size:16px'>" + pass + "</b></td></tr>" : "") +
        "<tr><td style='padding:4px 14px 4px 0'>Sign in here</td><td><a href='" + portal + "'>" + portal + "</a></td></tr></table><br>" +
        "Your referral link: <a href='" + link + "'>" + link + "</a><br>" +
        "Ask friends to enter <b>" + ref + "</b> in the \"Ambassador Referral Code\" field, or share your link and it is filled in for them. " +
        "Your portal shows your referrals and rank.<br><br>Please don't share your password.<br><br>— Team Nuqta-e-Aghaz",
    });
    return true;
  } catch (err) { Logger.log("Email failed: " + err); return false; }
}

/* -------------------- reading the forms -------------------- */
function readForm_(key) {
  const id = FORM_IDS[key];
  if (!id) return [];
  const items = FormApp.openById(id).getResponses();
  return items.map(resp => {
    const o = { ts: resp.getTimestamp(), email: String(resp.getRespondentEmail() || "").trim().toLowerCase(), name: "", phone: "", ref: "", comp: "", uni: "" };
    resp.getItemResponses().forEach(ir => {
      const t = ir.getItem().getTitle(), raw = ir.getResponse(), v = String(Array.isArray(raw) ? raw.join(", ") : raw == null ? "" : raw).trim();
      if (!o.email && COL.email.test(t)) o.email = v.toLowerCase();
      else if (!o.name && COL.name.test(t) && !COL.uni.test(t)) o.name = v;
      else if (!o.phone && COL.phone.test(t)) o.phone = v.replace(/\D/g, "");
      else if (!o.ref && COL.ref.test(t)) o.ref = v.toUpperCase();
      else if (!o.comp && COL.comp.test(t)) o.comp = v;
      else if (!o.uni && COL.uni.test(t)) o.uni = v;
    });
    return o;
  });
}
/* Rows for one form, with ambassador codes attached; cached for 2 minutes */
const ROWS_MEMO_ = {};                                        // each list is loaded once per request
function readTab_(key, force) {
  if (!force && ROWS_MEMO_[key]) return ROWS_MEMO_[key];
  const hit = !force && bigGet_("rows_" + key);
  let rows;
  if (hit) rows = JSON.parse(hit).map(r => (r.ts = new Date(r.ts), r));
  else {
    rows = readForm_(key);
    bigPut_("rows_" + key, JSON.stringify(rows), CACHE_SECONDS);
  }
  if (key === "ambassador") {
    const byEmail = {}; ambRows_().forEach(c => (byEmail[c.email] = c));
    rows = rows.filter(r => byEmail[r.email]).map(r => Object.assign({}, r, { code: byEmail[r.email].code }));
  }
  return (ROWS_MEMO_[key] = rows);
}
function compsOf_(s) { return COMPETITIONS.filter(c => c[1].test(s)).map(c => c[0]); }
function dayKey_(d) { return Utilities.formatDate(d, "Asia/Karachi", "yyyy-MM-dd"); }

/* -------------------- STATS (dashboard) -------------------- */
function stats_() {
  const cache = CacheService.getScriptCache(), hit = bigGet_("stats");
  if (hit) return JSON.parse(hit);
  const D = {}; Object.keys(TABS).forEach(k => (D[k] = readTab_(k)));
  const mainEmails = new Set(D.main.map(r => r.email).filter(Boolean));
  const uniq = rows => { const s = new Set(); return rows.filter(r => { const k = r.email || r.phone || r.name; if (!k || s.has(k)) return false; s.add(k); return true; }); };
  const cross = rows => { const u = uniq(rows); return { total: u.length, inMain: u.filter(r => r.email && mainEmails.has(r.email)).length }; };

  const amb = uniq(D.ambassador).filter(a => a.code);
  const byCode = {}; amb.forEach(a => (byCode[refKey_(a.code)] = { code: a.code, name: a.name, university: a.uni, main: 0, competitions: 0, talent: 0, total: 0 }));
  let invalid = 0;
  [["main", D.main], ["competitions", D.competitions], ["talent", D.talent]].forEach(([k, rows]) => uniq(rows).forEach(r => {
    if (!r.ref) return;
    const a = byCode[refKey_(r.ref)];
    if (a) { a[k]++; a.total++; } else invalid++;
  }));
  const leaderboard = Object.values(byCode).sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));

  const compCount = {}; COMPETITIONS.forEach(c => (compCount[c[0]] = 0));
  let entries = 0;
  uniq(D.competitions).forEach(r => compsOf_(r.comp).forEach(c => { compCount[c]++; entries++; }));

  const uniCount = {};
  uniq(D.main).forEach(r => { const u = r.uni || "Not specified"; uniCount[u] = (uniCount[u] || 0) + 1; });

  const timeline = [], all = [].concat(D.main, D.ambassador, D.competitions, D.talent, D.stall);
  for (let i = 29; i >= 0; i--) {
    const k = dayKey_(new Date(Date.now() - i * 864e5));
    timeline.push({ date: k, main: D.main.filter(r => dayKey_(r.ts) === k).length, all: all.filter(r => dayKey_(r.ts) === k).length });
  }
  const label = { main: "Main event", ambassador: "Ambassador", competitions: "Competition", talent: "Talent award", stall: "Stall" };
  const recent = [];
  Object.keys(TABS).forEach(k => D[k].slice(-10).forEach(r => recent.push({ ts: r.ts, name: r.name || r.email, type: label[k], university: r.uni, ref: r.ref })));
  recent.sort((a, b) => b.ts - a.ts);

  const out = {
    generatedAt: new Date().toISOString(),
    totals: { main: uniq(D.main).length, ambassadors: amb.length, referred: uniq(D.main).filter(r => r.ref && byCode[refKey_(r.ref)]).length,
      competitionPeople: uniq(D.competitions).length, competitionEntries: entries, talent: uniq(D.talent).length, stalls: uniq(D.stall).length },
    crossover: { ambassadors: cross(D.ambassador), competitions: cross(D.competitions), talent: cross(D.talent), stalls: cross(D.stall) },
    competitions: Object.keys(compCount).map(n => ({ name: n, count: compCount[n] })),
    universities: Object.keys(uniCount).map(n => ({ name: n, count: uniCount[n] })).sort((a, b) => b.count - a.count).slice(0, 12),
    timeline, leaderboard, recent: recent.slice(0, 12), invalidRefs: invalid, announcements: readAnn_(),
  };
  bigPut_("stats", JSON.stringify(out), CACHE_SECONDS);
  return out;
}

/* -------------------- PORTAL -------------------- */
/* Sign-in. Ambassadors: reference number (or email) + the password we emailed them.
   Everyone else: email + last 4 digits of their phone number.
   Returns a signed token that the portal uses for 14 days. */
function login_(user, pass, via) {
  const r = checkLogin_(user, pass);
  if (r.ok && r.profile) { logActivity_(r.profile.email, "login", via); const a = findAccount_(r.profile.email); r.username = (a && a.code) || r.profile.email; }
  return r;
}
function checkLogin_(user, pass) {
  user = String(user || "").trim(); pass = String(pass || "").trim();
  if (!user || !pass) return { ok: false, message: "Enter your username and password." };
  const key = refKey_(user), em = user.toLowerCase();
  const amb = ambRows_().find(a => (key && /^[A-Z]*-?\d+$/i.test(user.replace(/\s/g, "")) && refKey_(a.code) === key) || a.email === em);
  if (amb && amb.pass && amb.pass === pass) return portalWithToken_(amb.email);
  const part = /@/.test(em) && partRows_().find(p => p.email === em);
  if (part && part.pass && part.pass === pass) return portalWithToken_(part.email);
  if (/@/.test(em) && /^\d{4}$/.test(pass)) {
    const r = portal_(em, pass);
    return r.ok ? Object.assign(r, { token: token_(em) }) : r;
  }
  return { ok: false, message: amb || part ? "Wrong password. Check the email we sent you after you registered." : "We couldn't find that username. Ambassadors: use your reference number (e.g. NEA07). Others: use your email." };
}
/* -------------------- PASSWORDS: reset + change -------------------- */
/* Forgot password: we email a 6-digit code (valid 15 minutes) to the account's email; with the code
   they choose a new password. Signed-in people can also change their password in the portal.
   The new password is written to the same "Portal Password" column the login uses. */
function findAccount_(user) {
  user = String(user || "").trim();
  const key = refKey_(user), em = user.toLowerCase();
  const amb = ambRows_().find(a => (key && /^[A-Z]*-?\d+$/i.test(user.replace(/\s/g, "")) && refKey_(a.code) === key) || a.email === em);
  if (amb) return { email: amb.email, name: amb.name, code: amb.code };
  const part = /@/.test(em) && partRows_().find(p => p.email === em && !/skip|stop/.test(p.status));
  return part ? { email: part.email, name: part.name, code: "" } : null;
}
function checkNewPassword_(pass) {
  pass = String(pass || "");
  if (pass.length < 6) return "Use at least 6 characters for your password.";
  if (pass.length > 64) return "Please keep your password under 64 characters.";
  if (/^\s|\s$/.test(pass)) return "Your password can't start or end with a space.";
  return "";
}
function setPassword_(email, pass) {
  email = String(email || "").toLowerCase();
  let n = 0;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    // ambassadors: every numbered row with this email
    const sh = ambSheet_(), all = sh.getDataRange().getValues(), H = all[0].map(h => String(h).trim()), f = re => H.findIndex(h => re.test(h));
    const c = { email: f(/e-?mail/i), pass: f(/^portal password$/i), ref: f(/^reference number$/i), status: f(/^status$/i) };
    if (c.email >= 0 && c.pass >= 0) all.slice(1).forEach((r, i) => {
      if (String(r[c.email]).trim().toLowerCase() !== email || (c.ref >= 0 && !String(r[c.ref]).trim())) return;
      if (c.status >= 0 && /reject|duplicate/i.test(String(r[c.status]))) return;
      sh.getRange(i + 2, c.pass + 1).setNumberFormat("@").setValue(pass); n++;
    });
    // participants
    const ps = partSheet_(), rows = ps.getDataRange().getValues();
    rows.slice(1).forEach((r, i) => { if (String(r[0]).trim().toLowerCase() === email) { ps.getRange(i + 2, 4).setNumberFormat("@").setValue(pass); n++; } });
  } finally { lock.releaseLock(); }
  return n;
}
const mask_ = em => String(em).replace(/^(.{1,2})[^@]*(@.*)$/, (m, a, b) => a + "•••" + b);
function resetRequest_(user) {
  const acct = findAccount_(user);
  if (!acct) return { ok: false, message: "We couldn't find that username. Ambassadors: use your reference number (e.g. NEA07). Others: use your registered email." };
  const cache = CacheService.getScriptCache(), rk = "resetn_" + acct.email, n = Number(cache.get(rk) || 0);
  if (n >= 3) return { ok: false, message: "We've already sent you several codes. Please check your email (and the Spam folder) or try again in an hour." };
  if (mailLeft_() < 1) return { ok: false, message: "We can't send emails right now. Please try again tomorrow or message us on WhatsApp." };
  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put("reset_" + acct.email, JSON.stringify({ code, tries: 0 }), 900);
  cache.put(rk, String(n + 1), 3600);
  mail_({ to: acct.email, subject: "Your Nuqta-e-Aghaz password reset code: " + code, name: "Nuqta-e-Aghaz",
    htmlBody: "Assalam o Alaikum " + String(acct.name || "").replace(/</g, "&lt;") + ",<br><br>Your code to reset your portal password is:<br><br>" +
      "<b style='font-size:26px;letter-spacing:4px'>" + code + "</b><br><br>It works for 15 minutes. If you didn't ask for this, ignore this email; your password stays the same." +
      "<br><br>Portal: <a href='" + SITE_URL + "portal.html'>" + SITE_URL + "portal.html</a><br><br>— Team Nuqta-e-Aghaz" });
  return { ok: true, sentTo: mask_(acct.email) };
}
function resetConfirm_(user, code, pass, via) {
  const acct = findAccount_(user);
  if (!acct) return { ok: false, message: "We couldn't find that username." };
  const cache = CacheService.getScriptCache(), k = "reset_" + acct.email, saved = JSON.parse(cache.get(k) || "null");
  if (!saved) return { ok: false, message: "This code has expired. Ask for a new code." };
  if (String(code || "").replace(/\D/g, "") !== saved.code) {
    saved.tries++;
    if (saved.tries >= 5) { cache.remove(k); return { ok: false, message: "Too many wrong codes. Ask for a new code." }; }
    cache.put(k, JSON.stringify(saved), 900);
    return { ok: false, message: "That code is not correct. Check the latest email from us." };
  }
  const bad = checkNewPassword_(pass);
  if (bad) return { ok: false, message: bad };
  if (!setPassword_(acct.email, String(pass))) return { ok: false, message: "We couldn't update your password. Please message us on WhatsApp." };
  cache.remove(k); cache.remove("resetn_" + acct.email);
  logActivity_(acct.email, "login", via);
  return Object.assign(portalWithToken_(acct.email), { username: acct.code || acct.email });
}
function changePassword_(token, pass) {
  const email = fromToken_(token);
  if (!email) return { ok: false, expired: true, message: "Please sign in again." };
  const bad = checkNewPassword_(pass);
  if (bad) return { ok: false, message: bad };
  const acct = findAccount_(email) || {};
  if (acct.code && !strongToken_(token)) return { ok: false, message: "For your students' safety, sign out and use Forgot password to set a new password." };
  if (!setPassword_(email, String(pass))) return { ok: false, message: "We couldn't update your password. Please message us on WhatsApp." };
  return { ok: true, username: acct.code || email };
}
function portalWithToken_(email) { const r = portalData_(email, true); return r.ok ? Object.assign(r, { token: token_(email, true) }) : r; }
function secret_() {
  const pr = PropertiesService.getScriptProperties();
  let s = pr.getProperty("TOKEN_SECRET");
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); pr.setProperty("TOKEN_SECRET", s); }
  return s;
}
function sign_(txt) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(txt, secret_())).replace(/=+$/, ""); }
/* Sessions opened before the "My students" update (3 Dec 2026, 8:45 AM) keep full access until they expire (14 days) */
const KEEP_SIGNED_IN_BEFORE = Date.parse("2026-12-03T08:45:00+05:00") + 14 * 864e5;
/* strong = signed in with a password or an emailed code, not just email + phone digits */
function token_(email, strong) { const body = Utilities.base64EncodeWebSafe(email + "|" + (Date.now() + 14 * 864e5) + (strong ? "|s" : "")).replace(/=+$/, ""); return body + "." + sign_(body); }
function fromToken_(t) {
  const [body, sig] = String(t || "").split(".");
  if (!body || sig !== sign_(body)) return "";
  const pad = body + "===".slice((body.length + 3) % 4);
  const [email, exp] = Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString().split("|");
  return Number(exp) > Date.now() ? email : "";
}
function tokenParts_(t) {
  if (!fromToken_(t)) return [];
  const body = String(t).split(".")[0], pad = body + "===".slice((body.length + 3) % 4);
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString().split("|");
}
const passwordToken_ = t => tokenParts_(t)[2] === "s";
function strongToken_(t) { return passwordToken_(t) || Number(tokenParts_(t)[1]) < KEEP_SIGNED_IN_BEFORE; }      // nobody already signed in has to sign out
/* Did they type THIS code? NEA07, nea-7 and 7 count; another prefix such as CS7 does not */
function usedCode_(typed, code) {
  const part = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^([A-Z]*?)0*(\d+)$/), t = part(typed), c = part(code);
  return !!(t && c && t[2] === c[2] && (!t[1] || t[1] === c[1]));
}
/* An ambassador's students: everyone who typed their code, with the payment status */
function referred_(code) {
  const key = refKey_(code), pay = payRows_(), people = {};
  if (!key) return [];
  [["main", "Main event"], ["competitions", "Competition"], ["talent", "Talent award"]].forEach(a => readTab_(a[0]).forEach(r => {
    if (!r.ref || !usedCode_(r.ref, code)) return;
    const id = r.email || (r.phone ? "p:" + r.phone.slice(-10) : ""), k = id || "n:" + r.name + r.ts;
    const x = pay[id], status = x && (x.status === "Confirmed" || x.status === "Rejected") ? x.status : "Pending";
    const p = people[k] || (people[k] = { name: "", phone: "", university: "", forms: [], ts: "", status, reason: status === "Rejected" ? x.note : "" });
    p.name = p.name || r.name; p.phone = p.phone || r.phone; p.university = p.university || r.uni;
    if (p.forms.indexOf(a[1]) < 0) p.forms.push(a[1]);
    const ts = iso_(r.ts); if (ts > p.ts) p.ts = ts;
  }));
  return Object.keys(people).map(k => people[k]).sort((a, b) => b.ts.localeCompare(a.ts));
}
function portal_(email, phone4) {
  email = String(email || "").trim().toLowerCase(); phone4 = String(phone4 || "").replace(/\D/g, "");
  if (!email || phone4.length !== 4) return { ok: false, message: "Enter your email and the last 4 digits of your phone." };
  const mine = [].concat.apply([], Object.keys(TABS).map(k => readTab_(k).filter(r => r.email === email)));
  if (!mine.length) return { ok: false, message: "No registration found for this email. Use the email you entered in the form." };
  if (!mine.some(r => r.phone && r.phone.slice(-4) === phone4)) return { ok: false, message: "Those phone digits don't match our records." };
  return portalData_(email);
}
function portalData_(email, strong) {
  const D = {}; Object.keys(TABS).forEach(k => (D[k] = readTab_(k).filter(r => r.email === email)));
  const mine = [].concat(D.main, D.ambassador, D.competitions, D.talent, D.stall);
  if (!mine.length) return { ok: false, message: "No registration found for this account." };
  const named = mine.find(r => r.name) || {}, unied = mine.find(r => r.uni) || {};
  let ambassador = null;
  if (D.ambassador.length && D.ambassador[0].code) {
    const s = stats_(), i = s.leaderboard.findIndex(a => a.code === D.ambassador[0].code), a = s.leaderboard[i];
    ambassador = { code: D.ambassador[0].code, rank: a && a.total > 0 ? i + 1 : null, of: s.leaderboard.length,
      referrals: a ? { main: a.main, competitions: a.competitions, talent: a.talent, total: a.total } : { main: 0, competitions: 0, talent: 0, total: 0 } };
  }
  if (ambassador) ambassador.students = strong ? referred_(ambassador.code) : null;      // phone numbers: password sign-in only
  const comps = []; D.competitions.forEach(r => compsOf_(r.comp).forEach(c => comps.indexOf(c) < 0 && comps.push(c)));
  const roles = {
    main: { registered: D.main.length > 0, ts: D.main[0] ? D.main[0].ts : null },
    ambassador, competitions: comps, talent: { applied: D.talent.length > 0 }, stall: D.stall.length ? { booked: true } : null,
  };
  const aud = ["all", "email:" + email];
  if (roles.main.registered) aud.push("attendees");
  if (ambassador) aud.push("ambassadors");
  if (comps.length || D.competitions.length) aud.push("competitors");
  if (roles.talent.applied) aud.push("talent");
  if (roles.stall) aud.push("exhibitors");
  return { ok: true, profile: { name: named.name, email, university: unied.uni }, roles, payment: portalPayment_(email), announcements: readAnn_().filter(a => aud.indexOf(a.audience) >= 0),
    messages: readMessages_().filter(m => m.email === email) };
}

/* -------------------- REGISTRATIONS, PAYMENTS AND TICKETS -------------------- */
/* "Payments" tab: one row per person whose payment the team has reviewed or who came on the day.
   Status: Confirmed / Rejected / Pending. Nobody is stopped at the gate; it only records arrivals. */
const PAY_TAB = "Payments";
const PAY_HEAD = ["ID", "Name", "Status", "Amount", "Method", "Note", "Ticket Code", "Updated At", "Email Sent", "Checked In At", "Checked In By"];
function paySheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(PAY_TAB);
  if (!sh) { sh = ss.insertSheet(PAY_TAB); sh.appendRow(PAY_HEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, PAY_HEAD.length).setFontWeight("bold"); }
  return sh;
}
function payRows_() {
  const m = {};
  paySheet_().getDataRange().getValues().slice(1).forEach((r, i) => {
    if (!r[0]) return;
    m[String(r[0]).trim().toLowerCase()] = { row: i + 2, id: String(r[0]).trim().toLowerCase(), name: String(r[1]), status: String(r[2] || "Pending").trim(), amount: Number(r[3]) || 0,
      method: String(r[4]), note: String(r[5]), ticket: String(r[6]).trim().toUpperCase(), updatedAt: r[7] || "", emailSent: r[8] || "", checkedInAt: r[9] || "", checkedInBy: String(r[10] || "") };
  });
  return m;
}
/* Text typed by people is never allowed to run as a spreadsheet formula */
const safeCell_ = v => { v = String(v == null ? "" : v).slice(0, 500); return /^[=+\-@]/.test(v) ? "'" + v : v; };
function savePay_(p) {
  const sh = paySheet_(), row = [safeCell_(p.id), safeCell_(p.name), p.status, p.amount || "", safeCell_(p.method), safeCell_(p.note), p.ticket || "", p.updatedAt || "", p.emailSent || "", p.checkedInAt || "", safeCell_(p.checkedInBy)];
  if (p.row) sh.getRange(p.row, 1, 1, row.length).setValues([row]); else { sh.appendRow(row); p.row = sh.getLastRow(); }
  SpreadsheetApp.flush();
}
/* Everyone who filled any form, one entry per person (matched by email, else phone), with all their answers */
function registrations_() {
  const list = formPeople_();
  walkSheet_().getDataRange().getValues().slice(1).forEach(r => {          // walk-ins are read live, so adding one never makes the gate wait
    if (!r[0]) return;
    list.push({ id: String(r[0]), email: "", name: String(r[2]), phone: String(r[3]).replace(/\D/g, ""), university: String(r[4]), ref: "", types: ["Walk-in"], competitions: [],
      ts: iso_(r[1]), forms: [], refValid: false, expected: TICKET_FEE });
  });
  return list.sort((a, b) => b.ts.localeCompare(a.ts));
}
/* People from the Google Forms. Reading the forms is slow, so the saved copy is used and
   refreshAll replaces it in the background (force = true) without ever leaving it empty. */
function formPeople_(force) {
  const hit = !force && bigGet_("regs");
  if (hit) return JSON.parse(hit);
  const codes = new Set(ambRows_().map(a => refKey_(a.code)));
  const people = {};
  Object.keys(TABS).forEach(k => {
    if (!FORM_IDS[k]) return;
    const form = FormApp.openById(FORM_IDS[k]), meta = {};                // each question is looked up once, not once per answer
    form.getItems().forEach(i => (meta[i.getId()] = { t: i.getTitle(), file: i.getType() === FormApp.ItemType.FILE_UPLOAD }));
    form.getResponses().forEach(resp => {
      let email = String(resp.getRespondentEmail() || "").trim().toLowerCase(), name = "", phone = "", uni = "", ref = "", comp = "";
      const answers = [], files = [];
      resp.getItemResponses().forEach(ir => {
        const item = ir.getItem(), id = item.getId(), m = meta[id] || (meta[id] = { t: item.getTitle(), file: item.getType() === FormApp.ItemType.FILE_UPLOAD }), t = m.t, raw = ir.getResponse();
        if (m.file) { [].concat(raw || []).forEach(id => files.push({ id: String(id), label: t })); return; }
        const v = String(Array.isArray(raw) ? raw.join(", ") : raw == null ? "" : raw).trim();
        if (!v) return;
        answers.push([t, v]);
        if (!email && COL.email.test(t)) email = v.toLowerCase();
        else if (!name && COL.name.test(t) && !COL.uni.test(t)) name = v;
        else if (!phone && COL.phone.test(t)) phone = v.replace(/\D/g, "");
        else if (!ref && COL.ref.test(t)) ref = v.toUpperCase();
        else if (!comp && COL.comp.test(t)) comp = v;
        else if (!uni && COL.uni.test(t)) uni = v;
      });
      const id = email || (phone ? "p:" + phone.slice(-10) : "r:" + resp.getId().slice(-16).toLowerCase());
      const p = people[id] || (people[id] = { id, email, name: "", phone: "", university: "", ref: "", types: [], competitions: [], ts: "", forms: [] });
      p.name = p.name || name; p.phone = p.phone || phone; p.university = p.university || uni; p.ref = p.ref || ref;
      if (p.types.indexOf(TABS[k]) < 0) p.types.push(TABS[k]);
      compsOf_(comp).forEach(c => p.competitions.indexOf(c) < 0 && p.competitions.push(c));
      const ts = resp.getTimestamp().toISOString(); if (ts > p.ts) p.ts = ts;
      p.forms.push({ form: TABS[k], ts, answers, files });
    });
  });
  const list = Object.keys(people).map(k => people[k]);
  list.forEach(p => {
    p.refValid = !!p.ref && codes.has(refKey_(p.ref));
    p.expected = p.types.length === 1 && p.types[0] === TABS.stall ? 0 : p.refValid ? AMBASSADOR_FEE : TICKET_FEE;
  });
  list.sort((a, b) => b.ts.localeCompare(a.ts));
  bigPut_("regs", JSON.stringify(list), CACHE_SECONDS);
  return list;
}
const iso_ = d => d instanceof Date ? d.toISOString() : String(d || "");
function payView_(x) {
  return x ? { status: x.status, amount: x.amount, method: x.method, note: x.note, ticket: x.ticket, updatedAt: iso_(x.updatedAt), emailSent: iso_(x.emailSent), checkedInAt: iso_(x.checkedInAt), checkedInBy: x.checkedInBy } : null;
}
function registrationList_() {
  const pay = payRows_();
  return { ok: true, generatedAt: new Date().toISOString(), quota: mailLeft_(), people: registrations_().map(p => Object.assign({}, p, { payment: payView_(pay[p.id]) })) };
}
function findPerson_(id) { id = String(id || "").trim().toLowerCase(); return registrations_().find(p => p.id === id); }
function newTicket_(pay) {
  const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", used = new Set(Object.keys(pay).map(k => pay[k].ticket));
  let t;
  do { t = "NQ-"; for (let i = 0; i < 6; i++) t += a[Math.floor(Math.random() * a.length)]; } while (used.has(t));
  return t;
}
function withLock_(fn) { const lock = LockService.getScriptLock(); lock.waitLock(20000); try { return fn(); } finally { lock.releaseLock(); } }
const payTitle_ = "Payment confirmed: your entry ticket", payRejectTitle_ = "We could not verify your payment";
function removeNotices_(email, titles) {
  const sh = annSheet_(), v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i >= 1; i--) if (String(v[i][4]) === "email:" + email && titles.indexOf(String(v[i][2])) >= 0) sh.deleteRow(i + 1);
}
function notice_(email, title, text) {
  removeNotices_(email, [payTitle_, payRejectTitle_]);
  annSheet_().appendRow(["A" + Date.now() + Math.floor(Math.random() * 1000), new Date(), title, text, "email:" + email, SITE_URL + "portal.html", true]);
  CacheService.getScriptCache().remove("stats");
}
/* Marks a payment as verified: ticket code, notice in their portal, confirmation email */
function confirmPayment_(id, amount, method, note) {
  const person = findPerson_(id);
  if (!person) return { ok: false, message: "That registration was not found. Press Refresh and try again." };
  amount = Number(amount);
  if (!(amount >= 0) || amount > 1000000) return { ok: false, message: "Enter the amount received." };
  return withLock_(() => {
    const pay = payRows_(), x = pay[person.id] || { id: person.id };
    const already = x.status === "Confirmed";
    Object.assign(x, { name: person.name, status: "Confirmed", amount, method: String(method || ""), note: String(note || ""), ticket: x.ticket || newTicket_(pay), updatedAt: new Date() });
    savePay_(x);
    let emailed = false;
    if (person.email) {
      if (!already) notice_(person.email, payTitle_, "Assalam o Alaikum " + (person.name || "") + "! Your payment of PKR " + amount + " has been verified. Your ticket code is " + x.ticket + ". Show the QR ticket in your portal at the entrance on event day.");
      if (!already || !x.emailSent) emailed = sendTicketEmail_(person, x);
      if (emailed) { x.emailSent = new Date(); savePay_(x); }
    }
    return { ok: true, payment: payView_(x), emailed, noEmail: !person.email };
  });
}
/* Reject a payment (portal message + email) or move it back to pending (cancels the ticket) */
function setPayment_(id, status, note) {
  const person = findPerson_(id);
  if (!person) return { ok: false, message: "That registration was not found. Press Refresh and try again." };
  if (["Rejected", "Pending"].indexOf(status) < 0) return { ok: false, message: "Unknown status." };
  return withLock_(() => {
    const x = payRows_()[person.id] || { id: person.id };
    const told = status === "Rejected" && x.status === "Rejected" && x.emailSent;      // never email the same rejection twice
    Object.assign(x, { name: person.name, status, note: String(note || ""), emailSent: told || "", updatedAt: new Date() });
    savePay_(x);
    let emailed = false;
    if (person.email) {
      if (status === "Rejected") {
        if (!told) {
          notice_(person.email, payRejectTitle_, "Assalam o Alaikum " + (person.name || "") + ". We could not verify your payment" + (note ? ": " + note : "") + ". Please send us your payment proof through Ask the team below.");
          emailed = sendRejectEmail_(person, x);
          if (emailed) { x.emailSent = new Date(); savePay_(x); }
        }
      } else { removeNotices_(person.email, [payTitle_, payRejectTitle_]); CacheService.getScriptCache().remove("stats"); }
    }
    return { ok: true, payment: payView_(x), emailed, noEmail: !person.email, alreadyTold: !!told };
  });
}
function sendRejectEmail_(person, x) {
  try {
    if (mailLeft_() < 1) return false;
    const esc = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;"), portal = SITE_URL + "portal.html";
    mail_({
      to: person.email, name: "Nuqta-e-Aghaz", subject: "Nuqta-e-Aghaz: we could not verify your payment",
      htmlBody: "Assalam o Alaikum " + esc(person.name) + ",<br><br>We checked your payment for Nuqta-e-Aghaz and <b>could not verify it</b>, so it is not confirmed yet." +
        (x.note ? "<br><br>Reason: " + esc(x.note) : "") +
        "<br><br>Please send a clear screenshot of your payment receipt, showing the amount and transaction ID, through <b>Ask the team</b> in your portal:<br><a href='" + portal + "'>" + portal + "</a>" +
        "<br><br>— Team Nuqta-e-Aghaz",
    });
    return true;
  } catch (e) { Logger.log("Rejection email failed: " + e); return false; }
}
function resendTicket_(id) {
  const person = findPerson_(id), x = person && payRows_()[person.id];
  if (!x || x.status !== "Confirmed") return { ok: false, message: "Confirm the payment first." };
  if (!person.email) return { ok: false, message: "This person gave no email address." };
  if (!sendTicketEmail_(person, x)) return { ok: false, message: "The email could not be sent (Gmail's daily limit may be used up)." };
  x.emailSent = new Date(); savePay_(x);
  return { ok: true, payment: payView_(x), emailed: true };
}
function sendTicketEmail_(person, x) {
  try {
    if (mailLeft_() < 1) return false;
    const esc = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;"), portal = SITE_URL + "portal.html";
    let qr = null;   // the QR holds only the ticket code, no personal details
    try { qr = UrlFetchApp.fetch("https://quickchart.io/qr?size=300&margin=2&text=" + encodeURIComponent(x.ticket)).getBlob().setName("ticket.png"); } catch (e) { Logger.log("QR: " + e); }
    const mail = {
      to: person.email, name: "Nuqta-e-Aghaz", subject: "Payment confirmed: your Nuqta-e-Aghaz ticket " + x.ticket,
      htmlBody: "Assalam o Alaikum " + esc(person.name) + ",<br><br>We have verified your payment of <b>PKR " + x.amount + "</b>. Your place at Nuqta-e-Aghaz is confirmed.<br><br>" +
        "<b>05 December 2026, 10:00 AM, Faletti's Hotel, Lahore</b><br><br>Ticket code: <b style='font:bold 24px monospace;letter-spacing:2px'>" + x.ticket + "</b><br>" +
        (qr ? "<img src='cid:qr' width='220' height='220' alt='Ticket QR code'><br>" : "") +
        "<br>Show this QR code or ticket code at the entrance.<br><br>" +
        "Your portal: <a href='" + portal + "'>" + portal + "</a><br><br>— Team Nuqta-e-Aghaz",
    };
    if (qr) mail.inlineImages = { qr };
    mail_(mail);
    return true;
  } catch (e) { Logger.log("Ticket email failed: " + e); return false; }
}
function portalPayment_(email) {
  const x = payRows_()[email];
  if (!x) return { status: "Pending" };
  return { status: x.status, amount: x.amount, ticket: x.status === "Confirmed" ? x.ticket : "", checkedInAt: iso_(x.checkedInAt), note: x.status === "Rejected" ? x.note : "" };
}
/* A payment screenshot uploaded in a form, for the team only */
function getProof_(fileId) {
  if (!registrations_().some(p => p.forms.some(f => f.files.some(x => x.id === fileId)))) return { ok: false, message: "File not found." };
  try {
    const b = DriveApp.getFileById(fileId).getBlob(), bytes = b.getBytes();
    if (bytes.length > 8 * 1024 * 1024) return { ok: false, message: "Too large to preview." };
    return { ok: true, mime: b.getContentType(), data: Utilities.base64Encode(bytes) };
  } catch (e) { return { ok: false, message: "The script's Google account cannot open this file." }; }
}
/* ---- event day: record who came ---- */
const WALK_TAB = "Walk-ins";                              // people who came without registering
function walkSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(WALK_TAB);
  if (!sh) { sh = ss.insertSheet(WALK_TAB); sh.appendRow(["ID", "Timestamp", "Name", "Phone", "University"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 5).setFontWeight("bold"); }
  return sh;
}
function gateOk_(pin) {
  pin = String(pin || "");
  if (keyOk_(pin)) return "";
  const cache = CacheService.getScriptCache(), fails = Number(cache.get("gatefail") || 0);
  if (fails >= 40) return "Too many wrong PINs. Wait 10 minutes.";
  if (GATE_PIN !== "change-this-gate-pin" && GATE_PIN.length >= 8 && pin === GATE_PIN) return "";
  cache.put("gatefail", String(fails + 1), 600);
  return "Wrong gate PIN.";
}
function gateCard_(p, x) {
  return { id: p.id, name: p.name || p.email, university: p.university, phoneEnd: p.phone.slice(-4), types: p.types, paid: !!x && x.status === "Confirmed", checkedInAt: x ? iso_(x.checkedInAt) : "" };
}
/* q = a ticket code (from the QR), or part of a name, email or phone number */
function gateLookup_(pin, q) {
  const bad = gateOk_(pin); if (bad) return { ok: false, auth: true, message: bad };
  q = String(q || "").trim();
  if (!q) return { ok: true, results: [] };
  const pay = payRows_(), regs = registrations_(), code = (q.toUpperCase().match(/NQ-?([A-Z0-9]{6})\b/) || [])[1];
  let found;
  if (code) found = regs.filter(p => pay[p.id] && pay[p.id].ticket === "NQ-" + code);
  else {
    if (q.length < 3) return { ok: false, message: "Type at least 3 characters." };
    const low = q.toLowerCase(), digits = /^[\d\s+-]+$/.test(q) ? q.replace(/\D/g, "").replace(/^0/, "") : "";
    found = regs.filter(p => digits.length >= 4 ? p.phone.indexOf(digits) >= 0 : (p.name + " " + p.email).toLowerCase().indexOf(low) >= 0);
  }
  return { ok: true, results: found.slice(0, 12).map(p => gateCard_(p, pay[p.id])) };
}
function arrive_(person, by) {
  const x = payRows_()[person.id] || { id: person.id, name: person.name, status: "Pending" };
  if (x.checkedInAt) return { ok: true, already: true, checkedInAt: iso_(x.checkedInAt) };
  x.checkedInAt = new Date(); x.checkedInBy = String(by || "").slice(0, 40); savePay_(x);
  return { ok: true, checkedInAt: iso_(x.checkedInAt) };
}
/* Records that someone came, paid or not */
function gateCheckIn_(pin, id, by) {
  const bad = gateOk_(pin); if (bad) return { ok: false, auth: true, message: bad };
  const person = findPerson_(id);
  if (!person) return { ok: false, message: "Not found. Search again." };
  return withLock_(() => arrive_(person, by));
}
/* Someone who never registered: save their details and mark them as arrived */
function gateWalkIn_(pin, name, phone, university, by) {
  const bad = gateOk_(pin); if (bad) return { ok: false, auth: true, message: bad };
  name = String(name || "").trim().slice(0, 80); phone = String(phone || "").replace(/\D/g, "").slice(0, 15); university = String(university || "").trim().slice(0, 80);
  if (name.length < 3 || phone.length < 10) return { ok: false, message: "Enter the name and full phone number." };
  return withLock_(() => {
    const id = "w:" + phone.slice(-10) + ":" + name.toLowerCase().replace(/\s+/g, "-");
    const sh = walkSheet_();
    if (!sh.getDataRange().getValues().some(r => String(r[0]) === id)) sh.appendRow([safeCell_(id), new Date(), safeCell_(name), "'" + phone, safeCell_(university)]);
    return arrive_({ id, name }, by);
  });
}

/* -------------------- PORTAL ACTIVITY (who logs in) -------------------- */
/* "Portal Activity" tab: one row each time someone signs in ("login") or comes back to the
   portal while still signed in ("visit", counted at most once every 30 minutes per person). */
const LOG_TAB = "Portal Activity";
function logSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(LOG_TAB);
  if (!sh) { sh = ss.insertSheet(LOG_TAB); sh.appendRow(["Timestamp", "Email", "Event", "Via"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 4).setFontWeight("bold"); }
  else if (sh.getRange(1, 4).getValue() !== "Via") sh.getRange(1, 4).setValue("Via").setFontWeight("bold");   // column added later
  return sh;
}
/* via: where it came from — app (Android app), home (home-screen web app), phone or computer (website) */
const VIAS = ["app", "home", "phone", "computer"];
function logActivity_(email, event, via) {
  email = String(email || "").trim().toLowerCase();
  if (!email) return;
  const cache = CacheService.getScriptCache(), k = "seen_" + email;
  via = VIAS.indexOf(String(via || "")) >= 0 ? String(via) : "";
  if (event === "visit" && cache.get(k)) return;
  cache.put(k, "1", 1800);
  try { logSheet_().appendRow([new Date(), email, event, via]); if (event === "login") cache.remove("activity"); } catch (e) { Logger.log("Activity log: " + e); }
}
/* Everyone who has a portal account (ambassadors + participants), with their login history */
function activity_() {
  const cache = CacheService.getScriptCache(), hit = bigGet_("activity");
  if (hit) return JSON.parse(hit);
  const people = {};
  const add = (email, name, type, extra) => {
    if (!email) return;
    const p = people[email] || (people[email] = { email, name: "", types: [], code: "", forms: "", firstSeen: null, lastSeen: null, logins: 0, visits: 0, days: {}, activated: false, activatedAt: null });
    if (!p.name && name) p.name = name;
    if (p.types.indexOf(type) < 0) p.types.push(type);
    const x = Object.assign({}, extra || {}), sent = x.sent; delete x.sent;
    Object.assign(p, x);
    // "Activated" = a portal password exists and the login details were emailed (Login Sent has a date)
    if (sent) { p.activated = true; p.emailSent = true; if (sent instanceof Date && (!p.activatedAt || sent < p.activatedAt)) p.activatedAt = sent; }
  };
  ambRows_().forEach(a => add(a.email, a.name, "Ambassador", { code: a.code, sent: a.pass && a.sent }));
  partRows_().filter(p => !/skip|stop/.test(p.status)).forEach(p => add(p.email, p.name, "Participant", { forms: p.forms, sent: p.pass && p.sent }));
  const accounts = Object.keys(people).length;
  const log = logSheet_().getDataRange().getValues().slice(1).filter(r => r[1] && r[0] instanceof Date);
  const via = {};
  VIAS.concat("unknown").forEach(v => via[v] = { logins: 0, visits: 0, people: {} });
  log.forEach(r => {
    const em = String(r[1]).trim().toLowerCase(), t = r[0];
    if (!people[em]) add(em, "", "Other");
    const p = people[em];
    if (!p.firstSeen || t < p.firstSeen) p.firstSeen = t;
    if (!p.lastSeen || t > p.lastSeen) p.lastSeen = t;
    if (String(r[2]) === "login") p.logins++; else p.visits++;
    p.days[dayKey_(t)] = 1;
    const v = VIAS.indexOf(String(r[3] || "")) >= 0 ? String(r[3]) : "unknown";
    const w = via[v];
    if (String(r[2]) === "login") w.logins++; else w.visits++;
    w.people[em] = 1;
    if (v !== "unknown") { p.via = p.via || {}; p.via[v] = (p.via[v] || 0) + 1; if (!p.lastViaAt || t >= p.lastViaAt) { p.lastVia = v; p.lastViaAt = t; } }
  });
  const rem = reminded_();
  const now = Date.now(), list = Object.keys(people).map(k => people[k]);
  const since = ms => list.filter(p => p.lastSeen && now - p.lastSeen.getTime() <= ms).length;
  const group = type => { const g = list.filter(p => p.types.indexOf(type) >= 0); return { total: g.length, loggedIn: g.filter(p => p.lastSeen).length }; };
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const k = dayKey_(new Date(now - i * 864e5));
    daily.push({ date: k, people: list.filter(p => p.days[k]).length, logins: log.filter(r => String(r[2]) === "login" && dayKey_(r[0]) === k).length });
  }
  const out = {
    generatedAt: new Date().toISOString(),
    totals: { accounts, activated: list.filter(p => p.activated || p.logins > 0).length, loggedIn: list.filter(p => p.lastSeen).length, never: list.filter(p => !p.lastSeen).length,
      active24h: since(864e5), active7d: since(7 * 864e5), logins: log.filter(r => String(r[2]) === "login").length },
    groups: { ambassadors: group("Ambassador"), participants: group("Participant") },
    mail: { quota: mailLeft_(), autoAmbassadors: SEND_AMBASSADOR_EMAIL, autoParticipants: SEND_PARTICIPANT_EMAIL },
    reminderRound: PropertiesService.getScriptProperties().getProperty("REMIND_ROUND") ? { group: PropertiesService.getScriptProperties().getProperty("REMIND_GROUP") || "all" } : null,
    daily,
    via: Object.keys(via).reduce((o, v) => { o[v] = { logins: via[v].logins, visits: via[v].visits, people: Object.keys(via[v].people).length }; return o; }, {}),
    people: list.map(p => ({ lastVia: p.lastVia || "", email: p.email, name: p.name, type: p.types.join(" + "), code: p.code, forms: p.forms,
      firstSeen: p.firstSeen ? p.firstSeen.toISOString() : "", lastSeen: p.lastSeen ? p.lastSeen.toISOString() : "",
      logins: p.logins, visits: p.visits, daysActive: Object.keys(p.days).length,
      activated: p.activated || p.logins > 0, activatedAt: p.activatedAt ? p.activatedAt.toISOString() : "",
      reminded: rem[p.email] && rem[p.email].last ? new Date(rem[p.email].last).toISOString() : "", reminders: rem[p.email] ? rem[p.email].n : 0,
      remindedVia: rem[p.email] ? rem[p.email].via : "", emailSent: !!p.emailSent }))
      .sort((a, b) => (b.lastSeen || "").localeCompare(a.lastSeen || "") || a.name.localeCompare(b.name)),
  };
  bigPut_("activity", JSON.stringify(out), 600);
  return out;
}

/* -------------------- LOGIN REMINDERS (people who never signed in) -------------------- */
/* "Send reminder" in Dashboard → Portal activity emails everyone who has never signed in their
   username, password and the portal link. Gmail allows about 100 emails a day, so whoever is left
   gets theirs automatically over the next days (refreshAll continues the round every 5 minutes).
   Nobody gets more than one reminder per round, and never two within 3 days.
   The "Login Reminders" tab records who was reminded and when. */
const REM_TAB = "Login Reminders";
function remSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(REM_TAB);
  if (!sh) { sh = ss.insertSheet(REM_TAB); sh.appendRow(["Email", "Name", "Last Reminder", "Reminders", "Sent By"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 5).setFontWeight("bold"); }
  else if (sh.getLastColumn() < 5) sh.getRange(1, 5).setValue("Sent By").setFontWeight("bold");
  return sh;
}
function reminded_() {
  const m = {};
  remSheet_().getDataRange().getValues().slice(1).forEach((r, i) => { if (r[0]) m[String(r[0]).trim().toLowerCase()] = { row: i + 2, last: r[2] instanceof Date ? r[2].getTime() : 0, n: Number(r[3]) || 0, via: String(r[4] || "Email") }; });
  return m;
}
/* Records that someone was reminded (via "Email", "Portal" or "Email + Portal") */
function noteReminder_(sh, done, p, via) {
  const d = done[p.email], now = new Date();
  if (d) { sh.getRange(d.row, 2, 1, 4).setValues([[p.name || "", now, d.n + 1, via]]); d.last = now.getTime(); d.n++; d.via = via; }
  else { sh.appendRow([p.email, p.name || "", now, 1, via]); done[p.email] = { row: sh.getLastRow(), last: now.getTime(), n: 1, via }; }
}
/* A personal notice in that person's portal (shows under "Announcements for you") */
function portalReminder_(p) {
  annSheet_().appendRow(["A" + Date.now() + Math.floor(Math.random() * 1000), new Date(), "Your portal is ready, please sign in",
    "Assalam o Alaikum " + (p.name || "") + "! Your Nuqta-e-Aghaz portal has your registrations, event updates" + (p.code ? ", your ambassador link and referral count" : "") +
    ". Sign in with username " + p.user + " and the password we emailed you. Forgot it? Tap \"Forgot your password?\" on the sign-in page.", "email:" + p.email, SITE_URL + "portal.html", false]);
}
/* Every portal account: { email, name, user, pass, code, forms, kind: "amb" | "part" } */
function allAccounts_() {
  const out = {};
  ambRows_().forEach(a => { if (!out[a.email]) out[a.email] = { email: a.email, name: a.name, user: a.code, code: a.code, pass: a.pass, kind: "amb" }; });
  partRows_().forEach(p => { if (!out[p.email] && !/skip|stop/.test(p.status)) out[p.email] = { email: p.email, name: p.name, user: p.email, code: "", pass: p.pass, forms: p.forms, kind: "part" }; });
  return out;
}
/* Marks the login email as sent in the sheet the login comes from */
function markLoginSent_(email) {
  const now = new Date();
  const sh = ambSheet_(), all = sh.getDataRange().getValues(), H = all[0].map(h => String(h).trim()), f = re => H.findIndex(h => re.test(h));
  const c = { email: f(/e-?mail/i), sent: f(/^login sent$/i), ref: f(/^reference number$/i) };
  if (c.email >= 0 && c.sent >= 0) all.slice(1).forEach((r, i) => {
    if (String(r[c.email]).trim().toLowerCase() === email && (c.ref < 0 || String(r[c.ref]).trim())) sh.getRange(i + 2, c.sent + 1).setValue(now);
  });
  const ps = partSheet_();
  ps.getDataRange().getValues().slice(1).forEach((r, i) => { if (String(r[0]).trim().toLowerCase() === email) ps.getRange(i + 2, 5).setValue(now); });
}
/* Dashboard: send (or re-send) the login email to the chosen people now */
function sendLoginNow_(emails) {
  const acc = allAccounts_(), lock = LockService.getScriptLock(); lock.waitLock(20000);
  let sent = 0, failed = 0, noQuota = 0;
  try {
    (emails || []).map(e => String(e).trim().toLowerCase()).forEach(e => {
      const a = acc[e]; if (!a || !a.pass) { failed++; return; }
      if (mailLeft_() < 1) { noQuota++; return; }
      const ok = a.kind === "amb" ? sendLoginEmail_(a.email, a.name, a.code, a.pass, false) : sendParticipantEmail_(a.email, a.name, a.pass, a.forms);
      if (ok) { markLoginSent_(a.email); sent++; } else failed++;
    });
  } finally { lock.releaseLock(); }
  CacheService.getScriptCache().remove("activity");
  return { ok: true, sent, failed, noQuota, quota: mailLeft_() };
}
/* Dashboard: remind the chosen people now, by "email", "portal" or "both" */
function remindPeople_(emails, channel) {
  channel = ["email", "portal", "both"].indexOf(channel) >= 0 ? channel : "email";
  const acc = allAccounts_(), sh = remSheet_(), done = reminded_();
  let emailed = 0, posted = 0, failed = 0, noQuota = 0;
  (emails || []).map(e => String(e).trim().toLowerCase()).forEach(e => {
    const a = acc[e]; if (!a) { failed++; return; }
    let via = [];
    if (channel !== "email") { portalReminder_(a); posted++; via.push("Portal"); }
    if (channel !== "portal") {
      if (mailLeft_() <= 0) noQuota++;
      else if (a.pass && sendReminderEmail_(a)) { emailed++; via.unshift("Email"); }
      else failed++;
    }
    if (via.length) noteReminder_(sh, done, a, via.join(" + "));
  });
  CacheService.getScriptCache().remove("activity");
  return { ok: true, emailed, posted, failed, noQuota, quota: mailLeft_() };
}
/* Everyone with a password who has never signed in: [{ email, name, user, pass, group }] */
function neverLoggedIn_(group) {
  const seen = {};
  logSheet_().getDataRange().getValues().slice(1).forEach(r => { if (r[1]) seen[String(r[1]).trim().toLowerCase()] = 1; });
  const out = {}, want = g => !group || group === "all" || group === g;
  if (want("Ambassador")) ambRows_().forEach(a => { if (a.pass && !seen[a.email] && !out[a.email]) out[a.email] = { email: a.email, name: a.name, user: a.code, code: a.code, pass: a.pass }; });
  if (want("Participant")) partRows_().forEach(p => { if (p.pass && !seen[p.email] && !out[p.email] && !/skip|stop/.test(p.status)) out[p.email] = { email: p.email, name: p.name, user: p.email, pass: p.pass }; });
  return Object.keys(out).map(k => out[k]);
}
function sendReminderEmail_(p) {
  try {
    const portal = SITE_URL + "portal.html", app = SITE_URL + "install.html";
    mail_({
      to: p.email, name: "Nuqta-e-Aghaz",
      subject: "Reminder: your Nuqta-e-Aghaz portal is waiting for you",
      htmlBody: "Assalam o Alaikum " + String(p.name || "").replace(/</g, "&lt;") + ",<br><br>You haven't signed in to your Nuqta-e-Aghaz portal yet. " +
        "It has your registrations, event updates, announcements" + (/^[A-Z]/i.test(p.user) && !/@/.test(p.user) ? ", your ambassador link and referral count" : "") +
        ", and you can message the team there (text, photo or voice note).<br><br>" +
        "<table style='border-collapse:collapse;font-size:15px'>" +
        "<tr><td style='padding:4px 14px 4px 0'>Username</td><td><b>" + p.user + "</b></td></tr>" +
        "<tr><td style='padding:4px 14px 4px 0'>Password</td><td><b style='font-family:monospace;font-size:16px'>" + String(p.pass).replace(/</g, "&lt;") + "</b></td></tr>" +
        "<tr><td style='padding:4px 14px 4px 0'>Sign in here</td><td><a href='" + portal + "'>" + portal + "</a></td></tr></table><br>" +
        "Forgot your password? Tap <b>Forgot your password?</b> on the sign-in page to set a new one.<br>" +
        "Get the app on your phone: <a href='" + app + "'>" + app + "</a><br><br>— Team Nuqta-e-Aghaz",
    });
    return true;
  } catch (e) { Logger.log("Reminder failed for " + p.email + ": " + e); return false; }
}
/* Sends reminders for the current round, as far as today's Gmail quota allows. */
function runReminders_(group) {
  const pr = PropertiesService.getScriptProperties(), round = Number(pr.getProperty("REMIND_ROUND") || 0);
  group = group || pr.getProperty("REMIND_GROUP") || "all";
  if (!round) return { sent: 0, left: 0 };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { sent: 0, left: -1 };
  try {
    const sh = remSheet_(), done = reminded_(), now = Date.now();
    // a portal-only notice doesn't count: those people still get the email
    const todo = neverLoggedIn_(group).filter(p => { const d = done[p.email]; return !d || d.via === "Portal" || (d.last < round && now - d.last > 3 * 864e5); });
    let sent = 0;
    for (const p of todo) {
      if (mailLeft_() <= MAIL_RESERVE) break;
      if (!sendReminderEmail_(p)) continue;
      const d = done[p.email];
      noteReminder_(sh, done, p, d && d.via === "Portal" && now - d.last < 864e5 ? "Email + Portal" : "Email");
      sent++;
    }
    const left = todo.length - sent;
    if (!left) { pr.deleteProperty("REMIND_ROUND"); pr.deleteProperty("REMIND_GROUP"); }
    CacheService.getScriptCache().remove("activity");
    return { sent, left };
  } finally { lock.releaseLock(); }
}
function continueReminders_() { if (PropertiesService.getScriptProperties().getProperty("REMIND_ROUND")) runReminders_(); }
/* From the dashboard: start a new round (or carry on the current one) */
function startReminders_(group, channel) {
  const pr = PropertiesService.getScriptProperties();
  let posted = 0;
  if (channel === "portal" || channel === "both") {        // portal notices: everyone at once, no Gmail limit
    const sh = remSheet_(), done = reminded_();
    neverLoggedIn_(group).forEach(p => {
      const d = done[p.email]; if (d && /Portal/.test(d.via) && Date.now() - d.last < 864e5) return;   // already got a portal notice today
      portalReminder_(p); noteReminder_(sh, done, p, "Portal"); posted++;
    });
    if (channel === "portal") { CacheService.getScriptCache().remove("activity"); return { ok: true, sent: 0, posted, left: 0, quota: mailLeft_() }; }
  }
  if (!pr.getProperty("REMIND_ROUND")) { pr.setProperty("REMIND_ROUND", String(Date.now())); pr.setProperty("REMIND_GROUP", group || "all"); }
  const r = runReminders_();
  return { ok: true, sent: r.sent, posted, left: Math.max(0, r.left), quota: mailLeft_() };
}
/* Can also be run by hand from the editor */
function sendLoginReminders() { Logger.log(JSON.stringify(startReminders_("all"))); }

/* -------------------- MESSAGES (portal → team) -------------------- */
/* "Messages" tab: questions people send from their portal. Reply from the dashboard inbox
   (or type in the Reply column); the reply shows in their portal. Status: Open / Answered / Closed. */
const MSG_TAB = "Messages";
const MSG_HEAD = ["ID", "Timestamp", "Email", "Name", "Topic", "Message", "Status", "Reply", "Replied At", "Attachment", "Reply Attachment"];
function msgSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(MSG_TAB);
  if (!sh) { sh = ss.insertSheet(MSG_TAB); sh.appendRow(MSG_HEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, MSG_HEAD.length).setFontWeight("bold"); }
  else if (sh.getLastColumn() < MSG_HEAD.length) sh.getRange(1, 1, 1, MSG_HEAD.length).setValues([MSG_HEAD]).setFontWeight("bold");
  return sh;
}

/* -------------------- ATTACHMENTS (photos + voice notes in messages) -------------------- */
/* Files are saved privately in the Drive folder "Nuqta Portal Attachments" of the account that runs
   this script. They are never shared publicly: the portal and dashboard fetch them through this
   script, and only the person in that conversation (or the team, with the admin key) can open them. */
const ATTACH_FOLDER = "Nuqta Portal Attachments";
const ATTACH_MAX_BYTES = 6 * 1024 * 1024;
function attachFolder_() {
  const pr = PropertiesService.getScriptProperties(), id = pr.getProperty("ATTACH_FOLDER_ID");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* deleted: make a new one */ } }
  const f = DriveApp.createFolder(ATTACH_FOLDER);
  pr.setProperty("ATTACH_FOLDER_ID", f.getId());
  return f;
}
/* Run this once from the editor: it asks Google for permission to save files in Drive. */
function authorizeAttachments() { Logger.log("Attachments folder: " + attachFolder_().getUrl()); }
/* Documents that can be attached, by extension */
const DOC_TYPES = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", zip: "application/zip", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
/* a = { kind: "image" | "voice" | "file", mime, name, data (base64), duration }. Returns the stored description or throws. */
function saveAttachment_(a, who) {
  if (!a || !a.data) return null;
  const kind = a.kind === "voice" ? "voice" : a.kind === "file" ? "file" : "image";
  let mime = String(a.mime || "").split(";")[0].toLowerCase();
  if (kind === "image" && !/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error("Only photos (JPG, PNG, WEBP) can be sent.");
  if (kind === "voice" && !/^audio\/(webm|mp4|mpeg|ogg|aac|x-m4a|wav)$/.test(mime)) throw new Error("This voice note format isn't supported.");
  const bytes = Utilities.base64Decode(String(a.data).replace(/^data:[^,]*,/, ""));
  if (bytes.length > ATTACH_MAX_BYTES) throw new Error("The file is too large (6 MB at most).");
  if (kind === "file") {                               // documents keep their own (cleaned-up) name
    const orig = String(a.name || "file").replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").replace(/^\.+/, "").slice(-120) || "file";
    const ext = ((orig.match(/\.([a-z0-9]+)$/i) || [])[1] || "").toLowerCase();
    if (!DOC_TYPES[ext]) throw new Error("You can attach PDF, Word, Excel, PowerPoint, text, CSV, ZIP or image files.");
    mime = DOC_TYPES[ext];
    const stamp = Utilities.formatDate(new Date(), "Asia/Karachi", "yyyyMMdd-HHmmss");
    const f = attachFolder_().createFile(Utilities.newBlob(bytes, mime, stamp + "_" + String(who || "").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + "_" + orig));
    return { id: f.getId(), kind, mime, size: bytes.length, name: orig };
  }
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
    "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/aac": "aac", "audio/wav": "wav" }[mime] || "bin";
  const name = (kind === "voice" ? "voice" : "photo") + "_" + String(who || "").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + "_" +
    Utilities.formatDate(new Date(), "Asia/Karachi", "yyyyMMdd-HHmmss") + "." + ext;
  const file = attachFolder_().createFile(Utilities.newBlob(bytes, mime, name));
  return { id: file.getId(), kind, mime, size: bytes.length, duration: Math.max(0, Math.round(Number(a.duration) || 0)) };
}
function parseAtt_(v) { try { const o = v ? JSON.parse(String(v)) : null; return o && o.id ? o : null; } catch (e) { return null; } }
/* Sends one attachment back as base64, only to someone allowed to see it */
function getAttachment_(id, token, key) {
  id = String(id || "");
  const admin = key && keyOk_(key), email = admin ? "" : fromToken_(token);
  if (!admin && !email) return { ok: false, expired: !!token, message: "Please sign in again." };
  const m = readMessages_().find(x => (x.attachment && x.attachment.id === id) || (x.replyAttachment && x.replyAttachment.id === id));
  if (!m || (!admin && m.email !== email)) return { ok: false, message: "File not found." };
  const blob = DriveApp.getFileById(id).getBlob(), att = (m.attachment && m.attachment.id === id) ? m.attachment : m.replyAttachment;
  return { ok: true, mime: (att && att.mime) || blob.getContentType(), name: (att && att.name) || "", data: Utilities.base64Encode(blob.getBytes()) };
}
function readMessages_() {
  const iso = v => v instanceof Date ? v.toISOString() : String(v || "");
  return msgSheet_().getDataRange().getValues().slice(1).filter(r => r[0]).map(r => ({
    id: String(r[0]), ts: iso(r[1]), email: String(r[2]).trim().toLowerCase(), name: String(r[3] || ""), topic: String(r[4] || ""),
    message: String(r[5] || ""), status: String(r[6] || "Open"), reply: String(r[7] || ""), repliedAt: iso(r[8]),
    attachment: parseAtt_(r[9]), replyAttachment: parseAtt_(r[10]),
  })).sort((a, b) => new Date(b.ts) - new Date(a.ts));
}
function sendMessage_(token, topic, message, attachment) {
  const email = fromToken_(token);
  if (!email) return { ok: false, expired: true, message: "Please sign in again." };
  message = String(message || "").trim(); topic = String(topic || "General question").trim().slice(0, 60);
  const hasFile = !!(attachment && attachment.data);
  if (!hasFile && message.length < 3) return { ok: false, message: "Please write your message, or add a photo, voice note or file." };
  if (message.length > 2000) return { ok: false, message: "Please keep your message under 2,000 characters." };
  const cache = CacheService.getScriptCache(), rk = "msgs_" + email, n = Number(cache.get(rk) || 0);
  if (n >= 5) return { ok: false, message: "You've sent several messages in the last hour. Please wait for our reply." };
  cache.put(rk, String(n + 1), 3600);
  const acct = ambRows_().find(a => a.email === email) || partRows_().find(p => p.email === email) || {};
  let att = null;
  try { att = hasFile ? saveAttachment_(attachment, acct.code || email) : null; } catch (e) { cache.put(rk, String(n), 3600); return { ok: false, message: e.message }; }
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { msgSheet_().appendRow(["M" + Date.now(), new Date(), email, acct.name || "", topic, message, "Open", "", "", att ? JSON.stringify(att) : "", ""]); }
  finally { lock.releaseLock(); }
  const extra = att ? (att.kind === "voice" ? "🎤 Voice note" + (att.duration ? " (" + att.duration + "s)" : "") : att.kind === "file" ? "📎 File: " + att.name : "📷 Photo") + " attached" : "";
  whatsAppAlert_("📩 New portal message — Nuqta-e-Aghaz\n" + (acct.name || email) + (acct.code ? " (" + acct.code + ")" : "") +
    "\nTopic: " + topic + "\n\n" + message.slice(0, 600) + (message.length > 600 ? "…" : "") + (extra ? (message ? "\n" : "") + extra : "") + "\n\nReply: " + SITE_URL + "dashboard.html");
  return { ok: true, messages: readMessages_().filter(m => m.email === email) };
}
/* Sends a WhatsApp message to the official number. Never stops the portal if it fails. */
function whatsAppAlert_(text) {
  if (!WHATSAPP_APIKEY || !WHATSAPP_ALERT_NUMBER) return false;
  try {
    const url = "https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent(WHATSAPP_ALERT_NUMBER) +
      "&apikey=" + encodeURIComponent(WHATSAPP_APIKEY) + "&text=" + encodeURIComponent(text);
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) Logger.log("WhatsApp alert failed: " + res.getResponseCode() + " " + res.getContentText().slice(0, 300));
    return res.getResponseCode() === 200;
  } catch (e) { Logger.log("WhatsApp alert failed: " + e); return false; }
}
/* Run this once from the editor after adding the API key: a test message should arrive on the official number. */
function testWhatsAppAlert() {
  Logger.log(whatsAppAlert_("✅ Nuqta-e-Aghaz portal alerts are working. New portal messages will arrive here.") ? "Sent" : "Not sent: check WHATSAPP_APIKEY and the log above");
}
function msgRow_(id) {
  const sh = msgSheet_(), ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  for (let i = 1; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 1;
  return 0;
}
function replyMessage_(id, reply, attachment) {
  reply = String(reply || "").trim();
  const hasFile = !!(attachment && attachment.data);
  if (!reply && !hasFile) return { error: "Write a reply, or add a photo or voice note" };
  const row = msgRow_(id);
  if (!row) return { error: "Message not found" };
  const sh = msgSheet_(), r = sh.getRange(row, 1, 1, MSG_HEAD.length).getValues()[0];
  let att = null;
  try { att = hasFile ? saveAttachment_(attachment, "team") : null; } catch (e) { return { error: e.message }; }
  sh.getRange(row, 7, 1, 3).setValues([["Answered", reply.slice(0, 5000), new Date()]]);
  sh.getRange(row, 11).setValue(att ? JSON.stringify(att) : "");
  if (EMAIL_REPLIES && r[2] && mailLeft_() > MAIL_RESERVE) {
    try {
      mail_({ to: String(r[2]), subject: "Reply from Team Nuqta-e-Aghaz: " + r[4],
        htmlBody: "Assalam o Alaikum " + (r[3] || "") + ",<br><br>" + reply.replace(/</g, "&lt;").replace(/\n/g, "<br>") +
          "<br><br><span style='color:#777'>Your message: " + String(r[5]).replace(/</g, "&lt;") + "</span><br><br>" +
          "See all your messages in your portal: <a href='" + SITE_URL + "portal.html'>" + SITE_URL + "portal.html</a><br><br>— Team Nuqta-e-Aghaz" });
    } catch (e) { Logger.log("Reply email failed: " + e); }
  }
  return { ok: true };
}
function setMessageStatus_(id, status) {
  if (["Open", "Answered", "Closed"].indexOf(status) < 0) return { error: "Unknown status" };
  const row = msgRow_(id);
  if (!row) return { error: "Message not found" };
  msgSheet_().getRange(row, 7).setValue(status);
  return { ok: true };
}

/* -------------------- ANNOUNCEMENTS -------------------- */
function annSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(ANN_TAB);
  if (!sh) { sh = ss.insertSheet(ANN_TAB); sh.appendRow(["ID", "Timestamp", "Title", "Message", "Audience", "Link", "Pinned"]); }
  return sh;
}
function readAnn_() {
  const v = annSheet_().getDataRange().getValues().slice(1).filter(r => r[0]);
  return v.map(r => ({ id: String(r[0]), ts: r[1] instanceof Date ? r[1].toISOString() : r[1], title: r[2], message: r[3], audience: String(r[4] || "all"), link: r[5], pinned: r[6] === true || String(r[6]).toUpperCase() === "TRUE" }))
    .sort((a, b) => (b.pinned - a.pinned) || (new Date(b.ts) - new Date(a.ts)));
}

/* -------------------- HTTP endpoints -------------------- */
/* The dashboard stays locked until you replace the placeholder ADMIN_KEY */
function keyOk_(k) { return ADMIN_KEY !== "change-this-to-a-long-secret" && ADMIN_KEY.length >= 10 && String(k) === ADMIN_KEY; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* -------------------- CALLING TEAM: assignments, call log, performance -------------------- */
const TEAM_TAB = "Team", TASK_TAB = "Call Tasks", CALLLOG_TAB = "Call Log";
const TEAM_HEAD = ["ID", "Name", "Code", "Active", "Created"];
const TASK_HEAD = ["ID", "List", "Name", "Phone", "Info", "Caller ID", "Status", "Next Call", "Last Result", "Last Response", "Last Note", "Last Call", "Calls", "Assigned At", "Paid Call"];
const CALLLOG_HEAD = ["At", "Caller ID", "Caller", "Task ID", "List", "Name", "Phone", "Result", "Response", "Note", "Next Call", "Status"];
const CALL_LISTS = { ambassador: "Ambassadors", talent: "Talent Award", competitions: "Competitions", main: "Main event (not paid)" };
const ASSIGN_LISTS = ["talent", "competitions", "ambassador"];
const PRO_ACTIVE_MIN = 5;                          // ambassador referrals: 5+ pro active, 1-4 active, 0 inactive
const CALL_RESULTS = ["Answered", "No answer", "Busy", "Switched off", "Wrong number"];
const CALL_RESPONSES = ["OK, will come", "I have registered", "I will register in 2 hours", "I will register tomorrow", "Call me later", "Not interested", "Out of city", "Budget issue", "Other"];
const CALL_STATUS = ["Follow up", "Confirmed", "Cancelled"];
function tab_(name, head) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight("bold"); }
  return sh;
}
const bare_ = v => String(v == null ? "" : v).replace(/^'/, "");
const text_ = v => { v = String(v == null ? "" : v); return v ? "'" + v.slice(0, 500) : ""; };   // kept as text: phone numbers keep their 0, nothing runs as a formula
function team_() {
  return tab_(TEAM_TAB, TEAM_HEAD).getDataRange().getValues().slice(1).map((r, i) => ({ row: i + 2, id: bare_(r[0]), name: bare_(r[1]), code: bare_(r[2]), active: String(r[3]) !== "No", created: iso_(r[4]) })).filter(c => c.id);
}
function tasks_() {
  return tab_(TASK_TAB, TASK_HEAD).getDataRange().getValues().slice(1).map((r, i) => ({ row: i + 2, id: bare_(r[0]), list: bare_(r[1]), name: bare_(r[2]), phone: bare_(r[3]), info: bare_(r[4]), caller: bare_(r[5]),
    status: bare_(r[6]) || "Follow up", next: iso_(r[7]), result: bare_(r[8]), response: bare_(r[9]), note: bare_(r[10]), last: iso_(r[11]), calls: Number(r[12]) || 0, assigned: iso_(r[13]), keep: bare_(r[14]) === "Yes" })).filter(t => t.id);
}
const taskRow_ = t => [text_(t.id), t.list, text_(t.name), text_(t.phone), text_(t.info), t.caller, t.status, t.next ? new Date(t.next) : "", t.result, t.response, text_(t.note), t.last ? new Date(t.last) : "", t.calls, t.assigned ? new Date(t.assigned) : "", t.keep ? "Yes" : ""];
function callLog_() {
  return tab_(CALLLOG_TAB, CALLLOG_HEAD).getDataRange().getValues().slice(1).slice(-5000).map(r => ({ at: iso_(r[0]), callerId: bare_(r[1]), caller: bare_(r[2]), task: bare_(r[3]), list: bare_(r[4]), name: bare_(r[5]), phone: bare_(r[6]),
    result: bare_(r[7]), response: bare_(r[8]), note: bare_(r[9]), next: iso_(r[10]), status: bare_(r[11]) }));
}
const last10_ = v => String(v || "").replace(/\D/g, "").slice(-10);
/* Every phone number a person typed in any of their forms */
const formPhones_ = p => [].concat.apply([], (p.forms || []).map(f => f.answers.filter(x => COL.phone.test(x[0])).map(x => x[1])));
/* Phones and emails of everyone whose main-event payment is confirmed, whichever form they used */
function paid_() {
  const pay = payRows_(), set = new Set();
  registrations_().forEach(p => {
    const x = pay[p.id]; if (!x || x.status !== "Confirmed") return;
    if (p.email) set.add(p.email);
    [p.phone].concat(formPhones_(p)).forEach(ph => { const k = last10_(ph); if (k.length >= 9) set.add(k); });
  });
  return set;
}
/* Registrations brought in by each ambassador, counted like the leaderboard */
function refCounts_() {
  const n = {};
  ["main", "competitions", "talent"].forEach(k => {
    const seen = {};
    readTab_(k).forEach(r => { const who = r.email || r.phone || r.name, a = refKey_(r.ref); if (!who || seen[who] || !a) return; seen[who] = 1; n[a] = (n[a] || 0) + 1; });
  });
  return n;
}
const level_ = n => n >= PRO_ACTIVE_MIN ? "pro" : n > 0 ? "active" : "inactive";
/* Everyone on one list, one entry per phone number, with payment (and activity for ambassadors) */
function contacts_(list, paid) {
  const seen = {}, out = [], refs = list === "ambassador" ? refCounts_() : null;
  paid = paid || paid_();
  readTab_(list).forEach(r => {
    const key = last10_(r.phone);
    if (key.length < 9 || seen[key]) return;
    seen[key] = 1;
    const c = { key, name: r.name || r.email, phone: r.phone, info: [list === "competitions" ? compsOf_(r.comp).join(", ") : "", r.uni].filter(Boolean).join(" · "),
      paid: paid.has(key) || !!(r.email && paid.has(r.email)) };
    if (refs) { c.refs = refs[refKey_(r.code)] || 0; c.level = level_(c.refs); }
    out.push(c);
  });
  return out;
}
/* Adds payment and activity to assigned people. Someone assigned while unpaid is shown as Done once they pay
   (ambassadors stay open). Nothing is written to the sheet, so a rejected payment brings them back. */
function shownTasks_(tasks, paid) {
  paid = paid || paid_();
  const on = {}, amb = {};
  ASSIGN_LISTS.forEach(k => contacts_(k, paid).forEach(c => { on[c.key] = on[c.key] || c.paid; if (k === "ambassador") amb[c.key] = c; }));
  return tasks.map(t => {
    const key = phoneKey_(t), x = { paid: key in on ? on[key] : paid.has(key) };
    if (t.list === "ambassador" && amb[key]) { x.level = amb[key].level; x.refs = amb[key].refs; }
    if (t.status === "Follow up" && (!(key in on) || (x.paid && !t.keep && t.list !== "ambassador"))) Object.assign(x, { status: "Done", next: "", done: x.paid ? "Paid" : "Not on call list" });
    return Object.assign({}, t, x);
  });
}
const phoneKey_ = t => String(t.id).split("|")[1];
const released_ = (list, tasks, paid) => shownTasks_(tasks.filter(t => !t.caller && t.list === list), paid).filter(t => t.status === "Follow up");
function unassigned_(list, tasks, paid) { const taken = new Set(tasks.map(phoneKey_)); return contacts_(list, paid).filter(c => !taken.has(c.key)); }    // one person, one caller
/* Does this person fit the chosen payment ("unpaid", "paid" or "all") and ambassador activity? */
const fits_ = (c, pay, level) => (pay === "all" || (pay === "paid") === !!c.paid) && (!level || c.level === level);
function callHead_() {
  const tasks = tasks_(), pool = {}, avail = {}, paid = paid_();
  ASSIGN_LISTS.forEach(k => {
    const free = unassigned_(k, tasks, paid).concat(released_(k, tasks, paid));
    pool[k] = free.length; avail[k] = {};
    free.forEach(c => { const g = (c.paid ? "paid" : "unpaid") + "|" + (c.level || ""); avail[k][g] = (avail[k][g] || 0) + 1; });
  });
  return { ok: true, generatedAt: new Date().toISOString(), lists: CALL_LISTS, pool, avail, team: team_(), tasks: shownTasks_(tasks, paid), log: callLog_(), competitions: COMPETITIONS.map(c => c[0]) };
}
function addCaller_(name) {
  name = String(name || "").trim().slice(0, 40);
  if (name.length < 2) return { ok: false, message: "Enter the team member's name." };
  return withLock_(() => {
    if (team_().some(c => c.name.toLowerCase() === name.toLowerCase())) return { ok: false, message: "That name is already in the team." };
    const c = { id: "C" + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: newCode_() };
    tab_(TEAM_TAB, TEAM_HEAD).appendRow([c.id, text_(name), text_(c.code), "Yes", new Date()]);
    return { ok: true, id: c.id, code: c.code };
  });
}
function newCode_() { const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 8; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
function setCaller_(id, change) {
  return withLock_(() => {
    const c = team_().find(x => x.id === id); if (!c) return { ok: false, message: "Team member not found." };
    const code = change === "code" ? newCode_() : c.code, active = change === "off" ? "No" : change === "on" ? "Yes" : c.active ? "Yes" : "No";
    tab_(TEAM_TAB, TEAM_HEAD).getRange(c.row, 3, 1, 2).setValues([[text_(code), active]]);
    return { ok: true, code };
  });
}
/* Shares the next unassigned people of a list equally between the chosen callers */
function assignCalls_(list, callerIds, count, pay, level) {
  pay = ["paid", "all"].indexOf(pay) >= 0 ? pay : "unpaid";
  level = list === "ambassador" ? String(level || "") : "";
  if (ASSIGN_LISTS.indexOf(list) < 0) return { ok: false, message: "Choose a list." };
  count = Math.floor(Number(count));
  if (!(count > 0)) return { ok: false, message: "Enter how many people to assign." };
  return withLock_(() => {
    const ids = [].concat(callerIds || []).filter(id => team_().some(c => c.id === id && c.active));
    if (!ids.length) return { ok: false, message: "Choose at least one active team member." };
    const tasks = tasks_(), now = new Date().toISOString(), want = Math.min(count, 500);
    const again = released_(list, tasks).filter(t => fits_(t, pay, level)).slice(0, want);                     // released people go out first
    again.forEach((t, i) => give_(t, ids[i % ids.length]));
    const add = unassigned_(list, tasks).filter(c => fits_(c, pay, level)).slice(0, want - again.length).map((c, i) => taskRow_({ id: list + "|" + c.key, list, name: c.name, phone: c.phone, info: c.info, caller: ids[(again.length + i) % ids.length],
      status: "Follow up", next: "", result: "", response: "", note: "", last: "", calls: 0, assigned: now, keep: c.paid }));
    if (add.length) { const sh = tab_(TASK_TAB, TASK_HEAD); sh.getRange(1, TASK_HEAD.length).setValue(TASK_HEAD[TASK_HEAD.length - 1]); sh.getRange(sh.getLastRow() + 1, 1, add.length, TASK_HEAD.length).setValues(add); }
    return { ok: true, assigned: again.length + add.length };
  });
}
/* Puts one assigned person with another caller, or with nobody ("") */
function give_(t, to) {
  const sh = tab_(TASK_TAB, TASK_HEAD);
  sh.getRange(t.row, 6, 1, 1).setValues([[to]]);
  sh.getRange(t.row, 14, 1, 1).setValues([[new Date()]]);
}
const canTake_ = to => to === "release" || team_().some(c => c.id === to && c.active);
/* Head: transfers or releases a caller's unfinished people (all, or some of one list). Not-called people move first. */
function moveCalls_(from, to, list, count) {
  return withLock_(() => {
    if (!from || from === to || !canTake_(to)) return { ok: false, message: "Choose who to move from and to." };
    let mine = shownTasks_(tasks_()).filter(t => t.caller === from && t.status === "Follow up" && (!list || t.list === list)).sort((a, b) => a.calls - b.calls);
    count = Math.floor(Number(count));
    if (count > 0) mine = mine.slice(0, count);
    mine.forEach(t => give_(t, to === "release" ? "" : to));
    return { ok: true, moved: mine.length };
  });
}
/* Head: shares chosen people equally between one or more callers, or releases them ("release") */
function transferCalls_(ids, to) {
  return withLock_(() => {
    const dest = [].concat(to || []).filter(String);
    if (!dest.length || !dest.every(canTake_) || (dest.length > 1 && dest.indexOf("release") >= 0)) return { ok: false, message: "Choose team members, or release." };
    const want = new Set([].concat(ids || []));
    const rows = shownTasks_(tasks_().filter(t => want.has(t.id))).filter(t => t.status === "Follow up");
    if (!rows.length) return { ok: false, message: "Only unfinished calls can be moved." };
    rows.forEach((t, i) => give_(t, dest[0] === "release" ? "" : dest[i % dest.length]));
    return { ok: true, moved: rows.length };
  });
}
/* Caller: releases or transfers one of their own people */
function passCall_(code, id, to) {
  const a = callerBy_(code); if (!a.c) return { ok: false, auth: true, message: a.message };
  return withLock_(() => {
    if (to === a.c.id || !canTake_(to)) return { ok: false, message: "Choose another team member, or release." };
    const t = shownTasks_(tasks_().filter(x => x.id === id && x.caller === a.c.id))[0];
    if (!t) return { ok: false, message: "This person is no longer assigned to you. Press Refresh." };
    if (t.status !== "Follow up") return { ok: false, message: "This call is already finished." };
    give_(t, to === "release" ? "" : to);
    return { ok: true };
  });
}
function callerBy_(code) {
  const cache = CacheService.getScriptCache(), fails = Number(cache.get("callfail") || 0);
  if (fails >= 40) return { message: "Too many wrong codes. Wait 10 minutes." };
  const want = String(code || "").trim().toUpperCase(), c = want && team_().find(x => x.active && x.code === want);
  if (c) return { c };
  cache.put("callfail", String(fails + 1), 600);
  return { message: "Wrong code. Ask your head for your calling code." };
}
function myCalls_(code) {
  const a = callerBy_(code); if (!a.c) return { ok: false, auth: true, message: a.message };
  const tasks = shownTasks_(tasks_().filter(t => t.caller === a.c.id)), mine = new Set(tasks.map(t => t.id)), log = callLog_();
  return { ok: true, name: a.c.name, id: a.c.id, team: team_().filter(c => c.active && c.id !== a.c.id).map(c => ({ id: c.id, name: c.name })), lists: CALL_LISTS, tasks, history: log.filter(l => mine.has(l.task)), made: log.filter(l => l.callerId === a.c.id).map(l => l.at) };
}
function logCall_(code, p) {
  const a = callerBy_(code); if (!a.c) return { ok: false, auth: true, message: a.message };
  const result = String(p.result || ""), response = String(p.response || ""), status = String(p.status || ""), note = String(p.note || "").trim().slice(0, 300);
  if (CALL_RESULTS.indexOf(result) < 0) return { ok: false, message: "Choose what happened on the call." };
  if (response && CALL_RESPONSES.indexOf(response) < 0) return { ok: false, message: "Unknown response." };
  if (result === "Answered" && !response) return { ok: false, message: "Choose their response." };
  if (response === "Other" && !note) return { ok: false, message: "Write the reason in the note." };
  if (CALL_STATUS.indexOf(status) < 0) return { ok: false, message: "Choose follow up, confirmed or cancelled." };
  let next = "";
  if (status === "Follow up") { const d = new Date(p.next); if (!p.next || isNaN(d)) return { ok: false, message: "Choose when to call again." }; next = d.toISOString(); }
  return withLock_(() => {
    const t = tasks_().find(x => x.id === p.task && x.caller === a.c.id);
    if (!t) return { ok: false, message: "This person is no longer assigned to you. Press Refresh." };
    const now = new Date();
    Object.assign(t, { status, next, result, response, note, last: now.toISOString(), calls: t.calls + 1 });
    tab_(TASK_TAB, TASK_HEAD).getRange(t.row, 1, 1, TASK_HEAD.length).setValues([taskRow_(t)]);
    tab_(CALLLOG_TAB, CALLLOG_HEAD).appendRow([now, a.c.id, text_(a.c.name), text_(t.id), t.list, text_(t.name), text_(t.phone), result, response, text_(note), next ? new Date(next) : "", status]);
    SpreadsheetApp.flush();
    const task = Object.assign({}, shownTasks_([t])[0]); delete task.row;
    return { ok: true, task, entry: { at: now.toISOString(), callerId: a.c.id, caller: a.c.name, task: t.id, result, response, note, next, status } };
  });
}

/* -------------------- REGISTRATION STATUS: ambassadors, competitions, Talent Award --------------------
   Registering → the default (applied, not paid yet)        set by hand or by default
   Cancelled   → dropped out                                set by hand
   Registered  → payment confirmed                          NEVER set by hand and never stored:
                 it is worked out from the Payments tab every time the list is opened. */
const STATUS_TAB = "Registration Status";
const STATUS_HEAD = ["ID", "List", "Name", "Status", "Updated At"];
const STATUS_LISTS = { ambassador: TABS.ambassador, competitions: TABS.competitions, talent: TABS.talent };
const MANUAL_STATUS = ["Registering", "Cancelled"];
function statusRows_() {
  const m = {};
  tab_(STATUS_TAB, STATUS_HEAD).getDataRange().getValues().slice(1).forEach((r, i) => {
    if (r[0]) m[bare_(r[0]).trim().toLowerCase() + "|" + r[1]] = { row: i + 2, status: String(r[3]), updatedAt: r[4] || "" };
  });
  return m;
}
function isPaid_(p, pay, set) {
  if (pay[p.id] && pay[p.id].status === "Confirmed") return true;
  return (!!p.email && set.has(p.email)) || [p.phone].concat(formPhones_(p)).some(ph => { const k = last10_(ph); return k.length >= 9 && set.has(k); });
}
function statusList_() {
  const pay = payRows_(), set = paid_(), saved = statusRows_(), people = [];
  registrations_().forEach(p => {
    const paid = isPaid_(p, pay, set);
    Object.keys(STATUS_LISTS).forEach(list => {
      if (p.types.indexOf(STATUS_LISTS[list]) < 0) return;
      const x = saved[p.id + "|" + list], form = p.forms.filter(f => f.form === STATUS_LISTS[list]);
      people.push({ id: p.id, list, name: p.name, email: p.email, phone: p.phone, university: p.university, competitions: list === "competitions" ? p.competitions : [],
        ts: form.length ? form[form.length - 1].ts : p.ts,
        status: paid ? "Registered" : x && x.status === "Cancelled" ? "Cancelled" : "Registering",
        updatedAt: !paid && x ? iso_(x.updatedAt) : "" });
    });
  });
  return { ok: true, generatedAt: new Date().toISOString(), people };
}
function setRegStatus_(list, id, status) {
  if (!STATUS_LISTS[list]) return { ok: false, message: "Unknown list." };
  if (MANUAL_STATUS.indexOf(status) < 0) return { ok: false, message: "Only Registering or Cancelled can be set by hand. Registered is automatic after payment." };
  const person = findPerson_(id);
  if (!person || person.types.indexOf(STATUS_LISTS[list]) < 0) return { ok: false, message: "That registration was not found. Press Refresh and try again." };
  return withLock_(() => {
    if (isPaid_(person, payRows_(), paid_())) return { ok: false, message: "This person has paid, so the status is locked as Registered." };
    const sh = tab_(STATUS_TAB, STATUS_HEAD), x = statusRows_()[person.id + "|" + list], now = new Date();
    const row = [text_(person.id), list, text_(person.name), status, now];
    if (x) sh.getRange(x.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    SpreadsheetApp.flush();
    return { ok: true, status, updatedAt: now.toISOString() };
  });
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === "stats") { if (!keyOk_(p.key)) return json_({ error: "Invalid admin key" }); return json_(stats_()); }
    if (p.action === "activity") { if (!keyOk_(p.key)) return json_({ error: "Invalid admin key" }); return json_(activity_()); }
    if (p.action === "messages") { if (!keyOk_(p.key)) return json_({ error: "Invalid admin key" }); return json_({ messages: readMessages_() }); }
    if (p.action === "portal") {
      if (p.token) {
        const em = fromToken_(p.token);
        if (em) logActivity_(em, "visit", p.via);
        if (!em) return json_({ ok: false, expired: true, message: "Please sign in again." });
        const r = portalData_(em, strongToken_(p.token));
        if (r.ok && passwordToken_(p.token)) r.token = token_(em, true);      // password sign-ins renew on every visit
        return json_(r);
      }
      return json_(portal_(p.email, p.phone4));
    }
    if (p.action === "announcements") return json_({ announcements: readAnn_().filter(a => a.audience === "all") });
    if (p.action === "file") return json_(getAttachment_(p.id, p.token, p.key));
    return json_({ ok: true, service: "Nuqta-e-Aghaz API" });
  } catch (err) { return json_({ error: String(err) }); }
}

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents || "{}");
    if (p.action === "login") return json_(login_(p.user, p.pass, p.via));
    if (p.action === "sendMessage") return json_(sendMessage_(p.token, p.topic, p.message, p.attachment));
    if (p.action === "resetRequest") return json_(resetRequest_(p.user));
    if (p.action === "resetConfirm") return json_(resetConfirm_(p.user, p.code, p.pass, p.via));
    if (p.action === "changePassword") return json_(changePassword_(p.token, p.pass));
    if (p.action === "gateLookup") return json_(gateLookup_(p.pin, p.q));
    if (p.action === "gateCheckIn") return json_(gateCheckIn_(p.pin, p.id, p.by));
    if (p.action === "gateWalkIn") return json_(gateWalkIn_(p.pin, p.name, p.phone, p.university, p.by));
    if (p.action === "myCalls") return json_(myCalls_(p.code));
    if (p.action === "logCall") return json_(logCall_(p.code, p));
    if (p.action === "passCall") return json_(passCall_(p.code, p.task, p.to));
    if (!keyOk_(p.key)) return json_({ error: "Invalid admin key" });
    if (p.action === "callHead") return json_(callHead_());
    if (p.action === "addCaller") return json_(addCaller_(p.name));
    if (p.action === "setCaller") return json_(setCaller_(p.id, p.change));
    if (p.action === "assignCalls") return json_(assignCalls_(p.list, p.callers, p.count, p.pay, p.level));
    if (p.action === "moveCalls") return json_(moveCalls_(p.from, p.to, p.list, p.count));
    if (p.action === "transferCalls") return json_(transferCalls_(p.ids, p.to));
    if (p.action === "registrations") return json_(registrationList_());
    if (p.action === "statusList") return json_(statusList_());
    if (p.action === "setRegStatus") return json_(setRegStatus_(p.list, p.id, p.status));
    if (p.action === "confirmPayment") return json_(confirmPayment_(p.id, p.amount, p.method, p.note));
    if (p.action === "setPayment") return json_(setPayment_(p.id, p.status, p.note));
    if (p.action === "resendTicket") return json_(resendTicket_(p.id));
    if (p.action === "proof") return json_(getProof_(p.fileId));
    if (p.action === "sendReminders") return json_(startReminders_(["all", "Ambassador", "Participant"].indexOf(p.group) >= 0 ? p.group : "all", p.channel || "email"));
    if (p.action === "remindPeople") return json_(remindPeople_([].concat(p.emails || []).slice(0, 200), p.channel));
    if (p.action === "sendLogin") return json_(sendLoginNow_([].concat(p.emails || []).slice(0, 200)));
    if (p.action === "replyMessage" || p.action === "messageStatus") {
      const r = p.action === "replyMessage" ? replyMessage_(p.id, p.reply, p.attachment) : setMessageStatus_(p.id, p.status);
      return json_(r.error ? r : { ok: true, messages: readMessages_() });
    }
    const sh = annSheet_();
    if (p.action === "announce") {
      if (!p.title || !p.message) return json_({ error: "Title and message are required" });
      sh.appendRow(["A" + Date.now(), new Date(), String(p.title).slice(0, 200), String(p.message).slice(0, 5000), p.audience || "all", p.link || "", !!p.pinned]);
    } else if (p.action === "deleteAnnouncement") {
      const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
      for (let i = ids.length - 1; i >= 1; i--) if (String(ids[i][0]) === String(p.id)) sh.deleteRow(i + 1);
    } else return json_({ error: "Unknown action" });
    CacheService.getScriptCache().remove("stats");
    return json_({ ok: true, announcements: readAnn_() });
  } catch (err) { return json_({ error: String(err) }); }
}

/* -------------------- one-off: create Stall + Sponsor forms --------------------
   Run createStallAndSponsorForms once. It logs both form ids and links; put the ids in
   FORM_IDS (stall) and the links in config.js. Running it again makes new copies. */
function createStallAndSponsorForms() {
  const thanks = "Thank you! The Nuqta-e-Aghaz team will contact you on WhatsApp shortly.\nwww.nuqtaeaghaz.org";
  const stall = FormApp.create("Nuqta-e-Aghaz | Stall Booking")
    .setDescription("Book a stall at Nuqta-e-Aghaz 2026 — 05 December, Faletti's Hotel, Lahore. Booking deadline: 30 November.")
    .setConfirmationMessage(thanks).setCollectEmail(false).setAllowResponseEdits(false);
  stall.addTextItem().setTitle("Full Name").setRequired(true);
  stall.addTextItem().setTitle("Business / Brand Name").setRequired(true);
  stall.addTextItem().setTitle("WhatsApp Number").setRequired(true);
  stall.addTextItem().setTitle("Email").setRequired(true)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().build());
  stall.addMultipleChoiceItem().setTitle("What will you showcase?").setRequired(true)
    .setChoiceValues(["Food & Drinks", "Books & Stationery", "Tech & Gadgets", "Clothing & Accessories", "Startup / Services"]).showOtherOption(true);
  stall.addParagraphTextItem().setTitle("Anything else we should know?");

  const sp = FormApp.create("Nuqta-e-Aghaz | Sponsorship Enquiry")
    .setDescription("Partner with Nuqta-e-Aghaz 2026 and reach 2,000+ university students. Our team will share the full proposal and next steps.")
    .setConfirmationMessage(thanks).setCollectEmail(false).setAllowResponseEdits(false);
  sp.addTextItem().setTitle("Company / Organisation").setRequired(true);
  sp.addTextItem().setTitle("Contact Person (Full Name)").setRequired(true);
  sp.addTextItem().setTitle("WhatsApp Number").setRequired(true);
  sp.addTextItem().setTitle("Email").setRequired(true)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().build());
  sp.addMultipleChoiceItem().setTitle("Plan you're interested in").setRequired(true)
    .setChoiceValues(["Silver — PKR 100,000", "Gold — PKR 300,000", "Platinum — PKR 500,000", "Title Sponsorship — PKR 1,000,000", "Not sure yet / custom"]);
  sp.addParagraphTextItem().setTitle("Message");

  Logger.log("STALL id=" + stall.getId() + " url=" + stall.getPublishedUrl());
  Logger.log("SPONSOR id=" + sp.getId() + " url=" + sp.getPublishedUrl());
}
