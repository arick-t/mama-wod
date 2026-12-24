/**
 * Daily workouts are shown the way the source wrote them. Run: node scripts/wod-display-fidelity.test.js
 *
 * Owner, 2026-12-24: myleo's 23/12 conditioning read as "100 double unders in every round";
 * the site has them ONCE between the rounds, in a paragraph of their own. He trained the wrong
 * workout. What this guards:
 *  - myleo's paragraph breaks survive the reading: a between-rounds line stays between rounds;
 *  - a part with a title and nothing under it ("b) skill/prep 8min") is still shown;
 *  - every word of every day we hold is still read, in order (the whole ~14-day store);
 *  - every stored workout of every source still draws in the app;
 *  - all of it offline: no check here may make a request (his rule: under the radar).
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

/* ---- the reader, offline ------------------------------------------------------------- */
const py = process.platform === "win32" ? "python" : "python3";
const out = JSON.parse(
  execFileSync(py, [path.join(root, "scripts", "lib", "wod_fidelity.py")], {
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8", DUCKWOD_POLITE_DELAY: "0" },
  })
);

for (const name of ["myleo-2026-12-23", "myleo-2026-12-23-br"]) {
  const secs = out.myleo_fixtures[name];
  ok(`${name}: the page is read`, Array.isArray(secs));
  ok(`${name}: all four parts, the empty skill/prep one included`,
    secs.map((s) => s.title).join("|") === "WARM UP 4MIN|SKILL/PREP 8MIN|HANG POWER SNATCH 10MIN|CONDITIONING 17MIN");
  const c = secs[3].lines;
  const du = c.map((l, i) => (l === "100 double unders" ? i : -1)).filter((i) => i >= 0);
  ok(`${name}: three lines of 100 double unders, as on the site`, du.length === 3);
  ok(`${name}: each one stands alone — a gap above and below, never inside a round`,
    du.every((i) => c[i - 1] === "" && c[i + 1] === ""));
  ok(`${name}: "3 rounds" sits right on top of its movements, no gap`,
    c.every((l, i) => !/^\d+ rounds?$/.test(l) || (c[i + 1] && c[i + 1] !== "")));
  ok(`${name}: the round's movements stay together`,
    c.slice(0, 3).join("|") === "3 rounds|9 hang power snatches 35/25kg|9 burpees over the bar");
  ok(`${name}: no section starts or ends on a gap, no double gaps`,
    secs.every((s) => s.lines[0] !== "" && s.lines[s.lines.length - 1] !== "" &&
      s.lines.every((l, i) => !(l === "" && s.lines[i + 1] === ""))));
}

ok("the whole store has myleo days to check", out.myleo_stored.length >= 7);
for (const d of out.myleo_stored) {
  ok(`myleo ${d.date}: every word still read, in order (${d.want})`, d.same_words);
}

/* ---- the reader is still polite ----------------------------------------------------- */
const myleo = read("backend/scrapers/myleo.py");
ok("myleo: one request per day, through the polite reader", (myleo.match(/polite_get\(/g) || []).length === 1);
ok("myleo: reading is split from fetching, so it can be checked offline", /def parse_page\(html, date_str, url\)/.test(myleo));
ok("myleo: the parser version is unchanged — the store is not re-read (owner: leave it as is)",
  /'myleo': 2,/.test(read("backend/fetch_all.py")));

/* ---- every stored workout still draws in the app ------------------------------------ */
const index = read("index.html");
function grab(name) {
  const a = index.indexOf("function " + name + "(");
  assert.ok(a >= 0, "missing " + name);
  let i = index.indexOf("{", a), d = 0;
  for (;; i++) { if (index[i] === "{") d++; else if (index[i] === "}") { d--; if (!d) break; } }
  return index.slice(a, i + 1);
}
const ctx = { cardStore: [], sourceNameHtml: (w) => String(w.source_name || w.source || "") };
vm.createContext(ctx);
vm.runInContext(
  ["esc", "formatLbToKg", "isAsteriskNoteLine", "isGenderNoteLine", "isRxNoteLine",
    "stripNoteMarkers", "convertUnits", "buildCard"].map(grab).join("\n"),
  ctx
);
const store = JSON.parse(read("data/workouts.json")).workouts || {};
let drawn = 0, bad = [];
for (const [day, ws] of Object.entries(store)) {
  for (const w of ws) {
    try {
      const html = ctx.buildCard(w, null);
      const items = (html.match(/<li/g) || []).length;
      const want = (w.sections || []).reduce((n, s) => n + (s.lines || []).length, 0);
      if (items !== want) bad.push(`${day} ${w.source}: ${items}/${want}`);
      drawn++;
    } catch (e) {
      bad.push(`${day} ${w.source}: ${e.message}`);
    }
  }
}
ok(`every stored workout draws, every line on screen (${drawn} workouts)`, drawn > 50 && bad.length === 0);

console.log("\nwod-display-fidelity: all passed");
