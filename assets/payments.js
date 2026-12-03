/* Dashboard → Registrations & payments */
window.NuqtaPayments = function (getKey) {
  const N = Nuqta; let DATA = null, filter = "all", open = "", arm = "";
  const st = p => (p.payment && p.payment.status) || "Pending";
  const inside = p => !!(p.payment && p.payment.checkedInAt);
  const F = [["all", "All", () => true], ["Pending", "Not confirmed", p => st(p) === "Pending"], ["Confirmed", "Paid", p => st(p) === "Confirmed"], ["Rejected", "Rejected", p => st(p) === "Rejected"], ["in", "Came", inside]];
  const badge = p => st(p) === "Confirmed" ? '<span class="badge ok">✓ Paid</span>' : st(p) === "Rejected" ? '<span class="badge no">✕ Rejected</span>' : '<span class="badge gold">Not confirmed</span>';
  const wa = ph => { let d = String(ph).replace(/\D/g, "").replace(/^0092/, "92"); if (/^0/.test(d)) d = "92" + d.slice(1); else if (/^3\d{9}$/.test(d)) d = "92" + d; return d; };
  const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  async function call(payload) { const r = await N.post(Object.assign({ key: getKey() }, payload)); if (r.ok === false) throw new Error(r.message || "Failed"); return r; }

  let busy = false;
  async function load() {
    if (busy) return; busy = true;                       // never stack slow requests
    if (!DATA) N.$("#regCount").textContent = "Loading… the first time can take up to 2 minutes";
    try { DATA = await call({ action: "registrations" }); } catch (e) { N.$("#regCount").textContent = "Could not load: " + e.message + " (is the new Apps Script version deployed?)"; return; }
    finally { busy = false; }
    N.$("#regUpdated").textContent = "Updated " + new Date(DATA.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    render();
  }
  function list(ignoreStatus) {
    const q = N.$("#regSearch").value.toLowerCase().trim(), t = N.$("#regType").value, f = F.find(x => x[0] === filter)[2];
    return DATA.people.filter(p => (!t || p.types.includes(t)) && (ignoreStatus || f(p)) &&
      (!q || [p.name, p.email, p.phone, p.university, p.ref, p.payment && p.payment.ticket].join(" ").toLowerCase().includes(q))).sort(order());
  }
  /* ts = when the person's latest form was submitted */
  function order() {
    const by = N.$("#regSort").value;
    return by === "name" ? (a, b) => a.name.localeCompare(b.name) : by === "old" ? (a, b) => a.ts.localeCompare(b.ts) : (a, b) => b.ts.localeCompare(a.ts);
  }
  function render() {
    if (!DATA) return;
    const all = DATA.people, paid = all.filter(p => st(p) === "Confirmed"), pend = all.filter(p => st(p) === "Pending").length;
    const kpi = (l, v, foot, hi) => `<div class="kpi${hi ? " kpi-hi" : ""}"><div class="lbl">${l}</div><b>${N.fmt(v)}</b><div class="kpi-foot">${foot}</div></div>`;
    N.$("#payBadge").textContent = pend || "";
    N.$("#regKpis").innerHTML = kpi("Registered", all.length, "People, all forms", true) + kpi("Paid", paid.length, "Payment confirmed") + kpi("Not confirmed", pend, "Waiting for a check") +
      kpi("Rejected", all.filter(p => st(p) === "Rejected").length, "Could not verify") + kpi("Collected (PKR)", paid.reduce((s, p) => s + p.payment.amount, 0), "Confirmed amounts") + kpi("Came", all.filter(p => p.payment && p.payment.checkedInAt).length, "On event day");
    const base = list(true);
    N.$("#regFilter").innerHTML = F.map(([k, l, f]) => `<button data-f="${k}" class="${k === filter ? "on" : ""}">${l} <span>${N.fmt(base.filter(f).length)}</span></button>`).join("");
    const rows = list(), shown = rows.slice(0, 300);
    N.$("#regCount").textContent = N.fmt(rows.length) + " people" + (rows.length > shown.length ? " · showing 300, search to find others" : "") + " · Gmail emails left today: " + DATA.quota;
    N.$("#regTable").innerHTML = `<thead><tr><th>Name</th><th>Registered</th><th>Phone</th><th>University</th><th>Registered for</th><th>Referral</th><th class="num">Due</th><th>Payment</th><th></th></tr></thead><tbody>` +
      (shown.map(p => `<tr><td>${N.esc(p.name || "(no name)")}<small>${N.esc(p.email)}</small></td><td style="white-space:nowrap">${when(p.ts)}</td><td>${p.phone ? `<a href="https://wa.me/${wa(p.phone)}" target="_blank" rel="noopener">${N.esc(p.phone)}</a>` : ""}</td>
      <td>${N.esc(p.university)}</td><td>${N.esc(p.types.join(", "))}<small>${N.esc(p.competitions.join(", "))}</small></td><td class="code">${N.esc(p.ref)}${p.ref && !p.refValid ? "<small>unknown code</small>" : ""}</td>
      <td class="num">${p.expected ? N.fmt(p.expected) : "—"}</td><td>${badge(p)}<small>${N.esc((p.payment && p.payment.ticket && st(p) === "Confirmed") ? p.payment.ticket : "")}${p.forms.some(f => f.files.length) ? " 📎 file" : ""}</small></td>
      <td><button class="btn btn-sm btn-ghost" data-open="${N.esc(p.id)}">Open</button></td></tr>`).join("") || '<tr><td colspan="9" class="empty">Nobody here.</td></tr>') + "</tbody>";
  }
  function detail() {
    const el = N.$("#regDetail"), p = DATA.people.find(x => x.id === open); el.hidden = !p; if (!p) return;
    const y = p.payment || {}, ok = st(p) === "Confirmed";
    el.innerHTML = `<div class="panel-head"><div><h3>${N.esc(p.name || p.email)} ${badge(p)}</h3><div class="sub">${N.esc([p.email, p.phone, p.university].filter(Boolean).join(" · "))}</div></div><button class="btn btn-ghost btn-sm" data-a="close">Close</button></div>
    <div class="rd-grid"><div>${p.forms.map(f => `<h3 style="margin-top:10px">${N.esc(f.form)} <small class="sub">${when(f.ts)}</small></h3>${f.answers.map(a => `<div class="rd-q"><span>${N.esc(a[0])}</span><div>${N.esc(a[1])}</div></div>`).join("")}
      ${f.files.map(x => `<div class="proof"><button class="btn btn-ghost btn-sm" data-proof="${N.esc(x.id)}">View file: ${N.esc(x.label)}</button> <a href="https://drive.google.com/open?id=${encodeURIComponent(x.id)}" target="_blank" rel="noopener">Open in Drive ↗</a><div></div></div>`).join("")}`).join("")}</div>
    <div><div class="field"><label>Amount received (PKR)</label><input class="input" id="rdAmt" type="number" min="0" value="${y.amount || p.expected || ""}"></div>
      <div class="field"><label>Paid by</label><select class="select" id="rdMethod">${["JazzCash", "Easypaisa", "Bank transfer", "Cash", "Complimentary", "Other"].map(m => `<option ${y.method === m ? "selected" : ""}>${m}</option>`).join("")}</select></div>
      <div class="field"><label>Transaction ID / note (the reason, if rejecting)</label><input class="input" id="rdNote" maxlength="300" value="${N.esc(y.note || "")}"></div>
      ${ok ? `<p class="sub">Ticket <b>${N.esc(y.ticket)}</b>${y.checkedInAt ? " · came " + when(y.checkedInAt) : ""}</p>` : ""}
      <div class="inline"><button class="btn btn-sm ${arm === "ok" ? "btn-gold" : "btn-primary"}" data-a="ok">${arm === "ok" ? "Click again: money checked" : ok ? "Save changes" : "Confirm payment"}</button>
      ${ok ? '<button class="btn btn-ghost btn-sm" data-a="mail">Resend email</button>' : ""}
      <button class="btn btn-sm ${arm === "no" ? "btn-gold" : "btn-ghost"}" data-a="no">${arm === "no" ? "Click again to reject" : "Reject"}</button>
      ${st(p) !== "Pending" ? `<button class="btn btn-sm ${arm === "undo" ? "btn-gold" : "btn-ghost"}" data-a="undo">${arm === "undo" ? "Click again to undo" : "Undo (not confirmed)"}</button>` : ""}</div></div></div>`;
  }
  N.$("#regDetail").addEventListener("click", async e => {
    const pr = e.target.closest("[data-proof]");
    if (pr) {
      const slot = pr.parentElement.querySelector("div"); slot.textContent = "Loading…";
      try { const r = await call({ action: "proof", fileId: pr.dataset.proof }), src = `data:${r.mime};base64,${r.data}`;
        slot.innerHTML = /^image\/(png|jpe?g|webp|gif)$/.test(r.mime) ? `<img src="${src}" alt="Uploaded file">` : "Not an image. Use Open in Drive."; }
      catch (err) { slot.textContent = err.message; }
      return;
    }
    const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "close") { open = ""; return detail(); }
    const amount = N.$("#rdAmt").value, method = N.$("#rdMethod").value, note = N.$("#rdNote").value.trim();
    if (a === "ok" && amount === "") return N.toast("Enter the amount received");
    if (a !== "mail" && arm !== a) { arm = a; const keep = [amount, method, note]; detail(); [N.$("#rdAmt").value, N.$("#rdMethod").value, N.$("#rdNote").value] = keep; return; }
    arm = ""; b.disabled = true; b.textContent = "Saving…"; const id = open;
    try {
      const r = await call(a === "ok" ? { action: "confirmPayment", id, amount, method, note } : a === "mail" ? { action: "resendTicket", id } : { action: "setPayment", id, status: a === "no" ? "Rejected" : "Pending", note });
      DATA.people.find(x => x.id === id).payment = r.payment;
      N.toast(a === "ok" ? "Payment confirmed" + (r.emailed ? " · email sent" : r.noEmail ? " · no email address" : " · no new email sent (use Resend email if needed)") : a === "mail" ? "Email sent" : "Saved");
    } catch (err) { N.toast(err.message); }
    render(); detail();
  });
  N.$("#regTable").addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (!b) return; open = b.dataset.open; arm = ""; detail(); N.$("#regDetail").scrollIntoView({ behavior: "smooth" }); });
  N.$("#regFilter").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; render(); } });
  N.$("#regSearch").addEventListener("input", render); N.$("#regType").addEventListener("change", render);
  N.$("#regSort").addEventListener("change", render);
  N.$("#regRefresh").addEventListener("click", () => load().then(() => N.toast("Updated")));
  N.$("#regCsv").addEventListener("click", () => {
    if (!DATA) return;
    const rows = [["Name", "Registered", "Phone", "Email", "University", "Registered for", "Referral", "Payment", "Amount", "Method", "Ticket", "Came at"],
      ...list().map(p => { const y = p.payment || {}; return [p.name, when(p.ts), p.phone, p.email, p.university, p.types.join(" + "), p.ref, st(p), y.amount || "", y.method || "", st(p) === "Confirmed" ? y.ticket : "", when(y.checkedInAt)]; })];
    const cell = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "nuqta-registrations.csv"; a.click();
  });
  return { load };
};
