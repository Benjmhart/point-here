// point-here: boxes, numbers and arrows that show a person where to look or click on a web page.
// pointHere([{sel|text|el, label}], {say}) draws them; pointHere([]) clears. pointHere.busy("reason") / pointHere.idle()
// tell the person an agent is using the tab (see the end of the file). Self-contained, no dependencies, CSP-safe
// (only element.style and SVG built with the DOM: no inline <style>, no eval). The overlay takes no clicks, but for
// the small × on each label and on the banner, which takes that one away when it is in the way.
window.pointHere = (targets, opts = {}) => {
  const ID = "__point_here__", Z = "2147483647";
  const old = window.__pointHere;
  if (old) old.stop();
  if (!targets || !targets.length) return "cleared";
  // bright ones for dark pages, deep ones for light pages
  const LOUD = ["#ff00ff", "#ffff00", "#00ffff", "#39ff14", "#ff8c00", "#e00000", "#0050ff", "#8000ff"];

  // --- finding the targets: selector, visible text, or an element; same-origin iframes searched too ---
  const docs = (d, off = { x: 0, y: 0 }, out = []) => {
    out.push({ d, off });
    for (const f of d.querySelectorAll("iframe, frame")) {
      try {
        const r = f.getBoundingClientRect();
        if (f.contentDocument) docs(f.contentDocument, { x: off.x + r.left + f.clientLeft, y: off.y + r.top + f.clientTop }, out);
      } catch (e) { /* cross-origin: not reachable */ }
    }
    return out;
  };
  // where a frame's page sits in the tab, measured afresh each time: the outer page scrolls
  const offOf = (el) => {
    let x = 0, y = 0;
    for (let w = el.ownerDocument.defaultView; w.frameElement; w = w.parent) {
      const f = w.frameElement, r = f.getBoundingClientRect(); x += r.left + f.clientLeft; y += r.top + f.clientTop;
    }
    return { x, y };
  };
  // seen: has a size, not hidden by CSS (its own or an ancestor's visibility or display), not parked off the page's
  // top or left edge, nor off its right one past where sideways scrolling reaches (all of a page whose overflow-x is
  // hidden), where no scrolling reaches it (an off-canvas menu)
  const visible = (el) => {
    const r = el.getBoundingClientRect(), w = el.ownerDocument.defaultView, de = el.ownerDocument.documentElement;
    if (!(r.width > 0 && r.height > 0) || r.right + w.scrollX <= 0 || r.bottom + w.scrollY <= 0) return false;
    const stuck = [de, el.ownerDocument.body].some((e) => e && /hidden|clip/.test(w.getComputedStyle(e).overflowX));
    if (r.left + w.scrollX >= (stuck ? w.scrollX + de.clientWidth : de.scrollWidth)) return false;
    return !el.checkVisibility || el.checkVisibility({ visibilityProperty: true });
  };
  const CLICKABLE = "a, button, label, input, select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [onclick]";
  const byText = (d, text) => {
    const want = text.trim().toLowerCase().replace(/\s+/g, " ");
    const w = d.createTreeWalker(d.body || d.documentElement, NodeFilter.SHOW_TEXT);
    let best = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue.toLowerCase().replace(/\s+/g, " ");
      if (!t.includes(want) || !n.parentElement || !visible(n.parentElement)) continue;
      const el = n.parentElement.closest(CLICKABLE) || n.parentElement;
      if (t.trim() === want) return el;   // an exact match wins over a longer text that contains it
      best = best || el;
    }
    // input values and placeholders, aria-labels: text a person sees that is no text node
    for (const el of d.querySelectorAll("input, textarea, [aria-label], [placeholder], [title]")) {
      const t = [el.value, el.placeholder, el.getAttribute("aria-label"), el.title].join(" ").toLowerCase();
      if (t.includes(want) && visible(el)) return best || el;
    }
    return best;
  };
  const find = (t) => {
    if (t.el) return { el: t.el };
    for (const { d } of docs(document)) {
      let el = null;
      try { el = t.sel ? [...d.querySelectorAll(t.sel)].find(visible) || d.querySelector(t.sel) : t.text ? byText(d, t.text) : null; } catch (e) { /* bad selector */ }
      if (el) return { el };
    }
    return null;
  };

  // --- colour: the loud colour that contrasts most with what is behind the target ---
  // a computed colour can also be oklch(), lab() or color(): a canvas pixel turns any of them into rgb
  let cx;
  const rgb = (s) => {
    if (/^rgb/.test(s)) return s.match(/[\d.]+/g).map(Number);
    cx = cx || document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = s; cx.fillRect(0, 0, 1, 1);
    const p = [...cx.getImageData(0, 0, 1, 1).data];
    return [...p.slice(0, 3), p[3] / 255];
  };
  const lum = ([r, g, b]) => { const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const behind = (el) => {
    const out = [];
    for (let e = el.parentElement || el; e && e.nodeType === 1; e = e.parentElement || (e.ownerDocument.defaultView.frameElement || null)) {
      const cs = e.ownerDocument.defaultView.getComputedStyle(e), c = rgb(cs.backgroundColor);
      if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) out.push(c.slice(0, 3));
      if (out.length) break;   // the box is drawn just outside the target: on its nearest painted background
    }
    if (!out.length) out.push([255, 255, 255]);   // nothing painted: the browser's white
    return out;
  };
  const pick = (bgs) => LOUD.map((c) => ({ c, s: Math.min(...bgs.map((b) => ratio(hex(c), b))) })).sort((a, b) => b.s - a.s)[0];
  const ink = (c) => (ratio(hex(c), [0, 0, 0]) >= ratio(hex(c), [255, 255, 255]) ? "#000000" : "#ffffff");

  // --- drawing: one fixed layer over the page, an SVG for the arrows, a box and a label per target ---
  // every element starts from `all: initial`, its styles !important: the page's own CSS (svg { margin-top: -44px } on example.com) can't move it
  const NS = "http://www.w3.org/2000/svg";
  const make = (tag, style, ns) => {
    const e = ns ? document.createElementNS(NS, tag) : document.createElement(tag);
    // !important inline: beats even the page's own !important rules; clicks pass through unless a style says otherwise
    for (const [k, v] of Object.entries({ all: "initial", display: "block", boxSizing: "border-box", pointerEvents: "none", ...style }))
      e.style.setProperty(k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()), v, "important");
    return e;
  };
  const root = make("div", { position: "fixed", inset: "0", pointerEvents: "none", zIndex: Z, overflow: "visible" });
  root.id = ID;
  const svg = make("svg", { position: "absolute", inset: "0", width: "100%", height: "100%", overflow: "visible" }, true);
  root.append(svg);
  // a round × that takes a click for itself alone: the page's own handlers (a dialog's click-outside) never see it
  const closer = (size, onclick) => {
    const x = make("button", { position: "absolute", pointerEvents: "auto", font: `bold ${size - 6}px/1 system-ui, sans-serif`,
      width: size + "px", height: size + "px", borderRadius: size / 2 + "px", border: "2px solid #fff", background: "#000",
      color: "#fff", cursor: "pointer", textAlign: "center", padding: "0", boxShadow: "0 0 0 1px #000" });
    x.textContent = "\u00d7"; x.title = "Hide this (Esc hides all)"; x.setAttribute("aria-label", "Hide this mark");
    for (const ev of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"])
      x.addEventListener(ev, (e) => { e.stopPropagation(); e.preventDefault(); if (ev === "click") onclick(); }, true);
    return x;
  };
  const found = [], report = [];
  targets.forEach((t, i) => {
    const f = find(t), n = targets.length > 1 ? `${i + 1}  ` : "";
    if (!f) { report.push(`${i + 1}: not found (${t.sel || t.text})`); return; }
    const p = pick(behind(f.el)), c = p.c;
    const box = make("div", { position: "absolute", border: `5px solid ${c}`, borderRadius: "6px",
      boxShadow: "0 0 0 2px #000, inset 0 0 0 2px #fff" });
    box.dataset.pointHere = "box";
    const lab = make("div", { position: "absolute", background: c, color: ink(c), font: "bold 18px/1.2 system-ui, sans-serif",
      padding: "8px 12px", borderRadius: "8px", border: "2px solid #000", boxShadow: "0 0 0 2px #fff, 0 4px 14px rgba(0,0,0,.5)",
      whiteSpace: "nowrap", maxWidth: "60vw", overflow: "hidden", textOverflow: "ellipsis" });
    lab.textContent = n + (t.label || "look here");
    const stroke = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", display: "inline" };
    const under = make("path", { ...stroke, stroke: "#000", strokeWidth: "10px" }, true);
    const line = make("path", { ...stroke, stroke: c, strokeWidth: "5px" }, true);
    svg.append(under, line);
    const f2 = { ...f, t, box, lab, under, line, seen: 0 };
    f2.x = closer(24, () => { f2.hidden = true; show(f2, false); if (found.every((g) => g.hidden)) window.__pointHere.stop(); });
    f2.x.dataset.pointHere = "close";
    root.append(box, lab, f2.x);
    found.push(f2);
    report.push(`${i + 1}: ${t.sel || t.text || "element"} -> ${f.el.tagName.toLowerCase()}, ${c} (contrast ${p.s.toFixed(1)})`);
  });
  if (opts.say) report.push(`said: ${opts.say}`);
  // a target in a modal dialog, an open popover or a fullscreen element is in the browser's top layer, above any
  // z-index: the marks go inside that element (a modal dialog leaves the rest of the page inert, the × too), and are
  // a popover of their own, shown after it: drawn over it, and placed by the viewport, so the element's transform
  // (a centring translate, an opening scale) can't move them, nor its overflow clip them
  const layer = (el) => {
    while (el.ownerDocument !== document) el = el.ownerDocument.defaultView.frameElement;
    try { return el.closest(":modal, :popover-open"); } catch (e) { return null; }   // older browsers: no such selectors
  };
  const host = found.map((f) => layer(f.el)).find(Boolean);
  (host || document.body || document.documentElement).append(root);
  if (host && root.showPopover) { root.popover = "manual"; try { root.showPopover(); } catch (e) {} }

  const set = (e, st) => { for (const [k, v] of Object.entries(st)) e.style.setProperty(k, v, "important"); };
  // --- placing: every frame, so the boxes follow scrolling, resizing and layout changes ---
  // Is the target really on screen? false: gone (removed, zero-sized, hidden by CSS, or covered by something else,
  // such as a dialog or a new view drawn over it); "away": scrolled out of view, so its mark hides until you scroll
  // back. A gone target is looked for again twice a second, by the same words or selector, since frameworks replace
  // nodes; once every target has been gone for 2 s, all marks clear.
  const state = (f) => {
    const el = f.el;
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (!(r.width || r.height)) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const win = el.ownerDocument.defaultView, off = offOf(el), L = r.left + off.x, T = r.top + off.y;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= win.innerHeight || r.left >= win.innerWidth ||
        T + r.height <= 0 || L + r.width <= 0 || T >= innerHeight || L >= innerWidth) return "away";
    // covered: at five points of its visible part, the page shows something that is neither it, inside it, nor
    // around it (our own marks take no clicks, so the browser looks through them)
    const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, win.innerWidth), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, win.innerHeight);
    for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const hit = el.ownerDocument.elementFromPoint(x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy);
      if (hit && (el.contains(hit) || hit.contains(el))) return "on";
    }
    return false;
  };
  const there = (f, now) => {
    const st = state(f);
    if (st) { f.seen = now; return st === "on"; }
    if (!f.t.el && now - (f.tried || 0) > 500) { f.tried = now; const g = find(f.t); if (g && g.el.isConnected) Object.assign(f, g); }
    return false;
  };
  const show = (f, on) => { for (const e of [f.box, f.lab, f.x, f.under, f.line]) set(e, { display: on ? (e === f.under || e === f.line ? "inline" : "block") : "none" }); };
  // the label's spot: of 30 around the box (above or below, centred or flush with either edge; left; right; each at
  // three distances), the one that covers least of the other fields, buttons and links, then of the text; then the
  // nearest, so a label doesn't hide another form field. The other marks count as fields.
  const FIELDS = CLICKABLE + ", [contenteditable=true], iframe", TEXT = "h1, h2, h3, h4, h5, h6, p, li, img, legend";
  const spot = (f, L, T, W, H, lw, lh, vw, vh, clampX, clampY) => {
    const own = (e) => e === f.el || e.contains(f.el) || f.el.contains(e) || root.contains(e);
    const obst = [];
    for (const { d, off } of docs(document))
      for (const [sel, w] of [[FIELDS, 1], [TEXT, 0.2]])
        for (const e of d.querySelectorAll(sel)) {
          if (own(e)) continue;
          const r = e.getBoundingClientRect(), o = { l: r.left + off.x, t: r.top + off.y, r: r.right + off.x, b: r.bottom + off.y, w };
          if (r.width && r.height && o.r > 0 && o.b > 0 && o.l < vw && o.t < vh) obst.push(o);
        }
    for (const g of found) if (g !== f && g.box.style.display !== "none") {
      for (const e of [g.box, g.lab]) { const r = e.getBoundingClientRect(); obst.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: 1 }); }
    }
    obst.push({ l: L, t: T, r: L + W, b: T + H, w: 5 });   // its own box: never under its label
    const over = (x, y) => obst.reduce((s, o) => s + o.w * Math.max(0, Math.min(x + lw, o.r) - Math.max(x, o.l)) * Math.max(0, Math.min(y + lh, o.b) - Math.max(y, o.t)), 0);
    let best = null;
    for (const g of [30, 70, 120]) {
      const c = [["left", L - g - lw, T + H / 2 - lh / 2], ["right", L + W + g, T + H / 2 - lh / 2]];
      for (const x of [L + W / 2 - lw / 2, L, L + W - lw]) c.push(["above", x, T - g - lh], ["below", x, T + H + g]);
      for (const [room, x0, y0] of c) {
        const x = clampX(x0), y = clampY(y0), score = over(x, y) * 100 + g + Math.abs(x - x0) + Math.abs(y - y0);
        if (!best || score < best.score) best = { score, room, dx: x - L, dy: y - T };
      }
    }
    return best;
  };
  const place = (f) => {
    const r = f.el.getBoundingClientRect(), off = offOf(f.el), L = r.left + off.x - 8, T = r.top + off.y - 8, W = r.width + 16, H = r.height + 16;
    set(f.box, { left: L + "px", top: T + "px", width: W + "px", height: H + "px" });
    const lw = f.lab.offsetWidth, lh = f.lab.offsetHeight, vw = innerWidth, vh = innerHeight;
    const clampX = (x) => Math.max(8, Math.min(vw - lw - 8, x)), clampY = (y) => Math.max(8, Math.min(vh - lh - 8, y));
    // where the label goes is chosen again when the box has moved, at most every 150 ms (scrolling); in between it
    // keeps its place beside the box
    const now = performance.now(), key = [L, T, W, H, lw, lh, vw, vh].map(Math.round).join();
    if (!f.spot || (f.key !== key && now - f.at > 150)) { f.key = key; f.at = now; f.spot = spot(f, L, T, W, H, lw, lh, vw, vh, clampX, clampY); }
    const room = f.spot.room, lx = clampX(L + f.spot.dx), ly = clampY(T + f.spot.dy);
    set(f.lab, { left: lx + "px", top: ly + "px" });
    set(f.x, { left: Math.min(vw - 26, lx + lw - 14) + "px", top: Math.max(2, ly - 12) + "px" });   // on the label's top-right corner
    // arrow: from the label's edge to the box's nearest edge, with a head
    const sx = Math.max(lx, Math.min(lx + lw, L + W / 2)), sy = room === "above" ? ly + lh : room === "below" ? ly : ly + lh / 2;
    const ex = Math.max(L, Math.min(L + W, sx)), ey = room === "above" ? T : room === "below" ? T + H : Math.max(T, Math.min(T + H, sy));
    const ax = room === "left" ? L : room === "right" ? L + W : ex, a = Math.atan2(ey - sy, ax - sx), hl = 18;
    const head = (s) => `M${ax - hl * Math.cos(a - s)},${ey - hl * Math.sin(a - s)} L${ax},${ey} L${ax - hl * Math.cos(a + s)},${ey - hl * Math.sin(a + s)}`;
    const d = `M${sx},${sy} L${ax},${ey} ${head(0.5)}`;
    // the shape as CSS too: `all: initial` sets the `d` property to none, which beats the attribute in Chrome
    for (const l of [f.under, f.line]) { l.setAttribute("d", d); l.style.setProperty("d", `path("${d}")`, "important"); }
  };
  // three slow pulses to catch the eye, none if the person asked for reduced motion; driven from the frame loop, so the
  // page's CSS can't stop them
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, t0 = performance.now();
  let raf = 0;
  const tick = (now = t0) => {
    const e = now - t0, k = still || e > 3600 ? 1 : 1 + 0.05 * Math.sin((Math.PI * e) / 1200) ** 2;
    let any = false;
    found.forEach((f) => {
      const on = !f.hidden && there(f, now); show(f, on); any = any || on;
      if (on) { place(f); set(f.box, { transform: k === 1 ? "none" : `scale(${k.toFixed(3)})` }); }
    });
    if (found.length && !any && now - Math.max(t0, ...found.filter((f) => !f.hidden).map((f) => f.seen)) > 2000) return window.__pointHere.stop();
    raf = requestAnimationFrame(tick);
  };
  const esc = (e) => { if (e.key === "Escape") window.__pointHere.stop(); };
  window.addEventListener("keydown", esc, true);
  window.__pointHere = { stop() {
    cancelAnimationFrame(raf); window.removeEventListener("keydown", esc, true);
    root.remove(); window.__pointHere = null;
  } };
  if (found.length) {
    const r = found[0].el.getBoundingClientRect(), o = offOf(found[0].el);   // in a frame: where it is in the tab
    if (r.top + o.y < 0 || r.bottom + o.y > innerHeight || r.left + o.x < 0 || r.right + o.x > innerWidth) found[0].el.scrollIntoView({ block: "center", inline: "center" });
  }
  tick();
  return report.join("\n");
};

