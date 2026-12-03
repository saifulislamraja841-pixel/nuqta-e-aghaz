/* Dashboard → Registration status (ambassadors, competitions, Academic Excellence Award) */
window.NuqtaStatus = function (getKey) {
  const N = Nuqta; let DATA = null, list = "ambassador", filter = "all", busy = false; const saving = new Set();
  const LISTS = [["ambassador", "Ambassadors"], ["competitions", "Competitions"], ["talent", "Academic Excellence Award"]];
  const STATES = ["Registering", "Registered", "Cancelled"];
  const cls = { Registering: "gold", Registered: "ok", Cancelled: "no" };
  const label = () => LISTS.find(x => x[0] === list)[1];
  const wa = ph => { let d = String(ph).replace(/\D/g, "").replace(/^0092/, "92"); if (/^0/.test(d)) d = "92" + d.slice(1); else if (/^3\d{9}$/.test(d)) d = "92" + d; return d; };
  const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  async function call(payload) { const r = await N.post(Object.assign({ key: getKey() }, payload)); if (r.ok === false) throw new Error(r.message || "Failed"); return r; }
  async function load() {
    if (busy) return; busy = true;
    if (!DATA) N.$("#rsCount").textContent = "Loading…";
    try { DATA = await call({ action: "statusList" }); N.$("#rsUpdated").textContent = "Updated " + new Date(DATA.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); render(); }
    catch (e) { N.$("#rsCount").textContent = "Could not load: " + e.message + " (is the new Apps Script version deployed?)"; }
    finally { busy = false; }
  }
  /* the chosen list, after the competition and search boxes (not the status buttons) */
  function base() {
    const q = N.$("#rsSearch").value.toLowerCase().trim(), c = list === "competitions" ? N.$("#rsComp").value : "";
    return DATA.people.filter(p => p.list === list && (!c || p.competitions.includes(c)) && (!q || [p.name, p.phone, p.email, p.university].join(" ").toLowerCase().includes(q)));
  }
  const rows = () => base().filter(p => filter === "all" || p.status === filter).sort((a, b) => b.ts.localeCompare(a.ts));
  function control(p) {
    if (p.status === "Registered") return '<span class="rs-lock">🔒 Automatic (paid)</span>';
    return `<select class="select rs-set" data-id="${N.esc(p.id)}" aria-label="Status of ${N.esc(p.name)}" ${saving.has(p.id + "|" + p.list) ? "disabled" : ""}>
      <option value="Registering" ${p.status === "Registering" ? "selected" : ""}>Registering</option><option value="Cancelled" ${p.status === "Cancelled" ? "selected" : ""}>Cancelled</option></select>`;
  }
  function render() {
    if (!DATA) return;
    N.$("#rsLists").innerHTML = LISTS.map(([k, l]) => `<button data-l="${k}" class="${k === list ? "on" : ""}">${l} <span>${N.fmt(DATA.people.filter(p => p.list === k).length)}</span></button>`).join("");
    const comp = N.$("#rsComp"), chosen = comp.value;
    const comps = [...new Set(DATA.people.flatMap(p => p.competitions))].sort();
    comp.innerHTML = '<option value="">All competitions</option>' + comps.map(c => `<option ${c === chosen ? "selected" : ""}>${N.esc(c)}</option>`).join("");
    comp.hidden = list !== "competitions";
    const all = base(), n = s => all.filter(p => p.status === s).length;
    const kpi = (l, v, foot, hi) => `<div class="kpi${hi ? " kpi-hi" : ""}"><div class="lbl">${l}</div><b>${N.fmt(v)}</b><div class="kpi-foot">${foot}</div></div>`;
    N.$("#rsKpis").innerHTML = kpi("Total", all.length, "Applied", true) + kpi("Registering", n("Registering"), "Not paid yet") + kpi("Registered", n("Registered"), "Paid") + kpi("Cancelled", n("Cancelled"), "Marked by the team");
    N.$("#rsFilter").innerHTML = [["all", "All", all.length], ...STATES.map(s => [s, s, n(s)])].map(([k, l, c]) => `<button data-f="${k}" class="${k === filter ? "on" : ""}">${l} <span>${N.fmt(c)}</span></button>`).join("");
    const r = rows(), isComp = list === "competitions";
    N.$("#rsTitle").textContent = label();
    N.$("#rsCount").textContent = N.fmt(r.length) + (r.length === 1 ? " person" : " people");
    N.$("#rsTable").innerHTML = `<thead><tr><th>Name</th><th>Phone</th><th>University</th>${isComp ? "<th>Competitions</th>" : ""}<th>Applied</th><th>Status</th><th>Change</th></tr></thead><tbody>` +
      (r.map(p => `<tr><td>${N.esc(p.name || "(no name)")}<small>${N.esc(p.email)}</small></td><td>${p.phone ? `<a href="https://wa.me/${wa(p.phone)}" target="_blank" rel="noopener">${N.esc(p.phone)}</a>` : ""}</td>
        <td>${N.esc(p.university)}</td>${isComp ? `<td>${N.esc(p.competitions.join(", "))}</td>` : ""}<td class="when">${when(p.ts)}</td>
        <td><span class="badge ${cls[p.status]}">${p.status}</span></td><td>${control(p)}</td></tr>`).join("") || `<tr><td colspan="${isComp ? 7 : 6}" class="empty">Nobody here.</td></tr>`) + "</tbody>";
  }
  N.$("#rsTable").addEventListener("change", async e => {
    const s = e.target.closest(".rs-set"); if (!s) return;
    const p = DATA.people.find(x => x.id === s.dataset.id && x.list === list), status = s.value, key = p.id + "|" + p.list;
    saving.add(key); s.disabled = true;
    try { await call({ action: "setRegStatus", list: p.list, id: p.id, status }); saving.delete(key);
      DATA.people.find(x => x.id === p.id && x.list === p.list).status = status; N.toast((p.name || p.email) + ": " + status); render(); }
    catch (err) { saving.delete(key); N.toast(err.message); render(); load(); }
  });
  N.$("#rsLists").addEventListener("click", e => { const b = e.target.closest("[data-l]"); if (b) { list = b.dataset.l; filter = "all"; render(); } });
  N.$("#rsFilter").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; render(); } });
  N.$("#rsSearch").addEventListener("input", render); N.$("#rsComp").addEventListener("change", render);
  N.$("#rsRefresh").addEventListener("click", () => load().then(() => N.toast("Updated")));
  N.$("#rsCsv").addEventListener("click", () => {
    if (!DATA) return;
    const cell = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const out = [["Name", "Phone", "Email", "University", "Competitions", "Applied", "Status"], ...rows().map(p => [p.name, p.phone, p.email, p.university, p.competitions.join(", "), when(p.ts), p.status])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + out.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "nuqta-status-" + list + ".csv"; a.click();
  });
  setInterval(() => { if (DATA && !document.hidden && !saving.size && N.$("#v-status").classList.contains("active") && document.activeElement.className.indexOf("rs-set") < 0) load(); }, 60000);
  return { load };
};
