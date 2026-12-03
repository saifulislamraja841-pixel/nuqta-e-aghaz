/* Dashboard → Registrations & payments */
window.NuqtaPayments = function (getKey) {
  const N = Nuqta; let DATA = null, filter = "all", open = "", arm = "";
  let rowArm = null, armT = 0; const saving = new Set();          // row buttons: second click needed, one save per person
  const st = p => (p.payment && p.payment.status) || "Pending";
  const inside = p => !!(p.payment && p.payment.checkedInAt);
  const F = [["all", "All", () => true], ["Pending", "Not confirmed", p => st(p) === "Pending"], ["Confirmed", "Paid", p => st(p) === "Confirmed"], ["Rejected", "Rejected", p => st(p) === "Rejected"], ["check", "⚠ Check amount", p => flagged(p)], ["dup", "⚠ Duplicate TID", p => sameTid(p).length > 0], ["in", "Came", inside]];
  const badge = p => st(p) === "Confirmed" ? '<span class="badge ok">✓ Paid</span>' : st(p) === "Rejected" ? '<span class="badge no">✕ Rejected</span>' : '<span class="badge gold">Not confirmed</span>';
  const wa = ph => { let d = String(ph).replace(/\D/g, "").replace(/^0092/, "92"); if (/^0/.test(d)) d = "92" + d.slice(1); else if (/^3\d{9}$/.test(d)) d = "92" + d; return d; };
  const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  async function call(payload) { const r = await N.post(Object.assign({ key: getKey() }, payload)); if (r.ok === false) throw new Error(r.message || "Failed"); return r; }

  let busy = false;

  /* ---- amounts read from the payment screenshots (kept in this browser) ---- */
  const SKEY = "nq-scan-v1";
  let scans = {}; try { scans = JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { /* storage off */ }
  const saveScans = () => { try { localStorage.setItem(SKEY, JSON.stringify(scans)); } catch (e) { /* storage full or off */ } };
  const payShot = p => filesOf(p).find(payFile);
  const scanOf = p => { const x = payShot(p); return x ? scans[x.id] : null; };
  let tids = {};                                              // transaction ID -> people who sent it
  const cleanTid = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  /* every transaction ID known for a person: read from the screenshot, saved when confirming, or typed in a form */
  function tidsOf(p) {
    const out = new Set(), s = scanOf(p), note = String((p.payment && p.payment.note) || "").match(/\bTID\W*([A-Z0-9]{6,})/i);
    if (s && s.tid) out.add(cleanTid(s.tid));
    if (note) out.add(cleanTid(note[1]));
    p.forms.forEach(f => f.answers.forEach(a => { if (!/transaction|\btid\b|\btrx\b/i.test(a[0])) return; const v = cleanTid(a[1]); if (/^[A-Z]{0,4}\d{8,}$/.test(v)) out.add(v); }));
    return [...out];
  }
  const sameTid = p => [...new Set(tidsOf(p).flatMap(t => tids[t] || []))].filter(n => n.id !== p.id);
  const differs = p => { const s = scanOf(p); return !!(s && s.amount && p.expected && s.amount !== p.expected); };
  function flagged(p) { const s = scanOf(p); return !!s && (!s.amount || differs(p)) || sameTid(p).length > 0; }
  function reading(p) {
    const s = scanOf(p), ids = tidsOf(p); if (!s && !ids.length) return "";
    const line = (cls, text) => `<div class="scan ${cls}">${text}</div>`;
    let h = !s ? "" : !s.amount ? line("bad", "⚠ " + N.esc(s.skip || (s.receipt ? "Amount not readable. Check by eye" : "Does not look like a receipt")))
      : differs(p) ? line("bad", `⚠ Screenshot shows <b>Rs. ${N.fmt(s.amount)}</b>, due ${N.fmt(p.expected)}`) : line("good", `Screenshot shows <b>Rs. ${N.fmt(s.amount)}</b>`);
    ids.forEach(t => { h += line("", "TID " + N.esc(t)); });
    const twins = sameTid(p); if (twins.length) h += line("bad", "⚠ Same transaction ID as " + N.esc(twins.map(n => n.name || n.email).slice(0, 3).join(", ")));
    return h;
  }
  const toRead = () => DATA.people.filter(p => payShot(p) && !scanOf(p));
  let scanning = null;                                        // {done, total, stop}
  function scanButton() {
    const b = N.$("#regScan"), left = DATA ? toRead().length : 0;
    b.textContent = scanning ? (scanning.stop ? "Stopping…" : `Stop reading (${scanning.done}/${scanning.total})`) : left ? `🔍 Read amounts (${left})` : "🔍 Amounts read";
    b.disabled = !DATA || (scanning ? scanning.stop : !left);
  }
  async function readOne(p) {
    const x = payShot(p), r = await call({ action: "proof", fileId: x.id });   // a failed download is tried again next time
    if (!isImg(r.mime)) return { amount: 0, tid: "", receipt: false, skip: "Not a picture. Check by eye" };
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: r.mime }));
    try { return await NuqtaScan.read(url); } finally { URL.revokeObjectURL(url); }
  }
  async function readAll() {
    if (scanning) { scanning.stop = true; return scanButton(); }
    const queue = list(true).concat(DATA.people).filter((p, i, a) => a.indexOf(p) === i && payShot(p) && !scanOf(p));   // what is on screen first
    const job = scanning = { done: 0, total: queue.length, stop: false }; let failed = 0, streak = 0, lastError = "";
    scanButton(); N.toast("Reading screenshots. Keep this page open.");
    try { await NuqtaScan.load(); } catch (e) { scanning = null; scanButton(); return N.toast("The reader could not start: " + (e.message || e)); }
    const worker = async () => {
      while (queue.length && !job.stop) {
        const p = queue.shift();
        try { scans[payShot(p).id] = await readOne(p); saveScans(); streak = 0; }
        catch (e) { failed++; lastError = e.message || String(e); if (++streak >= 6) job.stop = true; }
        job.done++; render();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    scanning = null; render();
    N.toast(failed ? `Finished. ${failed} could not be opened (${lastError}). Press Read amounts to try them again.` : job.stop ? "Stopped. What was read is saved." : "All screenshots read. Check the ⚠ ones.");
  }
  /* ---- uploaded screenshots: hover for a preview, click for full size ---- */
  const cache = new Map();                                   // fileId -> promise of {mime, url}
  const isImg = m => /^image\/(png|jpe?g|webp|gif)$/.test(m);
  const payFile = x => /pay|screen|receipt|transaction|proof|fee/i.test(x.label);
  const filesOf = p => p.forms.flatMap(f => f.files).sort((a, b) => payFile(b) - payFile(a));      // payment screenshot first
  const noAccess = id => `<div class="pv-msg">This screenshot is locked. The organisation Google account (which owns the forms) must share its upload folder with the account that runs the script.<br><a href="https://drive.google.com/open?id=${encodeURIComponent(id)}" target="_blank" rel="noopener">Open in Drive ↗</a></div>`;
  const failed = (id, e) => /cannot open/i.test(e.message) ? noAccess(id) : `<div class="pv-msg">${N.esc(e.message)}</div>`;
  function file(id) {
    if (!cache.has(id)) {
      const job = call({ action: "proof", fileId: id }).then(r => {
        const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
        return { mime: r.mime, url: URL.createObjectURL(new Blob([bytes], { type: isImg(r.mime) || r.mime === "application/pdf" ? r.mime : "application/octet-stream" })) };
      });
      job.catch(() => cache.delete(id));                     // try again next time
      cache.set(id, job);
    }
    return cache.get(id);
  }
  const pop = document.createElement("div"); pop.className = "pv-pop"; pop.hidden = true; document.body.appendChild(pop);
  const box = document.createElement("div"); box.className = "pv-box"; box.hidden = true; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); document.body.appendChild(box);
  let hoverT = 0, hoverId = "", view = null;
  function hidePop() { clearTimeout(hoverT); hoverId = ""; pop.hidden = true; }
  function hover(el, id) {
    hidePop(); hoverId = id;
    hoverT = setTimeout(async () => {
      const place = () => { const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
        pop.style.left = Math.max(8, r.left - w - 12 > 0 ? r.left - w - 12 : Math.min(r.right + 12, innerWidth - w - 8)) + "px";
        pop.style.top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, innerHeight - h - 8)) + "px"; };
      pop.innerHTML = '<div class="pv-msg">Loading screenshot…</div>'; pop.hidden = false; place();
      try { const f = await file(id); if (hoverId !== id) return;
        pop.innerHTML = isImg(f.mime) ? `<img src="${f.url}" alt="Preview">` : '<div class="pv-msg">Not an image. Click to open it.</div>';
        const img = pop.querySelector("img"); if (img) img.onload = place; }
      catch (e) { if (hoverId !== id) return; pop.innerHTML = failed(id, e); }
      place();
    }, 250);
  }
  async function show() {
    const v = view, x = v.files[v.i];
    box.innerHTML = `<div class="pv-bar"><b>${N.esc(v.name)}</b><span>${N.esc(x.label)}${v.files.length > 1 ? ` · ${v.i + 1} of ${v.files.length}` : ""}</span>
      ${v.files.length > 1 ? '<button class="btn btn-ghost btn-sm" data-pv="prev">‹ Previous</button><button class="btn btn-ghost btn-sm" data-pv="next">Next ›</button>' : ""}
      <a class="btn btn-ghost btn-sm" href="https://drive.google.com/open?id=${encodeURIComponent(x.id)}" target="_blank" rel="noopener">Drive ↗</a>
      <button class="btn btn-primary btn-sm" data-pv="close">Close</button></div><div class="pv-body"><div class="pv-msg">Loading…</div></div>`;
    const body = box.querySelector(".pv-body");
    try { const f = await file(x.id); if (view !== v || v.files[v.i] !== x) return;
      body.innerHTML = isImg(f.mime) ? `<img src="${f.url}" alt="${N.esc(x.label)}" title="Click to zoom">` : f.mime === "application/pdf" ? `<iframe src="${f.url}" title="${N.esc(x.label)}"></iframe>` : '<div class="pv-msg">This file cannot be previewed. Use Drive.</div>'; }
    catch (e) { if (view === v) body.innerHTML = failed(x.id, e); }
  }
  function openBox(id, fileId) {
    const p = DATA.people.find(x => x.id === id); if (!p) return; hidePop();
    const files = filesOf(p); view = { name: p.name || p.email, files, i: Math.max(0, files.findIndex(x => x.id === fileId)) };
    box.hidden = false; document.body.style.overflow = "hidden"; show();
  }
  function closeBox() { view = null; box.hidden = true; document.body.style.overflow = ""; }
  const step = d => { view.i = (view.i + d + view.files.length) % view.files.length; show(); };
  box.addEventListener("click", e => {
    const b = e.target.closest("[data-pv]");
    if (b) return b.dataset.pv === "close" ? closeBox() : step(b.dataset.pv === "next" ? 1 : -1);
    if (e.target.tagName === "IMG") return e.target.parentElement.classList.toggle("zoom");
    if (e.target.classList.contains("pv-body")) closeBox();
  });
  addEventListener("keydown", e => { if (!view) return; if (e.key === "Escape") closeBox(); if (view && view.files.length > 1 && /Arrow(Left|Right)/.test(e.key)) step(e.key === "ArrowRight" ? 1 : -1); });
  for (const sel of ["#regTable", "#regDetail"]) {
    N.$(sel).addEventListener("mouseover", e => { const b = e.target.closest("[data-shot]"); if (b && !b.contains(e.relatedTarget) && matchMedia("(hover: hover)").matches) hover(b, b.dataset.shot); });
    N.$(sel).addEventListener("mouseout", e => { const b = e.target.closest("[data-shot]"); if (b && !b.contains(e.relatedTarget)) hidePop(); });
    N.$(sel).addEventListener("click", e => { const b = e.target.closest("[data-shot]"); if (b) openBox(b.dataset.person, b.dataset.shot); });
  }
  const shotBtn = (p, x, text) => `<button type="button" class="btn btn-sm btn-ghost" data-shot="${N.esc(x.id)}" data-person="${N.esc(p.id)}">${text}</button>`;

  async function load() {
    if (busy) return; busy = true;                       // never stack slow requests
    if (!DATA) N.$("#regCount").textContent = "Loading… the first time can take up to 2 minutes";
    try { DATA = await call({ action: "registrations" }); } catch (e) { N.$("#regCount").textContent = "Could not load: " + e.message + " (is the new Apps Script version deployed?)"; return; }
    finally { busy = false; }
    N.$("#regUpdated").textContent = "Updated " + new Date(DATA.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    render();
  }
  function list(ignoreStatus) {
    const q = N.$("#regSearch").value.toLowerCase().trim().replace(/^(tid|trx id|transaction id)?\s*[:#]\s*|^tid\s+/, ""), t = N.$("#regType").value, f = F.find(x => x[0] === filter)[2];
    return DATA.people.filter(p => (!t || p.types.includes(t)) && (ignoreStatus || f(p)) &&
      (!q || [p.name, p.email, p.phone, p.university, p.ref, p.payment && p.payment.ticket, ...tidsOf(p)].join(" ").toLowerCase().includes(q))).sort(filter === "dup" && !ignoreStatus ? byTid : order());
  }
  const byTid = (a, b) => (tidsOf(a).find(t => (tids[t] || []).length > 1) || "").localeCompare(tidsOf(b).find(t => (tids[t] || []).length > 1) || "") || a.ts.localeCompare(b.ts);   // twins side by side
  /* ts = when the person's latest form was submitted */
  function order() {
    const by = N.$("#regSort").value;
    return by === "name" ? (a, b) => a.name.localeCompare(b.name) : by === "old" ? (a, b) => a.ts.localeCompare(b.ts) : (a, b) => b.ts.localeCompare(a.ts);
  }
  /* Confirm / Reject right on the row */
  const rowAmount = p => { const s = scanOf(p); return (p.payment && p.payment.amount) || (s && s.amount) || p.expected || 0; };
  function rowButtons(p) {
    if (saving.has(p.id)) return '<button type="button" class="btn btn-sm btn-ghost" disabled>Saving…</button>';
    const armed = a => rowArm && rowArm.id === p.id && rowArm.a === a && (a !== "ok" || rowArm.amount === rowAmount(p));
    const btn = (a, cls, text, sure) => `<button type="button" class="btn btn-sm ${armed(a) ? "btn-gold" : cls}" data-row="${a}" data-id="${N.esc(p.id)}">${armed(a) ? sure : text}</button>`;
    const amt = rowAmount(p) ? " " + N.fmt(rowAmount(p)) : "";
    return (st(p) !== "Confirmed" ? btn("ok", "btn-primary", "✓ Confirm" + amt, "Sure? Confirm" + amt) : "") +
      (st(p) !== "Rejected" ? btn("no", "btn-ghost btn-no", "✕ Reject", "Sure? Reject") : "");
  }
  const emailNote = r => r.emailed ? " · email sent" : r.noEmail ? " · no email address" : r.alreadyTold ? " · already emailed" : " · EMAIL NOT SENT";
  const confirmNote = r => r.emailed ? " · email sent" : r.noEmail ? " · no email address" : " · no new email sent (use Resend email if needed)";
  function disarm() { clearTimeout(armT); rowArm = null; }
  async function rowAction(id, a) {
    const p = DATA.people.find(x => x.id === id); if (!p || saving.has(id)) return;
    if (a === "ok" && !rowAmount(p)) { openDetail(id); return N.toast("No fee is set for this person. Enter the amount here."); }
    if (!rowArm || rowArm.id !== id || rowArm.a !== a || (a === "ok" && rowArm.amount !== rowAmount(p))) {
      disarm(); rowArm = { id, a, at: Date.now(), amount: rowAmount(p) }; armT = setTimeout(() => { rowArm = null; render(); }, 5000); return render();
    }
    if (Date.now() - rowArm.at < 400) return;                      // an accidental double-click is not a yes
    disarm(); saving.add(id); render();
    const y = p.payment || {}, s = scanOf(p) || {};
    try {
      const r = await call(a === "ok" ? { action: "confirmPayment", id, amount: rowAmount(p), method: y.method || s.method || "", note: s.tid ? "TID " + s.tid + " (read from screenshot)" : "" } : { action: "setPayment", id, status: "Rejected", note: "" });
      DATA.people.find(x => x.id === id).payment = r.payment;
      N.toast((p.name || p.email) + (a === "ok" ? ": payment confirmed" + confirmNote(r) : ": rejected" + emailNote(r)));
    } catch (err) { N.toast((p.name || p.email) + ": " + err.message); }
    saving.delete(id); render(); if (open === id) detail();
  }
  function openDetail(id) { open = id; arm = ""; detail(); N.$("#regDetail").scrollIntoView({ behavior: "smooth" }); }

  const indexTids = () => { tids = {}; DATA.people.forEach(p => tidsOf(p).forEach(t => (tids[t] = tids[t] || []).push(p))); };
  function render() {
    if (!DATA) return;
    indexTids();
    scanButton();
    const all = DATA.people, paid = all.filter(p => st(p) === "Confirmed"), pend = all.filter(p => st(p) === "Pending").length;
    const kpi = (l, v, foot, hi) => `<div class="kpi${hi ? " kpi-hi" : ""}"><div class="lbl">${l}</div><b>${N.fmt(v)}</b><div class="kpi-foot">${foot}</div></div>`;
    N.$("#payBadge").textContent = pend || "";
    N.$("#regKpis").innerHTML = kpi("Registered", all.length, "People, all forms", true) + kpi("Paid", paid.length, "Payment confirmed") + kpi("Not confirmed", pend, "Waiting for a check") +
      kpi("Rejected", all.filter(p => st(p) === "Rejected").length, "Could not verify") + kpi("Collected (PKR)", paid.reduce((s, p) => s + p.payment.amount, 0), "Confirmed amounts") + kpi("Came", all.filter(p => p.payment && p.payment.checkedInAt).length, "On event day");
    const base = list(true);
    N.$("#regFilter").innerHTML = F.map(([k, l, f]) => `<button data-f="${k}" class="${k === filter ? "on" : ""}">${l} <span>${N.fmt(base.filter(f).length)}</span></button>`).join("");
    const rows = list(), shown = rows.slice(0, 300);
    N.$("#regCount").textContent = N.fmt(rows.length) + " people" + (rows.length > shown.length ? " · showing 300, search to find others" : "") + " · Gmail emails left today: " + DATA.quota;
    N.$("#regTable").innerHTML = `<thead><tr><th>Name</th><th>Payment</th><th>Registered</th><th>Phone</th><th>University</th><th>Registered for</th><th>Referral</th><th class="num">Due</th></tr></thead><tbody>` +
      (shown.map(p => `<tr><td class="reg-name">${N.esc(p.name || "(no name)")}<small>${N.esc(p.email)}</small></td>
      <td class="reg-pay">${badge(p)}${p.payment && p.payment.ticket && st(p) === "Confirmed" ? ` <small>${N.esc(p.payment.ticket)}</small>` : ""}
        ${reading(p)}
        <div class="reg-btns">${rowButtons(p)}${filesOf(p).length ? shotBtn(p, filesOf(p)[0], payFile(filesOf(p)[0]) ? "📷 Screenshot" : "📎 File") : ""}<button type="button" class="btn btn-sm btn-ghost" data-open="${N.esc(p.id)}">Open</button></div></td>
      <td style="white-space:nowrap">${when(p.ts)}</td><td>${p.phone ? `<a href="https://wa.me/${wa(p.phone)}" target="_blank" rel="noopener">${N.esc(p.phone)}</a>` : ""}</td>
      <td>${N.esc(p.university)}</td><td>${N.esc(p.types.join(", "))}<small>${N.esc(p.competitions.join(", "))}</small></td><td class="code">${N.esc(p.ref)}${p.ref && !p.refValid ? "<small>unknown code</small>" : ""}</td>
      <td class="num">${p.expected ? N.fmt(p.expected) : "—"}</td></tr>`).join("") || '<tr><td colspan="8" class="empty">Nobody here.</td></tr>') + "</tbody>";
  }
  function detail() {
    const el = N.$("#regDetail"), p = DATA.people.find(x => x.id === open); el.hidden = !p; if (!p) return;
    const y = p.payment || {}, ok = st(p) === "Confirmed", s = scanOf(p) || {};
    el.innerHTML = `<div class="panel-head"><div><h3>${N.esc(p.name || p.email)} ${badge(p)}</h3><div class="sub">${N.esc([p.email, p.phone, p.university].filter(Boolean).join(" · "))}</div></div><button class="btn btn-ghost btn-sm" data-a="close">Close</button></div>
    <div class="rd-grid"><div>${p.forms.map(f => `<h3 style="margin-top:10px">${N.esc(f.form)} <small class="sub">${when(f.ts)}</small></h3>${f.answers.map(a => `<div class="rd-q"><span>${N.esc(a[0])}</span><div>${N.esc(a[1])}</div></div>`).join("")}
      ${f.files.map(x => `<div class="proof">${shotBtn(p, x, "🔍 View big: " + N.esc(x.label))} <a href="https://drive.google.com/open?id=${encodeURIComponent(x.id)}" target="_blank" rel="noopener">Open in Drive ↗</a></div>`).join("")}`).join("")}</div>
    <div>${reading(p)}<div class="field"><label>Amount received (PKR)</label><input class="input" id="rdAmt" type="number" min="0" value="${y.amount || s.amount || p.expected || ""}"></div>
      <div class="field"><label>Paid by</label><select class="select" id="rdMethod">${["JazzCash", "Easypaisa", "Bank transfer", "Cash", "Complimentary", "Other"].map(m => `<option ${(y.method || s.method) === m ? "selected" : ""}>${m}</option>`).join("")}</select></div>
      <div class="field"><label>Transaction ID / note (the reason, if rejecting)</label><input class="input" id="rdNote" maxlength="300" value="${N.esc(y.note || (s.tid ? "TID " + s.tid : ""))}"></div>
      ${ok ? `<p class="sub">Ticket <b>${N.esc(y.ticket)}</b>${y.checkedInAt ? " · came " + when(y.checkedInAt) : ""}</p>` : ""}
      <div class="inline"><button class="btn btn-sm ${arm === "ok" ? "btn-gold" : "btn-primary"}" data-a="ok">${arm === "ok" ? "Click again: money checked" : ok ? "Save changes" : "Confirm payment"}</button>
      ${ok ? '<button class="btn btn-ghost btn-sm" data-a="mail">Resend email</button>' : ""}
      <button class="btn btn-sm ${arm === "no" ? "btn-gold" : "btn-ghost"}" data-a="no">${arm === "no" ? "Click again to reject" : "Reject"}</button>
      ${st(p) !== "Pending" ? `<button class="btn btn-sm ${arm === "undo" ? "btn-gold" : "btn-ghost"}" data-a="undo">${arm === "undo" ? "Click again to undo" : "Undo (not confirmed)"}</button>` : ""}</div></div></div>`;
  }
  N.$("#regDetail").addEventListener("click", async e => {
    const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "close") { open = ""; return detail(); }
    const amount = N.$("#rdAmt").value, method = N.$("#rdMethod").value, note = N.$("#rdNote").value.trim();
    if (a === "ok" && amount === "") return N.toast("Enter the amount received");
    if (a !== "mail" && arm !== a) { arm = a; const keep = [amount, method, note]; detail(); [N.$("#rdAmt").value, N.$("#rdMethod").value, N.$("#rdNote").value] = keep; return; }
    arm = ""; b.disabled = true; b.textContent = "Saving…"; const id = open;
    try {
      const r = await call(a === "ok" ? { action: "confirmPayment", id, amount, method, note } : a === "mail" ? { action: "resendTicket", id } : { action: "setPayment", id, status: a === "no" ? "Rejected" : "Pending", note });
      DATA.people.find(x => x.id === id).payment = r.payment;
      N.toast(a === "ok" ? "Payment confirmed" + confirmNote(r) : a === "mail" ? "Email sent" : a === "no" ? "Rejected" + emailNote(r) : "Saved");
    } catch (err) { N.toast(err.message); }
    render(); detail();
  });
  N.$("#regTable").addEventListener("click", e => { const r = e.target.closest("[data-row]"); if (r) return rowAction(r.dataset.id, r.dataset.row); const b = e.target.closest("[data-open]"); if (b) openDetail(b.dataset.open); });
  N.$("#regFilter").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; render(); } });
  N.$("#regSearch").addEventListener("input", render); N.$("#regType").addEventListener("change", render);
  N.$("#regSort").addEventListener("change", render);
  N.$("#regScan").addEventListener("click", () => { if (DATA) readAll(); });
  N.$("#regRefresh").addEventListener("click", () => load().then(() => N.toast("Updated")));
  N.$("#regCsv").addEventListener("click", () => {
    if (!DATA) return;
    const rows = [["Name", "Registered", "Phone", "Email", "University", "Registered for", "Referral", "Payment", "Amount", "Method", "Ticket", "Came at", "Screenshot shows", "Transaction ID", "Same transaction ID as"],
      ...list().map(p => { const y = p.payment || {}; return [p.name, when(p.ts), p.phone, p.email, p.university, p.types.join(" + "), p.ref, st(p), y.amount || "", y.method || "", st(p) === "Confirmed" ? y.ticket : "", when(y.checkedInAt), (scanOf(p) || {}).amount || "", tidsOf(p).join(" / "), sameTid(p).map(n => n.name || n.email).join(", ")]; })];
    const cell = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "nuqta-registrations.csv"; a.click();
  });
  return { load };
};
