/* Ambassador portal: the students who registered with your code, and who still needs a follow-up */
window.NuqtaStudents = function () {
  const N = Nuqta, el = N.$("#students"); let list = null, filter = "all", q = "", who = "";
  const F = [["all", "All"], ["Confirmed", "Confirmed"], ["Pending", "Pending"], ["Rejected", "Rejected"]];
  const badge = s => s.status === "Confirmed" ? '<span class="badge ok">✓ Confirmed</span>' : s.status === "Rejected" ? '<span class="badge no">✕ Rejected</span>' : '<span class="badge gold">Pending</span>';
  const intl = ph => { let d = String(ph).replace(/\D/g, "").replace(/^0092/, "92"); if (/^0/.test(d)) d = "92" + d.slice(1); else if (/^3\d{9}$/.test(d)) d = "92" + d; return d; };
  function message(s) {
    const hi = "Assalam o Alaikum " + (s.name || "") + "! This is " + (who || "your campus ambassador") + " from Nuqta-e-Aghaz. ";
    if (s.status === "Confirmed") return hi + "Your payment is confirmed. See you on " + N.C.event.dateLabel + " at " + N.C.event.venue + "!";
    if (s.status === "Rejected") return hi + "Your payment could not be verified" + (s.reason ? " (" + s.reason + ")" : "") + ". Please send a clear screenshot of the receipt through your portal: " + N.siteBase() + "portal.html";
    return hi + "Your payment is not confirmed yet. If you have paid, please share your receipt through your portal: " + N.siteBase() + "portal.html";
  }
  function rows() {
    const shown = list.filter(s => (filter === "all" || s.status === filter) && (!q || (s.name + " " + s.phone + " " + s.university).toLowerCase().includes(q)));
    N.$("#stList").innerHTML = shown.map(s => `<div class="st-row"><div class="st-who"><b>${N.esc(s.name || "(no name)")}</b> ${badge(s)}
      <span>${N.esc([s.phone, s.university, s.forms.join(", ")].filter(Boolean).join(" · "))}</span>${s.reason ? `<span class="st-why">Reason: ${N.esc(s.reason)}</span>` : ""}</div>
      ${s.phone ? `<div class="inline"><a class="btn btn-sm ${s.status === "Confirmed" ? "btn-ghost" : "btn-gold"}" target="_blank" rel="noopener" href="https://wa.me/${intl(s.phone)}?text=${encodeURIComponent(message(s))}">WhatsApp</a><a class="btn btn-sm btn-ghost" href="tel:+${intl(s.phone)}">Call</a></div>` : ""}</div>`).join("")
      || `<div class="empty">${list.length ? "Nobody here." : "Nobody has registered with your code yet. Share your link."}</div>`;
    N.$("#stFilter").innerHTML = F.map(([k, l]) => `<button type="button" data-f="${k}" class="${k === filter ? "on" : ""}">${l} <span>${list.filter(s => k === "all" || s.status === k).length}</span></button>`).join("");
  }
  el.addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; rows(); } });
  el.addEventListener("input", e => { if (e.target.id === "stSearch") { q = e.target.value.toLowerCase().trim(); rows(); } });
  return function show(ambassador, name) {
    el.hidden = !ambassador || ambassador.students === undefined; if (el.hidden) return;
    list = ambassador.students; who = name;
    if (!list) { el.innerHTML = '<h3>My students</h3><p class="sub">To protect your students\' phone numbers, this list needs your ambassador password. Sign out, then sign in with your reference number and password (or use "Forgot password").</p>'; return; }
    el.innerHTML = `<h3>My students</h3><div class="sub">Registered with your code. Follow up with those who are pending or rejected. Their numbers are private: please do not share them.</div>
      <div class="seg act-seg" id="stFilter"></div><input class="input" id="stSearch" placeholder="Search name or phone" value="${N.esc(q)}" aria-label="Search students"><div id="stList"></div>`;
    rows();
  };
};
