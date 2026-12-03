/* Dashboard → Calling team (super head): add callers, assign people, watch performance */
window.NuqtaCallHead = function (getKey) {
  const N = Nuqta, C = NuqtaCalls; let D = null, busy = false, day = "", fCaller = "", fList = "", fState = "", q = "", open = "", shownCode = null;
  const $ = s => N.$(s);
  async function call(p) { const r = await N.post(Object.assign({ key: getKey() }, p)); if (r.ok === false || r.error) throw new Error(r.message || r.error || "Failed"); return r; }
  async function load() {
    if (busy) return; busy = true;
    if (!D) $("#chMeta").textContent = "Loading…";
    try { D = await call({ action: "callHead" }); render(); } catch (e) { $("#chMeta").textContent = "Could not load: " + e.message; }
    busy = false;
  }
  const dayOf = a => new Date(a).toDateString();
  const nameOf = id => (D.team.find(c => c.id === id) || {}).name || "—";
  const ago = a => { if (!a) return "never"; const m = Math.round((Date.now() - new Date(a)) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : C.when(a); };
  function perf(c) {
    const log = D.log.filter(l => l.callerId === c.id), mine = D.tasks.filter(t => t.caller === c.id), now = Date.now(), today = log.filter(l => dayOf(l.at) === new Date().toDateString());
    return { c, hour: log.filter(l => now - new Date(l.at) < 36e5).length, today: today.length, total: log.length, answered: today.filter(l => l.result === "Answered").length,
      people: mine.length, fresh: mine.filter(t => t.status === "Follow up" && !t.calls).length, done: mine.filter(t => t.status === "Done").length, over: mine.filter(C.overdue).length, ok: mine.filter(t => t.status === "Confirmed").length, no: mine.filter(t => t.status === "Cancelled").length,
      last: log.length ? log[log.length - 1].at : "" };
  }
  const table = (head, rows, empty) => `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${head.length}" class="empty">${empty}</td></tr>`}</tbody>`;
  function render() {
    if (!D) return;
    $("#chMeta").textContent = "Updated " + new Date(D.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " · refreshes every minute";
    const P = D.team.map(perf).sort((a, b) => b.hour - a.hour || b.today - a.today), sum = k => P.reduce((s, p) => s + p[k], 0);
    $("#chKpis").innerHTML = [["Calls in last hour", sum("hour")], ["Calls today", sum("today")], ["Total calls", D.log.length], ["Confirmed", sum("ok")], ["Cancelled", sum("no")], ["Follow-ups overdue", sum("over")]]
      .map(([l, v], i) => `<div class="kpi${i ? "" : " kpi-hi"}"><div class="lbl">${l}</div><b>${N.fmt(v)}</b></div>`).join("");
    $("#chPerf").innerHTML = table(["Member", "Last hour", "Today", "Last call", "Answered today", "Total", "People", "Not called", "Overdue", "Confirmed", "Cancelled", "Done", ""],
      P.map(p => `<tr><td>${N.esc(p.c.name)}${p.c.active ? "" : " <small>switched off</small>"}</td><td>${p.hour ? `<span class="badge ok">${p.hour}</span>` : '<span class="badge no">0</span>'}</td><td><b>${p.today}</b></td><td style="white-space:nowrap">${ago(p.last)}</td><td>${p.answered}</td><td>${p.total}</td><td>${p.people}</td><td>${p.fresh}</td><td>${p.over}</td><td>${p.ok}</td><td>${p.no}</td><td>${p.done}</td>
        <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-code="${p.c.id}">Show code</button> <button class="btn btn-ghost btn-sm" data-off="${p.c.id}">${p.c.active ? "Switch off" : "Switch on"}</button></td></tr>`).join(""), "Add your first team member below.");
    $("#chCode").innerHTML = shownCode && D.team.find(c => c.id === shownCode) ? (() => { const c = D.team.find(x => x.id === shownCode), msg = `Assalam o Alaikum ${c.name}! Your Nuqta calling page: ${N.siteBase()}calls.html  Your code: ${c.code}  Please do not share it.`;
      return `<div class="cl-code"><b>${N.esc(c.name)}</b> · code <code>${N.esc(c.code)}</code> <button class="btn btn-gold btn-sm" data-copy="${N.esc(msg)}">Copy message</button> <button class="btn btn-ghost btn-sm" data-newcode="${c.id}">Make new code</button></div>`; })() : "";
    // calls per hour for one day
    const days = [...new Set([new Date().toDateString()].concat(D.log.map(l => dayOf(l.at))))].sort((a, b) => new Date(b) - new Date(a));
    if (!days.includes(day)) day = days[0];
    $("#chDay").innerHTML = days.map(d => `<option value="${d}" ${d === day ? "selected" : ""}>${d === new Date().toDateString() ? "Today" : new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</option>`).join("");
    const L = D.log.filter(l => dayOf(l.at) === day), hrs = L.map(l => new Date(l.at).getHours()), isToday = day === new Date().toDateString();
    const lo = Math.min(9, ...hrs), hi = Math.max(isToday ? new Date().getHours() : 18, ...hrs), H = [...Array(hi - lo + 1)].map((_, i) => lo + i), hl = h => (h % 12 || 12) + (h < 12 ? "a" : "p");
    $("#chHours").innerHTML = table(["Team member", ...H.map(hl), "Total"], D.team.map(c => { const mine = L.filter(l => l.callerId === c.id); return `<tr><td>${N.esc(c.name)}</td>${H.map(h => { const n = mine.filter(l => new Date(l.at).getHours() === h).length; return `<td class="${n ? "cl-n" : "cl-0"}">${n}</td>`; }).join("")}<td><b>${mine.length}</b></td></tr>`; }).join(""), "No team yet.");
    const recent = days.slice(0, 5);
    $("#chDays").innerHTML = table(["Team member", ...recent.map(d => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))], D.team.map(c => `<tr><td>${N.esc(c.name)}</td>${recent.map(d => `<td>${D.log.filter(l => l.callerId === c.id && dayOf(l.at) === d).length}</td>`).join("")}</tr>`).join(""), "No team yet.");
    const reasons = C.RESPONSES.map(r => [r, D.tasks.filter(t => t.response === r).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...reasons.map(x => x[1]));
    $("#chReasons").innerHTML = reasons.map(([r, n]) => `<div class="cl-bar"><span>${r}</span><i style="width:${n / max * 100}%"></i><b>${n}</b></div>`).join("") || '<div class="empty">No responses yet.</div>';
    // assign
    const keepList = $("#chList").value, ticked = N.$$("#chWho input:checked").map(x => x.value);
    $("#chList").innerHTML = Object.entries(D.lists).filter(([k]) => k in D.pool).map(([k, l]) => `<option value="${k}">${l} (${D.pool[k]} not assigned)</option>`).join(""); if (keepList) $("#chList").value = keepList;
    $("#chWho").innerHTML = D.team.filter(c => c.active).map(c => `<label class="cl-tick"><input type="checkbox" value="${c.id}" ${ticked.includes(c.id) ? "checked" : ""}> ${N.esc(c.name)}</label>`).join("") || '<span class="sub">Add a team member first.</span>';
    for (const id of ["#chFrom", "#chTo", "#chFCaller"]) { const s = $(id), v = s.value; s.innerHTML = `<option value="">${id === "#chFrom" ? "From…" : id === "#chTo" ? "To…" : "Everyone"}</option>` + D.team.filter(c => id !== "#chTo" || c.active).map(c => `<option value="${c.id}">${N.esc(c.name)}</option>`).join(""); s.value = v; }
    const fl = $("#chFList"); if (fl.options.length < 2) fl.innerHTML = '<option value="">All lists</option>' + Object.entries(D.lists).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
    people();
  }
  function filtered() {
    return D.tasks.filter(t => (!fCaller || t.caller === fCaller) && (!fList || t.list === fList) && (!fState || (fState === "over" ? C.overdue(t) : fState === "new" ? t.status === "Follow up" && !t.calls : t.status === fState)) && (!q || (t.name + " " + t.phone + " " + t.note).toLowerCase().includes(q)))
      .sort((a, b) => (b.last || "").localeCompare(a.last || ""));
  }
  function people() {
    const rows = filtered();
    $("#chCount").textContent = N.fmt(rows.length) + (rows.length === 1 ? " person" : " people") + (rows.length > 200 ? " · showing 200" : "") + " · tap a row for its full history";
    $("#chTasks").innerHTML = table(["Person", "List", "Caller", "Status", "Calls", "Last call", "Last response", "Next call"], rows.slice(0, 200).map(t => `<tr data-t="${N.esc(t.id)}"><td>${N.esc(t.name)}<small>${N.esc(t.phone)}</small></td><td>${N.esc(D.lists[t.list])}</td><td>${N.esc(nameOf(t.caller))}</td><td>${C.badge(t)}</td><td>${t.calls}</td><td style="white-space:nowrap">${C.when(t.last)}</td><td>${N.esc(t.response || t.result)}<small>${N.esc(t.note)}</small></td><td style="white-space:nowrap">${C.when(t.next)}</td></tr>` +
      (open === t.id ? `<tr><td colspan="8">${D.log.filter(l => l.task === t.id).reverse().map(C.entry).join("") || "No calls yet."}</td></tr>` : "")).join(""), "Nobody here.");
  }
  async function act(btn, payload, done) {
    btn.disabled = true;
    try { const r = await call(payload); done && done(r); while (busy) await new Promise(s => setTimeout(s, 300)); await load(); } catch (e) { N.toast(e.message); }
    btn.disabled = false;
  }
  $("#chAdd").addEventListener("submit", e => { e.preventDefault(); act(e.target.querySelector("button"), { action: "addCaller", name: $("#chName").value }, r => { shownCode = r.id; $("#chName").value = ""; N.toast("Added. Send them their code."); }); });
  $("#chAssign").addEventListener("submit", e => { e.preventDefault(); const callers = N.$$("#chWho input:checked").map(x => x.value); if (!callers.length) return N.toast("Tick at least one team member"); act(e.target.querySelector("button"), { action: "assignCalls", list: $("#chList").value, callers, count: $("#chNum").value }, r => N.toast(r.assigned + " people assigned")); });
  $("#chMove").addEventListener("submit", e => { e.preventDefault(); const from = $("#chFrom").value, to = $("#chTo").value; if (!from || !to) return N.toast("Choose both names"); act(e.target.querySelector("button"), { action: "moveCalls", from, to }, r => N.toast(r.moved + " people moved")); });
  $("#chPerf").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.code) { shownCode = shownCode === b.dataset.code ? null : b.dataset.code; return render(); } const c = D.team.find(x => x.id === b.dataset.off); act(b, { action: "setCaller", id: c.id, change: c.active ? "off" : "on" }); });
  $("#chCode").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.copy) return N.copy(b.dataset.copy); act(b, { action: "setCaller", id: b.dataset.newcode, change: "code" }, () => N.toast("New code made. The old one stopped working.")); });
  $("#chDay").addEventListener("change", e => { day = e.target.value; render(); });
  $("#chFCaller").addEventListener("change", e => { fCaller = e.target.value; people(); });
  $("#chFList").addEventListener("change", e => { fList = e.target.value; people(); });
  $("#chFState").addEventListener("change", e => { fState = e.target.value; people(); });
  $("#chQ").addEventListener("input", e => { q = e.target.value.toLowerCase().trim(); if (D) people(); });
  $("#chTasks").addEventListener("click", e => { const r = e.target.closest("[data-t]"); if (r) { open = open === r.dataset.t ? "" : r.dataset.t; people(); } });
  $("#chRefresh").addEventListener("click", () => load().then(() => N.toast("Updated")));
  $("#chCsv").addEventListener("click", () => {
    if (!D) return;
    const rows = [["Date and time", "Caller", "List", "Person", "Phone", "Result", "Response", "Note", "Status", "Next call"], ...D.log.map(l => [C.when(l.at), l.caller, D.lists[l.list], l.name, l.phone, l.result, l.response, l.note, l.status, C.when(l.next)])];
    const cell = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "nuqta-calls.csv"; a.click();
  });
  setInterval(() => { if (D && !document.hidden && N.$("#v-calls").classList.contains("active")) load(); }, 60000);
  return { load };
};
