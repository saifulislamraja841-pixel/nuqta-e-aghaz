/* Reads payment receipts (Easypaisa, JazzCash, bank apps) inside the browser with Tesseract.
   Nothing is sent to another service. A reading can be wrong and a screenshot can be fake:
   it only saves typing, it never confirms a payment by itself. */
window.NuqtaScan = (() => {
  const DIR = "assets/vendor/ocr/";

  /* ---- text of a receipt -> amount, transaction ID ---- */
  const MONEY = "(\\d{1,3}(?:[,.] ?\\d{3})+|\\d{2,7})(?:\\.\\d{1,2})?(?![\\d*])";
  const CUR = "(?:\\bR[s5]\\b\\.?|\\bPKR\\b\\.?|\\bRupees\\b)";
  const num = s => Number(s.replace(/[,. ](?=\d{3}(?!\d))/g, "").replace(/,/g, ""));
  const sane = n => n >= 100 && n <= 100000;
  function amountOf(text) {
    const lines = text.split("\n").map(l => l.trim()).filter(Boolean), found = [];
    const skip = /fee|charge|tax|balance|limit|cashback|discount|reward|\bFED\b/i, label = /amount|amt|\bsent\b|transferred|paid|\btotal\b/i;
    const money = (l, needCur) => {
      const re = new RegExp(needCur ? CUR + "\\s*[:\\-]?\\s*" + MONEY : "(?:^|[\\s:])" + CUR + "?\\s*" + MONEY + "\\s*(?:/-)?$", "i"), m = l.match(re);
      if (!m) return 0; const n = num(m[1]); return sane(n) ? n : 0;
    };
    lines.forEach((l, i) => {
      if (skip.test(l)) return;
      const labelled = label.test(l), rank = /total/i.test(l) ? 2 : 1;
      if (labelled) {
        let n = money(l, true) || money(l, false);
        if (!n && lines[i + 1] && !skip.test(lines[i + 1])) n = money(lines[i + 1], true) || (/^[\d,. ]+$/.test(lines[i + 1]) ? money(lines[i + 1], false) : 0);
        if (n) return found.push({ n, rank });
      }
      const c = money(l, true);
      if (c) found.push({ n: c, rank: 3 });
      else { const after = l.match(new RegExp(MONEY + "\\s*(?:PKR\\b|/-)", "i")); if (after && sane(num(after[1]))) found.push({ n: num(after[1]), rank: 3 }); }
    });
    found.sort((a, b) => a.rank - b.rank);
    return found.length ? found[0].n : 0;
  }
  function tidOf(text) {
    const m = text.match(/(?:trans(?:action)?\.?\s*(?:id|no\.?|number|#)|\bT[I1l]D\b|\bTr?x\.?\s*ID|\bID\s*#|ref(?:erence)?\.?\s*(?:id|no\.?|number|#)|\bSTAN\b)[^\dA-Z\n]{0,8}\n?\s*#?\s*([A-Z]{0,4}\d[\dA-Z]{5,24})/i);
    return m && /\d{6}/.test(m[1]) ? m[1].toUpperCase() : "";
  }
  const looksLikeReceipt = t => /transaction|successful|\bsent\b|transfer|payment|easypaisa|jazz ?cash|\bPKR\b|\bRs\b|amount|receipt|bank/i.test(t);
  const methodOf = t => /easy ?paisa/i.test(t) ? "Easypaisa" : /jazz ?cash/i.test(t) ? "JazzCash" : /bank|IBAN|raast/i.test(t) ? "Bank transfer" : "";
  const parse = text => ({ amount: amountOf(text), tid: tidOf(text), method: methodOf(text), receipt: looksLikeReceipt(text) });

  /* ---- image -> text ---- */
  let ready = null;
  function load() {
    return ready || (ready = (async () => {
      if (!window.Tesseract) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = DIR + "tesseract.min.js"; s.onload = ok; s.onerror = () => no(new Error("The reader could not load")); document.head.appendChild(s); });
      const base = new URL(DIR, location.href).href;
      return window.Tesseract.createWorker("eng", 1, { workerPath: base + "worker.min.js", corePath: base.replace(/\/$/, ""), langPath: base.replace(/\/$/, ""), workerBlobURL: false });
    })().catch(e => { ready = null; throw e; }));
  }
  /* black text on white, big enough to read: receipts come in dark mode and in tiny sizes too */
  async function prepare(url) {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(3, Math.max(1, 1100 / img.width), 3200 / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data; let sum = 0;
    for (let i = 0; i < p.length; i += 4) { p[i] = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]; sum += p[i]; }
    const dark = sum / (p.length / 4) < 115;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = dark ? 255 - p[i] : p[i];
    g.putImageData(d, 0, 0); return c;
  }
  async function read(url) { const w = await load(), r = await w.recognize(await prepare(url)); return parse(r.data.text); }
  return { parse, read, load };
})();
