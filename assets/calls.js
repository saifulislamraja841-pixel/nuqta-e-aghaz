/* Calling team: shared helpers, the caller's page (calls.html) and demo data */
window.NuqtaCalls = (() => {
  const N = Nuqta;
  const RESULTS = ["Answered", "No answer", "Busy", "Switched off", "Wrong number"];
  const RESPONSES = ["OK, will come", "I have registered", "I will register in 2 hours", "I will register tomorrow", "Call me later", "Not interested", "Out of city", "Budget issue", "Other"];
  const STATUS = ["Follow up", "Confirmed", "Cancelled"];
  const intl = ph => { let d = String(ph).replace(/\D/g, "").replace(/^0092/, "92"); if (/^0/.test(d)) d = "92" + d.slice(1); else if (/^3\d{9}$/.test(d)) d = "92" + d; return d; };
  const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const overdue = t => t.status === "Follow up" && !!t.next && new Date(t.next) <= new Date();
  const badge = t => t.status === "Done" ? `<span class="badge ok">✓ Done · ${N.esc(t.done || "")}</span>` : t.status === "Confirmed" ? '<span class="badge ok">✓ Confirmed</span>' : t.status === "Cancelled" ? '<span class="badge no">✕ Cancelled</span>' : !t.calls ? '<span class="badge">Not called yet</span>' : overdue(t) ? '<span class="badge no">⏰ Call now</span>' : '<span class="badge gold">Follow up</span>';
  const LEVELS = { pro: "Pro active", active: "Active", inactive: "Inactive" };
  const PAY = '<option value="">Paid and unpaid</option><option value="unpaid">Unpaid</option><option value="paid">Paid</option>';
  const LEVEL = '<option value="">All ambassador levels</option>' + Object.entries(LEVELS).map(([k, l]) => `<option value="${k}">${l} ambassadors</option>`).join("");
  const matches = (t, pay, level) => (!pay || (pay === "paid") === !!t.paid) && (!level || t.level === level);
  const tags = t => `<span class="badge ${t.paid ? "ok" : "no"}">${t.paid ? "Paid" : "Unpaid"}</span>` + (t.level ? ` <span class="badge gold">${LEVELS[t.level]} · ${t.refs} referral${t.refs === 1 ? "" : "s"}</span>` : "");
  const entry = l => `<div class="cl-h"><b>${when(l.at)}</b> ${N.esc(l.caller || "")} · ${N.esc(l.result)}${l.response ? " · " + N.esc(l.response) : ""}${l.note ? " · “" + N.esc(l.note) + "”" : ""} → ${N.esc(l.status)}${l.next ? " (call " + when(l.next) + ")" : ""}</div>`;
  /* value for <input type=datetime-local>, in this device's time */
  const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  function suggest(result, response) {
    const soon = new Date(Date.now() + 2 * 36e5), tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(11, 0, 0, 0);
    if (result === "Wrong number" || /Not interested|Out of city|Budget/.test(response)) return { status: "Cancelled" };
    if (/have registered|will come/.test(response)) return { status: "Confirmed" };
    return { status: "Follow up", next: /tomorrow/.test(response) || result === "Switched off" ? tomorrow : soon };
  }

  function page() {
    let code = N.store.get("nuqta_caller") || "", D = null, view = "due", open = "", q = "", pay = "", level = "";
    const el = N.$("#main"), login = N.$("#codeForm");
    const V = [["due", "Call now", t => overdue(t)], ["new", "Not called", t => t.status === "Follow up" && !t.calls], ["later", "Later", t => t.status === "Follow up" && t.calls && !overdue(t)], ["done", "Done", t => t.status !== "Follow up"], ["all", "All", () => true]];
    const signOut = () => { N.store.del("nuqta_caller"); code = ""; D = null; login.hidden = false; el.hidden = true; };
    async function load(first) {
      const r = await N.post({ action: "myCalls", code });
      if (!r.ok) { if (r.auth) signOut(); throw new Error(r.message || "Could not load"); }
      D = r; if (first) view = ["due", "new", "later"].find(k => D.tasks.some(V.find(v => v[0] === k)[2])) || "all";
      N.store.set("nuqta_caller", code); login.hidden = true; el.hidden = false; render();
    }
    function stats() {
      const now = Date.now(), day = new Date().toDateString(), hour = D.made.filter(a => now - new Date(a) < 36e5).length, today = D.made.filter(a => new Date(a).toDateString() === day).length;
      N.$("#hello").textContent = D.name;
      N.$("#mine").innerHTML = [["Last hour", hour], ["Today", today], ["To call", D.tasks.filter(t => t.status === "Follow up" && (!t.calls || overdue(t))).length], ["Confirmed", D.tasks.filter(t => t.status === "Confirmed").length]]
        .map(([l, v]) => `<div class="kpi"><div class="lbl">${l}</div><b>${v}</b></div>`).join("");
    }
    function form(t) {
      const opt = (list, first) => `<option value="">${first}</option>` + list.map(x => `<option>${x}</option>`).join("");
      return `<form class="cl-form" data-id="${N.esc(t.id)}">
        <div class="field"><label>What happened</label><select class="select" name="result" required>${opt(RESULTS, "Choose…")}</select></div>
        <div class="field"><label>Their response / reason</label><select class="select" name="response">${opt(RESPONSES, "Choose…")}</select></div>
        <div class="field"><label>Note (needed for “Other”)</label><input class="input" name="note" maxlength="300"></div>
        <div class="field"><label>Result of this person</label><select class="select" name="status">${STATUS.map(x => `<option>${x}</option>`).join("")}</select></div>
        <div class="field" data-next><label>Call again on</label><input class="input" type="datetime-local" name="next" value="${local(new Date(Date.now() + 2 * 36e5))}">
          <div class="inline"><button type="button" class="btn btn-ghost btn-sm" data-in="1">In 1 hour</button><button type="button" class="btn btn-ghost btn-sm" data-in="2">In 2 hours</button><button type="button" class="btn btn-ghost btn-sm" data-in="t">Tomorrow 11 AM</button></div></div>
        <button class="btn btn-primary btn-block">Save call</button></form>`;
    }
    const passer = t => `<div class="inline cl-pass" data-id="${N.esc(t.id)}"><select class="select" style="width:auto" aria-label="Transfer or release"><option value="">Can't call? Choose…</option>${(D.team || []).map(c => `<option value="${N.esc(c.id)}">Transfer to ${N.esc(c.name)}</option>`).join("")}<option value="release">Release back to head</option></select><button type="button" class="btn btn-ghost btn-sm" data-pass>Confirm</button></div>`;
    async function pass(b) {
      const box = b.closest(".cl-pass"), to = box.querySelector("select").value, task = box.dataset.id;
      if (!to) return N.toast("Choose a team member, or release");
      b.disabled = true;
      try {
        const r = await N.post({ action: "passCall", code, task, to });
        if (!r.ok) { if (r.auth) signOut(); throw new Error(r.message); }
        D.tasks = D.tasks.filter(t => t.id !== task); open = ""; render(); N.toast(to === "release" ? "Released" : "Transferred");
      } catch (err) { N.toast("Not done: " + err.message); b.disabled = false; }
    }
    function render() {
      stats();
      const mine = D.tasks.filter(t => matches(t, pay, level));
      N.$("#tabs").innerHTML = V.map(([k, l, f]) => `<button type="button" data-v="${k}" class="${k === view ? "on" : ""}">${l} <span>${mine.filter(f).length}</span></button>`).join("");
      const f = V.find(v => v[0] === view)[2], rows = mine.filter(t => (q ? (t.name + " " + t.phone).toLowerCase().includes(q) : f(t)))
        .sort((a, b) => (a.next || "9").localeCompare(b.next || "9") || a.name.localeCompare(b.name));
      N.$("#list").innerHTML = rows.slice(0, 100).map(t => {
        const h = D.history.filter(l => l.task === t.id).reverse();
        return `<div class="panel cl-card"><div><b>${N.esc(t.name || "(no name)")}</b> ${badge(t)} ${tags(t)}</div>
          <div class="sub">${N.esc([D.lists[t.list], t.phone, t.info].filter(Boolean).join(" · "))}</div>
          ${t.next ? `<div class="cl-h">Next call: <b>${when(t.next)}</b></div>` : ""}${h.slice(0, open === t.id ? 20 : 1).map(entry).join("")}
          <div class="inline"><a class="btn btn-gold btn-sm" href="tel:+${intl(t.phone)}">Call</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/${intl(t.phone)}">WhatsApp</a>
          <button type="button" class="btn btn-primary btn-sm" data-log="${N.esc(t.id)}">${open === t.id ? "Close" : "Log call"}</button></div>${open === t.id ? form(t) + (t.status === "Follow up" ? passer(t) : "") : ""}</div>`;
      }).join("") || `<div class="panel empty">${D.tasks.length ? "Nothing in this list." : "No one is assigned to you yet. Ask your head."}</div>`;
    }
    login.addEventListener("submit", async e => {
      e.preventDefault(); code = N.$("#code").value.trim().toUpperCase(); const b = login.querySelector("button"); b.disabled = true; b.textContent = "Checking…";
      try { await load(true); N.$("#code").value = ""; } catch (err) { N.toast(err.message); }
      b.disabled = false; b.textContent = "Open my calls";
    });
    N.$("#tabs").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b) { view = b.dataset.v; open = ""; q = N.$("#q").value = ""; render(); } });
    N.$("#q").addEventListener("input", e => { q = e.target.value.toLowerCase().trim(); open = ""; render(); });
    N.$("#fPay").innerHTML = PAY; N.$("#fLevel").innerHTML = LEVEL;
    N.$("#fPay").addEventListener("change", e => { pay = e.target.value; open = ""; render(); });
    N.$("#fLevel").addEventListener("change", e => { level = e.target.value; open = ""; render(); });
    N.$("#reload").addEventListener("click", () => load().then(() => N.toast("Updated")).catch(err => N.toast(err.message)));
    N.$("#bye").addEventListener("click", signOut);
    N.$("#list").addEventListener("click", e => {
      const l = e.target.closest("[data-log]"); if (l) { open = open === l.dataset.log ? "" : l.dataset.log; return render(); }
      const p = e.target.closest("[data-pass]"); if (p) return pass(p);
      const i = e.target.closest("[data-in]"); if (!i) return;
      const d = new Date(); if (i.dataset.in === "t") { d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0); } else d.setTime(d.getTime() + i.dataset.in * 36e5);
      i.closest("form").elements.next.value = local(d);
    });
    N.$("#list").addEventListener("change", e => {
      const f = e.target.closest("form"); if (!f) return; const x = f.elements;
      if (e.target === x.result || e.target === x.response) { const s = suggest(x.result.value, x.response.value); x.status.value = s.status; if (s.next) x.next.value = local(s.next); }
      f.querySelector("[data-next]").hidden = x.status.value !== "Follow up";
    });
    N.$("#list").addEventListener("submit", async e => {
      e.preventDefault(); const f = e.target, x = f.elements, b = f.querySelector(".btn-block");
      if (x.result.value === "Answered" && !x.response.value) return N.toast("Choose their response");
      if (x.response.value === "Other" && !x.note.value.trim()) return N.toast("Write the reason in the note");
      if (x.status.value === "Follow up" && !x.next.value) return N.toast("Choose when to call again");
      b.disabled = true; b.textContent = "Saving…";
      try {
        const r = await N.post({ action: "logCall", code, task: f.dataset.id, result: x.result.value, response: x.response.value, note: x.note.value.trim(), status: x.status.value, next: x.status.value === "Follow up" ? new Date(x.next.value).toISOString() : "" });
        if (!r.ok) { if (r.auth) signOut(); throw new Error(r.message); }
        D.tasks[D.tasks.findIndex(t => t.id === r.task.id)] = r.task; D.history.push(r.entry); D.made.push(r.entry.at); open = ""; render(); N.toast("Call saved");
      } catch (err) { N.toast("Not saved: " + err.message); b.disabled = false; b.textContent = "Save call"; }
    });
    if (code) load(true).catch(err => N.toast(err.message));
    setInterval(() => { if (D && !open && !document.hidden) render(); }, 60000);
  }
  return { RESULTS, RESPONSES, STATUS, PAY, LEVEL, matches, tags, when, overdue, badge, entry, page };
})();