// pointHere.busy("reason"): a slim banner across the top, "An agent is using this tab", and 🤖 before the tab's title,
// so the person leaves the tab open; again to change the reason. pointHere.idle() takes both away. The banner takes no
// clicks and moves nothing (fixed, over the page), but for its × before the text: that hides the banner until
// pointHere.idle() (the 🤖 in the title stays, so the tab is still marked). No beforeunload: that would stop the agent's own navigation too.
// A navigation ends it with the page. Twice a second it puts the 🤖 back if the page sets its own title, and the
// banner back if the page removes it.
pointHere.busy = (reason = "") => {
  const ID = "__point_here_busy__", BOT = "\u{1F916} ";
  const b = window.__pointHereBusy || (window.__pointHereBusy = {});
  b.text = "\u{1F916} An agent is using this tab: please leave it open" + (reason ? ` (${reason})` : "");
  b.keep = b.keep || (() => {
    if (!document.title.startsWith(BOT)) document.title = BOT + document.title;
    let el = document.getElementById(ID);
    if (b.hidden) return el && el.remove();
    if (!el) {
      el = document.createElement("div"); el.id = ID;
      // all: initial and !important, as for the marks: the page's CSS can't move or hide it
      for (const [k, v] of Object.entries({ all: "initial", display: "block", position: "fixed", top: "0", left: "0", right: "0",
        zIndex: "2147483647", pointerEvents: "none", background: "#ffff00", color: "#000", borderBottom: "2px solid #000",
        font: "bold 14px/1.4 system-ui, sans-serif", padding: "3px 32px", textAlign: "center", whiteSpace: "nowrap",
        overflow: "hidden", textOverflow: "ellipsis", boxSizing: "border-box" }))
        el.style.setProperty(k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()), v, "important");
      // the × sits just before the text, not in a corner, where pages keep their own close and account buttons
      const x = document.createElement("button");
      for (const [k, v] of Object.entries({ all: "initial", display: "inline-block", verticalAlign: "middle", marginRight: "8px", pointerEvents: "auto",
        cursor: "pointer", font: "bold 16px/1 system-ui, sans-serif", width: "20px", height: "20px", borderRadius: "10px",
        background: "#000", color: "#fff", textAlign: "center", padding: "0" }))
        x.style.setProperty(k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()), v, "important");
      x.textContent = "\u00d7"; x.title = "Hide this banner"; x.setAttribute("aria-label", "Hide this banner");
      for (const ev of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"])
        x.addEventListener(ev, (e) => { e.stopPropagation(); e.preventDefault(); if (ev === "click") { b.hidden = true; el.remove(); } }, true);
      el.append(x, document.createElement("span"));
      (document.body || document.documentElement).append(el);
    }
    const span = el.lastChild;
    if (span.textContent !== b.text) span.textContent = b.text;
  });
  b.keep();
  b.timer = b.timer || setInterval(b.keep, 500);
  return "busy: " + b.text;
};
pointHere.idle = () => {
  const b = window.__pointHereBusy;
  if (b) clearInterval(b.timer);
  window.__pointHereBusy = null;
  document.getElementById("__point_here_busy__")?.remove();
  if (document.title.startsWith("\u{1F916} ")) document.title = document.title.slice(3);
  return "idle";
};
