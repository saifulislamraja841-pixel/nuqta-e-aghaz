# Nuqta-e-Aghaz — connecting the Google Forms

The site uses your **existing** Google Forms. Nothing new is created, and all old responses are kept and shown in the dashboard and portal.

| Form | Edit link id | On the site |
|---|---|---|
| UET Ambassador Registration | `1Bqs-XiIk80YuAV51vBtzQQLhhdT5dsLZ6K_C72IHBoY` | Ambassadors page → "Register as Ambassador" |
| Competitions Form | `15u_eCT5mSdqM9g7YgKIjjf2ZcmDlgMiEm45PQS2LpZo` | Competitions page → "Register for Competitions" |
| Fiesta (Participants) Registration | `1kJBEDmjI8OOd1b74eWh59VjPNrvVxfPeLBrMFS-tBLA` | Every "Register" button (main event) |
| UET Talent Award 2026 | `1i0rWdSEtUtZt5hvKyZlXgEgXs21JVNTjF7j5u128geI` | Talent Award page → "Apply" |

The ambassador code is pre-filled in the Competitions, Fiesta and Talent forms when a student arrives through a referral link. Stall and Sponsor buttons show "Registration opens shortly" until you add their form links in `config.js`.

## 1. Backend (Apps Script)
Responses are read **directly from the 4 forms** (all old and new responses), so the forms' existing response sheets are left untouched. The account running the script must be an **editor** of all 4 forms.
1. Create a new Google Sheet (e.g. `Nuqta-e-Aghaz Data`) → **Extensions → Apps Script**. Replace `Code.gs` with `apps-script/Code.gs`.
2. Set `ADMIN_KEY` at the top to a long password (the dashboard stays locked while it is the placeholder).
3. Run `setup` once and allow the permissions. It installs the triggers and prepares the **Ambassador form's response sheet**:
   - **Reference Number** (column B): numbers you typed by hand are kept. Any row without one gets the next number after the highest (`NEA40` → `NEA41` …). Numbers are never reused.
   - **Portal Password**, **Login Sent**, **Status** are added at the end. Username = reference number.
   - A repeat sign-up (same email, WhatsApp number or UET registration number as an earlier row) gets no new number; Status says `Duplicate of NEAxx`.
   - Write `rejected` in Status to remove someone. Clear **Login Sent** to email someone their login again.
   - From then on, each new ambassador is emailed their reference number, username, password and portal link within a minute. Duplicates are emailed their existing details.
   - Run `emailLoginsToExistingAmbassadors` once to email everyone who signed up before setup. Gmail allows about 100 emails a day; run it again the next day if it stops.
4. **Deploy → New deployment → Web app** · Execute as **Me** · Access **Anyone** → copy the `/exec` URL.

## 2. Site
Paste the `/exec` URL into `scriptUrl` in `config.js`, commit and push. The VPS pulls from GitHub.

## 3. Messages and portal activity
Two new tabs are created in the data spreadsheet when the updated script first runs:

