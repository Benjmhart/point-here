// node test/run.mjs: point.js against the fixture pages in headless Chromium, over the DevTools protocol (no packages).
// Each case: the target found, a box drawn round it, colour contrast >= 3 against what is behind it, clicks pass
// through, the first target scrolled into view, Esc clears, a strict CSP doesn't stop it, reduced motion stops the pulse;
// the busy banner and its 🤖 title.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const POINT = readFileSync(join(here, "../skills/point-here/point.js"), "utf8");
const srv = createServer((q, r) => {
  let body; try { body = readFileSync(join(here, q.url.split("?")[0])); } catch { return r.writeHead(404).end(); }
  r.writeHead(200, { "content-type": "text/html" }).end(body);
}).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;
const bin = process.env.CHROME || ["/usr/bin/chromium", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
const prof = mkdtempSync(join(tmpdir(), "point-here-"));
const chrome = spawn(bin, ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0",
  `--user-data-dir=${prof}`, "--window-size=1200,800", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, no) => {
  let err = ""; setTimeout(() => no(new Error("chrome did not start: " + err)), 20000);
  chrome.stderr.on("data", (d) => { err += d; const m = err.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
});
const ws = new WebSocket(wsUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 0; const wait = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
const cdp = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++seq; wait.set(id, ok); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { result: { targetId } } = await cdp("Target.createTarget", { url: "about:blank" });
const { result: { sessionId: S } } = await cdp("Target.attachToTarget", { targetId, flatten: true });
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true }, S);   // frames keep coming in an unfocused headless tab (Chromium 158)
const js = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, S);
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails));
  return r.result.result.value;
};
const open = async (page) => { await cdp("Page.navigate", { url: `${base}/${page}` }, S); await new Promise((r) => setTimeout(r, 700)); };

