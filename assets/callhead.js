/* Dashboard → Calling team (super head): add callers, assign people, watch performance */
window.NuqtaCallHead = function (getKey) {
  const N = Nuqta, C = NuqtaCalls; let D = null, busy = null, again = false, day = "", fCaller = "", fList = "", fState = "", q = "", open = "", fPay = "", fLevel = "", shownCode = null;
  const picked = new Set();
  const $ = s => N.$(s);
  async function call(p) { const r = await N.post(Object.assign({ key: getKey() }, p)); if (r.ok === false || r.error) throw new Error(r.message || r.error || "Failed"); return r; }
  /* One request at a time. If something changes while it runs, its answer is out of date, so ask again. */
  function load() {
    if (busy) { again = true; return busy; }
    $("#chMeta").textContent = D ? "Updating…" : "Loading… this can take up to a minute";
    return (busy = (async () => {
      try {
        let r;
        do { again = false; r = await call({ action: "callHead" }); } while (again);
        D = r; render();
      } catch (e) { $("#chMeta").textContent = "Could not load: " + e.message + " · press Refresh"; }
      busy = null;
    })());
  }
  const dayOf = a => new Date(a).toDateString();
  const nameOf = id => !id ? "Released" : (D.team.find(c => c.id === id) || {}).name || "—";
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
    // who has which calls
    const comps = D.competitions || [], has = (t, c) => t.list === "competitions" && String(t.info).split(" · ")[0].split(", ").includes(c);
    const cols = [["Ambassadors", t => t.list === "ambassador"], ["Talent Award", t => t.list === "talent"], ...comps.map(c => [c, t => has(t, c)]), ["Other", t => t.list !== "talent" && t.list !== "ambassador" && !comps.some(c => has(t, c))], ["Total", () => true]]
      .filter(([l, f]) => l !== "Other" || D.tasks.some(f));
    const cellOf = list => cols.map(([, f]) => { const a = list.filter(f); return a.length ? `<td class="cl-n">${a.filter(t => t.status === "Follow up").length} / ${a.length}</td>` : '<td class="cl-0">0</td>'; }).join("");
    const freed = D.tasks.filter(t => !t.caller);
    $("#chAreas").innerHTML = table(["Member", ...cols.map(c => N.esc(c[0]))], D.team.map(c => `<tr><td>${N.esc(c.name)}</td>${cellOf(D.tasks.filter(t => t.caller === c.id))}</tr>`).join("") + (freed.length ? `<tr><td>Released (nobody)</td>${cellOf(freed)}</tr>` : ""), "No team yet.");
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
    $("#chList").innerHTML = Object.entries(D.lists).filter(([k]) => k in D.pool).map(([k, l]) => `<option value="${k}">${l}</option>`).join(""); if (keepList) $("#chList").value = keepList;
    available();
    $("#chWho").innerHTML = D.team.filter(c => c.active).map(c => `<label class="cl-tick"><input type="checkbox" value="${c.id}" ${ticked.includes(c.id) ? "checked" : ""}> ${N.esc(c.name)}</label>`).join("") || '<span class="sub">Add a team member first.</span>';
    const members = list => list.map(c => `<option value="${c.id}">${N.esc(c.name)}</option>`).join("");
    const s = $("#chFCaller"), v = s.value;
    s.innerHTML = '<option value="">Everyone</option>' + D.team.map(c => `<option value="${c.id}">${N.esc(c.name)}</option>`).join("") + '<option value="none">Released (nobody)</option>'; s.value = v;
    const to = N.$$("#chToWho input:checked").map(x => x.value);
    $("#chToWho").innerHTML = D.team.filter(c => c.active).map(c => `<label class="cl-tick"><input type="checkbox" value="${c.id}" ${to.includes(c.id) ? "checked" : ""}> ${N.esc(c.name)}</label>`).join("");
    const fl = $("#chFList"); if (fl.options.length < 2) fl.innerHTML = '<option value="">All lists</option>' + Object.entries(D.lists).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
    people();
  }
  /* how many people are still free for the chosen list and filters */
  function available() {
    if (!D) return;
    const k = $("#chList").value, pay = $("#chPay").value, amb = k === "ambassador"; $("#chLevel").hidden = !amb;
    const count = Object.entries((D.avail || {})[k] || {}).reduce((s, [g, n]) => { const [p, l] = g.split("|"); return (pay === "all" || p === pay) && (!amb || !$("#chLevel").value || l === $("#chLevel").value) ? s + n : s; }, 0);
    $("#chAvail").textContent = N.fmt(count) + " not assigned with this filter";
  }
  function filtered() {
    return D.tasks.filter(t => (!fCaller || t.caller === (fCaller === "none" ? "" : fCaller)) && (!fList || t.list === fList) && C.matches(t, fPay, fLevel) && (!fState || (fState === "over" ? C.overdue(t) : fState === "new" ? t.status === "Follow up" && !t.calls : t.status === fState)) && (!q || (t.name + " " + t.phone + " " + t.note).toLowerCase().includes(q)))
      .sort((a, b) => (b.last || "").localeCompare(a.last || ""));
  }
  function people() {
    const rows = filtered(), live = new Set(rows.filter(t => t.status === "Follow up").map(t => t.id));
    for (const id of picked) if (!live.has(id)) picked.delete(id);              // never move someone the filters have hidden
    $("#chCount").textContent = N.fmt(rows.length) + (rows.length === 1 ? " person" : " people") + (rows.length > 200 ? " · showing 200" : "") + " · tap a row for history";
    $("#chTasks").innerHTML = table(['<input type="checkbox" id="chAll" aria-label="Tick all shown">', "Person", "List", "Payment", "Caller", "Status", "Calls", "Last call", "Last response", "Next call"], rows.slice(0, 200).map(t => `<tr data-t="${N.esc(t.id)}"><td>${t.status === "Follow up" ? `<input type="checkbox" data-pick="${N.esc(t.id)}" ${picked.has(t.id) ? "checked" : ""} aria-label="Tick">` : ""}</td><td>${N.esc(t.name)}<small>${N.esc(t.phone)}</small></td><td>${N.esc(D.lists[t.list])}</td><td>${C.tags(t)}</td><td>${N.esc(nameOf(t.caller))}</td><td>${C.badge(t)}</td><td>${t.calls}</td><td style="white-space:nowrap">${C.when(t.last)}</td><td>${N.esc(t.response || t.result)}<small>${N.esc(t.note)}</small></td><td style="white-space:nowrap">${C.when(t.next)}</td></tr>` +
      (open === t.id ? `<tr><td colspan="10">${t.status === "Follow up" ? mover(t) : ""}${D.log.filter(l => l.task === t.id).reverse().map(C.entry).join("") || "No calls yet."}</td></tr>` : "")).join(""), "Nobody here.");
    bulkLabel();
  }
  /* the people the bulk buttons will act on: the ticked ones, else every unfinished one matching the filters */
  function chosen() {
    if (!D) return [];
    const all = filtered().filter(t => t.status === "Follow up"), list = picked.size ? all.filter(t => picked.has(t.id)) : all.slice().sort((a, b) => a.calls - b.calls);
    const n = Math.floor(Number($("#chBNum").value));
    return (n > 0 ? list.slice(0, n) : list).map(t => t.id);
  }
  function bulkLabel() { const n = chosen().length; $("#chBMove").textContent = `Transfer ${n}`; $("#chBFree").textContent = `Release ${n}`; }
  let armed = "";
  function bulk(btn, to) {
    const ids = chosen(); if (!ids.length) return N.toast("No unfinished calls match");
    if (!to.length) return N.toast("Tick at least one team member");
    const sign = to.join() + "|" + ids.join();
    if (armed !== sign) { armed = sign; btn.textContent = `Tap again: ${to[0] === "release" ? "release" : "transfer"} ${ids.length}`; return; }   // two taps, so nothing big moves by accident
    armed = "";
    act(btn, { action: "transferCalls", ids, to }, r => { picked.clear(); $("#chBNum").value = ""; N.toast(r.moved + (to[0] === "release" ? " released" : " transferred")); bulkLabel(); });
  }
  const mover = t => `<div class="inline cl-move" data-id="${N.esc(t.id)}"><select class="select" style="width:auto" aria-label="Transfer to"><option value="">Transfer to…</option>${D.team.filter(c => c.active && c.id !== t.caller).map(c => `<option value="${c.id}">${N.esc(c.name)}</option>`).join("")}</select><button type="button" class="btn btn-primary btn-sm" data-move>Transfer</button>${t.caller ? '<button type="button" class="btn btn-ghost btn-sm" data-release>Release</button>' : ""}</div>`;
  async function act(btn, payload, done) {
    btn.disabled = true;
    try { const r = await call(payload); if (busy) again = true; done && done(r); load(); } catch (e) { N.toast(e.message); }
    btn.disabled = false;                       // the lists refresh in the background
  }
  /* A saved member is shown at once, without waiting for the full refresh */
  function added(r, name) {
    shownCode = r.id; $("#chName").value = ""; N.toast("Added. Send them their code.");
    if (D && !D.team.some(c => c.id === r.id)) { D.team.push({ id: r.id, name, code: r.code, active: true }); render(); }
  }
  $("#chAdd").addEventListener("submit", e => { e.preventDefault(); const name = $("#chName").value.trim(); act(e.target.querySelector("button"), { action: "addCaller", name }, r => added(r, name)); });
  $("#chAssign").addEventListener("submit", e => { e.preventDefault(); const callers = N.$$("#chWho input:checked").map(x => x.value); if (!callers.length) return N.toast("Tick at least one team member"); act(e.target.querySelector("button"), { action: "assignCalls", list: $("#chList").value, callers, count: $("#chNum").value, pay: $("#chPay").value, level: $("#chList").value === "ambassador" ? $("#chLevel").value : "" }, r => N.toast(r.assigned + " people assigned")); });
  $("#chBulk").addEventListener("submit", e => { e.preventDefault(); bulk($("#chBMove"), N.$$("#chToWho input:checked").map(x => x.value)); });
  $("#chBFree").addEventListener("click", () => bulk($("#chBFree"), ["release"]));
  $("#chBNum").addEventListener("input", bulkLabel);
  $("#chFPay").innerHTML = C.PAY; $("#chFLevel").innerHTML = C.LEVEL; $("#chLevel").innerHTML = C.LEVEL;
  $("#chFPay").addEventListener("change", e => { fPay = e.target.value; people(); });
  $("#chFLevel").addEventListener("change", e => { fLevel = e.target.value; people(); });
  for (const id of ["#chList", "#chPay", "#chLevel"]) $(id).addEventListener("change", available);
  $("#chPerf").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.code) { shownCode = shownCode === b.dataset.code ? null : b.dataset.code; return render(); } const c = D.team.find(x => x.id === b.dataset.off); act(b, { action: "setCaller", id: c.id, change: c.active ? "off" : "on" }); });
  $("#chCode").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.copy) return N.copy(b.dataset.copy); act(b, { action: "setCaller", id: b.dataset.newcode, change: "code" }, () => N.toast("New code made. The old one stopped working.")); });
  $("#chDay").addEventListener("change", e => { day = e.target.value; render(); });
  $("#chFCaller").addEventListener("change", e => { fCaller = e.target.value; people(); });
  $("#chFList").addEventListener("change", e => { fList = e.target.value; people(); });
  $("#chFState").addEventListener("change", e => { fState = e.target.value; people(); });
  $("#chQ").addEventListener("input", e => { q = e.target.value.toLowerCase().trim(); if (D) people(); });
  $("#chTasks").addEventListener("click", e => {
    const box = e.target.closest(".cl-move");
    if (box) {
      const b = e.target.closest("button"); if (!b) return;
      const to = b.hasAttribute("data-release") ? "release" : box.querySelector("select").value; if (!to) return N.toast("Choose a team member");
      return act(b, { action: "transferCalls", ids: [box.dataset.id], to }, () => N.toast(to === "release" ? "Released" : "Transferred"));
    }
    if (e.target.id === "chAll") { filtered().slice(0, 200).forEach(t => t.status === "Follow up" && picked[e.target.checked ? "add" : "delete"](t.id)); return people(); }
    if (e.target.dataset.pick) { picked[e.target.checked ? "add" : "delete"](e.target.dataset.pick); return bulkLabel(); }
    const r = e.target.closest("[data-t]"); if (r) { open = open === r.dataset.t ? "" : r.dataset.t; people(); }
  });
  $("#chRefresh").addEventListener("click", () => load());
  $("#chCsv").addEventListener("click", () => {
    if (!D) return;
    const rows = [["Date and time", "Caller", "List", "Person", "Phone", "Result", "Response", "Note", "Status", "Next call"], ...D.log.map(l => [C.when(l.at), l.caller, D.lists[l.list], l.name, l.phone, l.result, l.response, l.note, l.status, C.when(l.next)])];
    const cell = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "nuqta-calls.csv"; a.click();
  });
  setInterval(() => { if (D && !document.hidden && N.$("#v-calls").classList.contains("active")) load(); }, 60000);
  return { load };
};