- **Messages**: questions people send from **My Portal → Ask the team**. Answer them in **Dashboard → Messages**. Everything stays in the portal: the reply appears in their portal, and no email is sent (set `EMAIL_REPLIES = true` if you ever want replies emailed too). You can also type a reply straight into the **Reply** column. Status is `Open`, `Answered` or `Closed`. Each person can send at most 5 messages an hour.
- **WhatsApp alert on the official number**: every new portal message is sent as a WhatsApp message to `WHATSAPP_ALERT_NUMBER` (0348 4243350) through the free CallMeBot API. One-time setup, done on the phone that has the official WhatsApp:
  1. Open the CallMeBot WhatsApp page (https://www.callmebot.com/blog/free-api-whatsapp-messages/), save the bot's number shown there in the phone's contacts.
  2. From the official WhatsApp, send the bot: `I allow callmebot to send me messages`
  3. The bot replies with an API key. Paste it into `WHATSAPP_APIKEY` at the top of `Code.gs` **in the Apps Script editor only** (don't put it on GitHub), then Save.
  4. Select `testWhatsAppAlert` and click **Run**. Google asks once for permission to "connect to an external service": allow it. A test message should arrive on the official number.
  If the key doesn't arrive within 2 minutes, try again after 24 hours. Leaving `WHATSAPP_APIKEY` empty turns alerts off; the dashboard inbox always shows every message.
- **Portal Activity**: one row for each sign-in (`login`) and for each return visit while still signed in (`visit`, counted at most once every 30 minutes per person). **Dashboard → Portal activity** turns this into the report: accounts, who has logged in, who never has, active today and this week, people per day, and a searchable list you can export to CSV, e.g. to send a reminder to everyone who never logged in.

Activity is only recorded from the moment the updated script is deployed. Earlier logins were not tracked.

**Updating the script:** paste the new `Code.gs` but **keep your own `ADMIN_KEY` line**. Save (no need to run `setup` again; the new tabs create themselves), then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The `/exec` URL stays the same.

## Payments, tickets and event-day attendance
- **Dashboard → Registrations & payments** lists everyone from all forms. Open a person, check the money in your JazzCash / bank statement, then **Confirm payment**. They get a ticket code + QR by email and in their portal. Results are saved in the **Payments** tab.
- **checkin.html** records who came (paid or not; nobody is stopped). Volunteers sign in with `GATE_PIN` (set it in the Apps Script editor only, 8+ characters), scan the QR or search by name / phone, and add walk-ins. Dashboard filter **Came** + Export CSV gives the attendance list.
- Updating: paste the new `Code.gs` (keep your `ADMIN_KEY` and `WHATSAPP_APIKEY`, set `GATE_PIN`), run `authorizeAttachments` once and allow permissions (no need to run `setup` again), then deploy a **New version**.

## 4. Mobile app (Android + iPhone, no app store)
The site is also an installable app. **Share this link on WhatsApp: `https://www.nuqtaeaghaz.org/install.html`**. The page shows each phone its own steps:
- **Android (Chrome):** an "Install the app" button, or ⋮ → *Install app*. It appears in the app drawer like any other app.
- **iPhone (Safari):** Share → *Add to Home Screen*. Apple does not allow installing apps from a file, so this is the only way without the App Store.

Inside the app: its own home screen (`app.html`) with countdown, portal status, quick actions and announcements; a bottom tab bar on every page; people stay signed in to the portal for 14 days; recent screens open offline.

Files: `manifest.webmanifest` (name, icons), `sw.js` (offline cache; change `VERSION` in it after big updates), `app.html`, `install.html`, `offline.html`, `assets/mobile.css`, `assets/app/` (icons). The site must be on **https** for installing to work.

**Optional Android APK file** (for people who'd rather install a file): once the site is live, go to **pwabuilder.com**, enter `https://www.nuqtaeaghaz.org/app.html`, choose **Android → Generate package** and download the zip. Upload the `.apk` from it to the server (e.g. `/downloads/nuqta.apk`) and set `app.apkUrl` in `config.js`. The install page then shows a "Download the APK file" button. Android will ask people to allow installing from their browser or WhatsApp the first time.

## Privacy
- Ambassador names and referral counts are **not shown publicly**. Each ambassador sees only their own code, link, counts and rank in **My Portal** (reference number + password; other attendees use email + last 4 digits of their phone).
- The full leaderboard is only in the team dashboard (admin key).
- `.git`, `apps-script/` and `*.md` are blocked by the web server.

### Ambassadors: My students
An ambassador's portal lists everyone who typed their code, as Confirmed, Pending or Rejected, with WhatsApp and Call buttons. It appears only after signing in with the ambassador password or an emailed reset code (not email + phone digits; sessions already open on 3 Dec 2026 keep it until they expire). Portal passwords never expire, and password sign-ins renew on each visit, because it shows phone numbers. Codes typed wrongly (for example a person's name) appear in nobody's list.

### Reading amounts from screenshots
On **Registrations & payments** press **Read amounts**. The browser reads each payment screenshot (nothing goes to an outside service) and shows the amount and transaction ID on the row; **Confirm** then uses that amount. **⚠ Check amount** lists readings that differ from the fee, could not be read, or share a transaction ID. Type a transaction ID (or its last digits) in the search box to find it; **⚠ Duplicate TID** lists people who share one, side by side. Readings are saved in that browser only. A reading can be wrong and a screenshot can be fake: check that the money arrived. The reader lives in `assets/vendor/ocr/` (Tesseract.js, Apache 2.0).

### Calling team
Dashboard → **Calling team** (admin key): add members (each gets a calling code), assign people from Ambassadors, Talent Award, Competitions or unpaid Main event (one phone number goes to one caller), move unfinished calls, and watch calls in the last hour, per hour, per day, overdue follow-ups, latest responses and full history. Members open `calls.html` with their code, call, and log what happened, the response, a note and the next call time until Confirmed or Cancelled. Data is kept in the sheet tabs **Team**, **Call Tasks** and **Call Log**. Marking a call Confirmed does not confirm a payment.

### Brevo email backup (optional)
Gmail sends about 100 automatic emails a day. When that is used up, the script can send through Brevo (free plan: 300 a day). In Brevo: verify a sender email and create an API key. In Apps Script: **Project Settings → Script properties**, add `BREVO_KEY` and `BREVO_SENDER`. Run `testBrevo` once. Never put the key in a file.

### Hostinger email (optional, used first)
Needs a Hostinger Email mailbox on the domain (DNS records for the domain must be added). In hPanel: **Emails → your domain → Agentic Mail → API access**, create a token that can send. In Apps Script **Script properties** add `HOSTINGER_MAIL_TOKEN` (and `HOSTINGER_SENDER` if the token covers several mailboxes). Run `testHostinger` once. If Hostinger refuses an email, Gmail and then Brevo are used.