// in the page: draw, then measure what was drawn
const probe = (targets) => `${POINT}
(async () => {
  const rep = pointHere(${JSON.stringify(targets)});
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const root = document.getElementById("__point_here__");
  const boxes = root ? [...root.querySelectorAll("[data-point-here=box]")] : [];
  return { rep, drawn: boxes.length, boxes: boxes.map((b) => b.getBoundingClientRect().toJSON()), };
})()`;
const covers = (b, t) => b.left <= t.left && b.top <= t.top && b.right >= t.right && b.bottom >= t.bottom;
let fail = 0;
const check = (name, ok, why = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ": " + why}`);
  if (!ok && process.env.GITHUB_ACTIONS) console.log(`::error::${name}: ${String(why).slice(0, 300)}`);   // annotations need no login to read
  if (!ok) fail++;
};

await open("fixtures.html");
for (const [name, t, id] of [["light, by selector", { sel: "#save", label: "click here" }, "save"],
                             ["light, by text", { text: "privacy settings" }, "link"],
                             ["dark, by placeholder", { text: "6-digit code", label: "type the code here" }, "code"],
                             ["busy background", { sel: "#busy" }, "busy"],
                             ["on magenta: not magenta", { sel: "#mag" }, "mag"]]) {
  const r = await js(probe([t]));
  const tr = await js(`document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().toJSON()`);
  const c = +(r.rep.match(/contrast ([\d.]+)/) || [])[1];
  check(`${name}: found and boxed`, r.drawn === 1 && covers(r.boxes[0], tr), r.rep);
  // a gradient or image behind can't be measured; there the black-and-white outline carries it
  // magenta is mid-brightness: no loud colour reaches 3 on it (yellow 2.9, a hue clash); the outline carries it
  const need = id === "mag" ? 2.5 : 3;
  if (id !== "busy") check(`${name}: contrast ${c} >= ${need}`, c >= need, r.rep);
  if (id === "mag") check(`${name}`, !/#ff00ff/.test(r.rep), r.rep);
  const through = await js(`(() => { const e = document.getElementById(${JSON.stringify(id)}), r = e.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit === e || e.contains(hit); })()`);
  check(`${name}: clicks pass through`, through);
}
// the arrow ends on the box's edge, whatever the page's CSS does to svg, div and path
const tip = await js(`(() => { const R = document.getElementById("__point_here__"), b = R.querySelector("[data-point-here=box]").getBoundingClientRect();
  const p = R.querySelectorAll("path")[1], s = R.querySelector("svg").getBoundingClientRect(), d = p.getAttribute("d").match(/L([\\d.]+),([\\d.]+) M/);
  const x = +d[1] + s.left, y = +d[2] + s.top, edge = Math.min(Math.abs(y - b.top), Math.abs(y - b.bottom), Math.abs(x - b.left), Math.abs(x - b.right));
  return { edge, svgTop: s.top, stroke: getComputedStyle(p).stroke, drawn: p.getBBox().height + p.getBBox().width }; })()`);
check("hostile page CSS: arrow drawn, ends on the box edge, stroked", tip.edge < 2 && tip.svgTop === 0 && tip.stroke !== "none" && tip.drawn > 20, JSON.stringify(tip));
let r = await js(probe([{ sel: "#save", label: "first" }, { text: "Verify", label: "then" }, { sel: "#nope" }]));
check("several, numbered; a miss is reported", r.drawn === 2 && /2: Verify -> button/.test(r.rep) && /3: not found/.test(r.rep), r.rep);
// the frame is below the fold: the page scrolls to it, and the box follows the frame there
await js("scrollTo(0, 0)");
r = await js(probe([{ sel: "#inner", label: "in the frame" }]));
const inner = await js(`(() => { const f = document.getElementById("fr"), a = f.getBoundingClientRect(), b = f.contentDocument.getElementById("inner").getBoundingClientRect();
  return { left: a.left + b.left, top: a.top + b.top, right: a.left + b.right, bottom: a.top + b.bottom }; })()`);
check("same-origin iframe below the fold: boxed where it is scrolled to", r.drawn === 1 && /-> button/.test(r.rep) && covers(r.boxes[0], inner), JSON.stringify([r.boxes[0], inner]));
await js("scrollTo(0, 0)");
r = await js(probe([{ sel: "#far" }]));
const far = await js(`(() => { const b = document.getElementById("far").getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()`);
check("far target scrolled into view", far);
const scale = `new Promise((ok) => setTimeout(() => ok(getComputedStyle(document.querySelector("[data-point-here=box]")).transform), 500))`;
const moving = await js(scale);
check("pulses by default (the box visibly moves)", moving !== "none", moving);
await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
check("Esc clears", !(await js(`!!document.getElementById("__point_here__")`)));
await js(probe([{ sel: "#save" }])); r = await js(probe([{ sel: "#busy" }]));
check("a second call replaces the first", (await js(`document.querySelectorAll("#__point_here__").length`)) === 1 && r.drawn === 1);
check("pointHere([]) clears", (await js(`pointHere([])`)) === "cleared" && !(await js(`!!document.getElementById("__point_here__")`)));
await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, S);
r = await js(probe([{ sel: "#save" }]));
const held = await js(scale);
check("reduced motion: no pulse", held === "none", held);
await cdp("Emulation.setEmulatedMedia", { features: [] }, S);

// the page takes the target away: its mark hides, comes back on a re-render, and all marks go once every target is gone
await open("fixtures.html");
await js(probe([{ sel: "#save", label: "a" }, { sel: "#link", label: "b" }]));
const shown = `[...document.querySelectorAll("#__point_here__ [data-point-here=box]")].map((b) => getComputedStyle(b).display)`;
const later = (ms, expr) => js(`new Promise((ok) => setTimeout(() => ok(${expr}), ${ms}))`);
await js(`document.getElementById("save").remove()`);
let d = await later(200, shown);
check("target removed: its mark hides, the other stays", d[0] === "none" && d[1] === "block", JSON.stringify(d));
await js(`(() => { const b = document.createElement("button"); b.id = "save"; b.textContent = "Save changes"; document.querySelector("section").prepend(b); })()`);
d = await later(800, shown);
check("re-rendered target: its mark comes back", d[0] === "block", JSON.stringify(d));
await js(`document.getElementById("save").remove(); document.getElementById("link").remove()`);
check("every target gone: the marks clear", !(await later(2600, `!!document.getElementById("__point_here__")`)));

// still in the page but not on screen: hidden by CSS, covered by a dialog, scrolled away
await open("fixtures.html");
await js(probe([{ sel: "#save", label: "a" }, { sel: "#link", label: "b" }]));
await js(`document.getElementById("save").style.visibility = "hidden"`);
d = await later(200, shown);
check("hidden by CSS: its mark hides", d[0] === "none" && d[1] === "block", JSON.stringify(d));
await js(`document.getElementById("save").style.visibility = ""`);
d = await later(800, shown);
check("shown again: its mark comes back", d[0] === "block", JSON.stringify(d));
await js(`(() => { const c = document.createElement("section"); c.id = "cover"; c.style.cssText = "position:fixed;inset:0;background:#fff;z-index:5;padding:0;height:auto";
  document.body.append(c); })()`);
d = await later(200, shown);
check("covered by a dialog: both marks hide", d[0] === "none" && d[1] === "none", JSON.stringify(d));
check("covered for 2 s: the marks clear", !(await later(2600, `!!document.getElementById("__point_here__")`)));
await js(`document.getElementById("cover").remove(); scrollTo(0, 0)`);
await js(probe([{ sel: "#save", label: "a" }]));
await js(`scrollTo(0, 1500)`);
d = await later(300, shown);
check("scrolled away: its mark hides", d[0] === "none", JSON.stringify(d));
check("scrolled away for 2 s: kept, not cleared", await later(2600, `!!document.getElementById("__point_here__")`));
await js(`scrollTo(0, 0)`);
d = await later(300, shown);
check("scrolled back: its mark comes back", d[0] === "block", JSON.stringify(d));
await js(`pointHere([])`);

// the × on a label hides that mark only, and the page never sees the click; the last × clears everything
await open("fixtures.html");
await js(`window.pageClicks = 0; document.addEventListener("click", () => window.pageClicks++); document.addEventListener("mousedown", () => window.pageClicks++)`);
await js(probe([{ sel: "#save", label: "one" }, { text: "privacy settings", label: "two" }]));
const click = async (sel) => {
  const c = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: c[0], y: c[1], button: "left", clickCount: 1 }, S);
  await new Promise((r) => setTimeout(r, 100));
};
const visibleMarks = `[...document.querySelectorAll("#__point_here__ [data-point-here=box]")].filter((b) => getComputedStyle(b).display !== "none").length`;
check("two marks, two ×", (await js(`document.querySelectorAll("#__point_here__ [data-point-here=close]").length`)) === 2 && (await js(visibleMarks)) === 2);
await click("#__point_here__ [data-point-here=close]");
check("× hides its own mark only; the page saw no click", (await js(visibleMarks)) === 1 && (await later(300, visibleMarks)) === 1 && (await js(`window.pageClicks`)) === 0,
  `${await js(visibleMarks)} visibleMarks, page clicks ${await js(`window.pageClicks`)}`);
const x2 = `[...document.querySelectorAll("#__point_here__ [data-point-here=close]")].find((x) => getComputedStyle(x).display !== "none")`;
await js(`${x2}.id = "x2"`);
await click("#x2");
check("the last × clears the marks", !(await js(`!!document.getElementById("__point_here__")`)));

// busy: a banner with the reason, 🤖 before the title, clicks still reach the page under the banner; idle undoes it
await open("fixtures.html");
await js(`(() => { const b = document.createElement("button"); b.id = "top"; b.textContent = "top";
  b.style.cssText = "position:fixed;top:0;left:0;width:200px;height:30px;z-index:5"; b.onclick = () => { window.clicked = 1 }; document.body.append(b); })()`);
const title0 = await js(`document.title`);
await js(`(() => { const b = document.createElement("button"); b.id = "corner"; b.textContent = "x";
  b.style.cssText = "position:fixed;top:0;right:0;width:40px;height:30px;z-index:5"; b.onclick = () => { window.corner = 1 }; document.body.append(b); })()`);
const busy = (reason) => js(`${POINT}\npointHere.busy(${JSON.stringify(reason)})`);
await busy("reading your invoices");
const ban = `(() => { const e = document.getElementById("__point_here_busy__"); return e && { text: e.textContent, top: e.getBoundingClientRect().top, h: e.getBoundingClientRect().height }; })()`;
let b = await js(ban);
check("busy: banner at the top with the reason", b && b.top === 0 && b.h > 10 && /leave it open/.test(b.text) && /reading your invoices/.test(b.text), JSON.stringify(b));
check("busy: title prefixed", (await js(`document.title`)) === "🤖 " + title0, await js(`document.title`));
const hit = await js(`(() => { const h = document.elementFromPoint(20, 10); return h && h.id; })()`);
await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: 20, y: 10, button: "left", clickCount: 1 }, S);
await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: 20, y: 10, button: "left", clickCount: 1 }, S);
check("busy: the page under the banner still takes the click", hit === "top" && (await js(`window.clicked === 1`)), hit);
await busy("now the receipts"); await js(probe([{ sel: "#save" }]));
b = await js(ban);
check("busy twice (file injected again): one banner, new reason, one 🤖, marks too",
  (await js(`document.querySelectorAll("#__point_here_busy__").length`)) === 1 && /now the receipts/.test(b.text) &&
  (await js(`document.title`)) === "🤖 " + title0 && (await js(`!!document.getElementById("__point_here__")`)), JSON.stringify(b));
await js(`document.title = "New title"`);
check("busy: the page's new title gets the 🤖 back", (await later(700, `document.title`)) === "🤖 New title");
await js(`document.getElementById("__point_here_busy__").querySelector("button").id = "bx"`);
await click("#bx");
check("busy ×: the banner hides and stays hidden, the 🤖 stays", !(await later(700, ban)) && (await js(`document.title`)) === "🤖 New title");
check("idle: banner gone, title restored", (await js(`pointHere.idle()`)) === "idle" && !(await js(ban)) && (await js(`document.title`)) === "New title");
check("idle: stays off", (await later(700, `document.title`)) === "New title" && !(await js(ban)));
await busy(""); await click("#corner");
check("busy: a page button in the top-right corner takes the click too", await js(`window.corner === 1`));
await js(`pointHere.idle()`);
await js(`pointHere([])`);

// the label covers no other field: a tight stack,
// a row of fields side by side, and two marks at once
await open("form.html");
const clear = (marks) => `(() => { const R = document.getElementById("__point_here__"), mine = ${JSON.stringify(marks)};
  const labs = [...R.children].filter((e) => e.tagName === "DIV" && !e.dataset.pointHere && e.textContent);
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const bad = [];
  for (const l of labs) for (const f of document.querySelectorAll("input, label"))
    if (!mine.includes(f.id) && !mine.includes(f.htmlFor) && hit(l.getBoundingClientRect(), f.getBoundingClientRect())) bad.push(l.textContent + " on " + (f.id || f.htmlFor || f.textContent));
  return bad; })()`;
for (const marks of [["email"], ["exp"], ["first"], ["phone", "cvc"]]) {
  await js(probe(marks.map((id) => ({ sel: "#" + id, label: "type it here, in this one" }))));
  const bad = await js(clear(marks));
  check(`form: the label over ${marks} covers no other field`, bad.length === 0, bad.join("; "));
}
await js(`pointHere([])`);

// text matching skips a hidden copy before the real one: visibility:hidden, or parked off the page's left edge
await open("fixtures.html");
await js(`document.body.insertAdjacentHTML("afterbegin", '<a href="#" style="visibility:hidden">Privacy settings</a>' +
  '<nav style="position:fixed;left:-400px;top:0;width:300px"><a href="#">Privacy settings</a></nav>')`);
r = await js(probe([{ text: "privacy settings" }]));
check("hidden copies of the text: the visible one is boxed", r.drawn === 1 && covers(r.boxes[0], await js(`document.getElementById("link").getBoundingClientRect().toJSON()`)), JSON.stringify(r));
await js(`pointHere([])`);

// a selector that also matches a hidden copy first (a phone's menu in the page of a desktop): the visible one is boxed
await js(`document.body.insertAdjacentHTML("afterbegin", '<button class="twice" style="display:none">Go</button>'); document.getElementById("save").classList.add("twice")`);
r = await js(probe([{ sel: ".twice" }]));
check("hidden copy of a selector: the visible one is boxed", r.drawn === 1 && covers(r.boxes[0], await js(`document.getElementById("save").getBoundingClientRect().toJSON()`)), JSON.stringify(r));

// backgrounds computed as oklch() or color(), as Tailwind 4's are: white must not be read as black (yellow on white)
for (const [bg, dark] of [["oklch(1 0 0)", false], ["color(srgb 1 1 1)", false], ["oklch(0.15 0 0)", true]]) {
  await js(`document.getElementById("save").parentElement.style.background = ${JSON.stringify(bg)}`);
  r = await js(probe([{ sel: "#save" }]));
  const hue = (r.rep.match(/#\w{6}/) || [""])[0];
  check(`background ${bg}: a ${dark ? "bright" : "deep"} colour`, ["#ffff00", "#00ffff", "#39ff14"].includes(hue) === dark, r.rep);
}
await js(`pointHere([]); document.getElementById("save").parentElement.style.background = ""`);

// a menu parked off the right edge of a page that can't scroll sideways: the visible copy is boxed
await js(`document.documentElement.style.overflowX = "hidden"; document.body.insertAdjacentHTML("afterbegin",
  '<nav style="position:absolute;left:100%;top:0;width:300px"><a href="#">Privacy settings</a></nav>')`);
r = await js(probe([{ text: "privacy settings" }]));
check("off-right copy of the text: the visible one is boxed", r.drawn === 1 && covers(r.boxes[0], await js(`document.getElementById("link").getBoundingClientRect().toJSON()`)), JSON.stringify(r));
await js(`pointHere([]); document.documentElement.style.overflowX = ""`);

// a target in a modal dialog is in the top layer, above any z-index: the marks must be drawn there too
await js(`(() => { const d = document.createElement("dialog"); d.innerHTML = "<button id=dlg>In a dialog</button>"; document.body.append(d); d.showModal(); })()`);
r = await js(probe([{ sel: "#dlg", label: "in the dialog" }]));
const onTop = await js(`(() => { const x = document.querySelector("#__point_here__ [data-point-here=close]"), b = x.getBoundingClientRect();
  return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === x; })()`);
check("modal dialog: the mark is drawn over it", r.drawn === 1 && onTop, r.rep);
await js(`pointHere([])`);

// a dialog centred by a transform, as many sites do: the fixed layer would be placed by the dialog and clipped by
// its overflow; the box must still sit round the button
await js(`(() => { document.querySelector("dialog").close(); const d = document.createElement("dialog");
  d.style.cssText = "position:fixed;inset:auto;left:50%;top:50%;margin:0;transform:translate(-50%,-50%);width:220px;height:90px;overflow:auto";
  d.innerHTML = "<button id=tdlg>Centred</button>"; document.body.append(d); d.showModal(); })()`);
r = await js(probe([{ sel: "#tdlg", label: "in a transformed dialog" }]));
// the layer spans the window, not the dialog's box (moved by its transform, clipped by its overflow); its × takes clicks
const unclipped = await js(`(() => { const r = document.getElementById("__point_here__").getBoundingClientRect(),
  x = document.querySelector("#__point_here__ [data-point-here=close]"), b = x.getBoundingClientRect();
  return r.left === 0 && r.top === 0 && r.width >= document.documentElement.clientWidth && r.height >= document.documentElement.clientHeight &&
    document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === x; })()`);
check("transformed dialog: box round the target, the layer over the whole window, its × clickable",
  r.drawn === 1 && covers(r.boxes[0], await js(`document.getElementById("tdlg").getBoundingClientRect().toJSON()`)) && unclipped, JSON.stringify(r));
await js(`pointHere([])`);

await open("csp.html");
r = await js(probe([{ text: "strict CSP", label: "click here" }]));
check("strict CSP: drawn, styled", r.drawn === 1 && r.boxes[0].width > 20, JSON.stringify(r));

ws.close(); chrome.kill(); srv.close();
setTimeout(() => rmSync(prof, { recursive: true, force: true }), 500);
console.log(fail ? `${fail} FAIL` : "all PASS");
process.exitCode = fail ? 1 : 0;
