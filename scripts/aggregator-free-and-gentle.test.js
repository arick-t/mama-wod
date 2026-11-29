/**
 * The daily-workouts side of DUCK-WOD: free, self-contained, and gentle with its sources.
 * Owner, 2026-11-29 (24.1). Run: node scripts/aggregator-free-and-gentle.test.js
 *
 * What this guards, in his words:
 *  - "we are completely free" — the public app calls no AI and no admin;
 *  - "the old engine is deleted and does not talk to ADMIN at all";
 *  - "nothing we do may harm a box owner" — few requests, within each site's rules;
 *  - "stay under the radar, as we were" — an ordinary browser visit, nothing louder;
 *  - "functionality must not suffer" — workouts still refresh every day.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const exists = (p) => fs.existsSync(path.join(root, p));
function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

const index = read("index.html");
const code = index.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/* ---- the public app is free and self-contained ------------------------------------ */
const fetchTargets = [...code.matchAll(/\bfetch\(([^\n]*)/g)].map((m) => m[1].trim());
const allowed = (t) =>
  /data\/workouts\.json/.test(t) || /data\/special_cache\.json/.test(t) || /\/api\/client-program/.test(t) ||
  /^url,/.test(t); /* the legal-consent logger inside the switched-off coach, never reached */
ok("the app fetches only the workout files and the app-version check", fetchTargets.every(allowed));
ok("the one door to the coach's brain is shut", /function fetchAiWithTimeout\([^)]*\) \{\s*\/\* 24\.1: retired/.test(index));
ok("the admin snapshot sender is shut", /function pushAdminSnapshot\(store\) \{\s*\/\* 24\.1: retired/.test(index));
ok("no admin endpoint is named in live code", !/admin-snapshot|\/api\/admin\b|admin-handoff/.test(code));
ok("the old generator endpoint is gone entirely", !/"\/api\/generate-workout"/.test(index));
ok("the old generator's functions are gone", !/function (generateWorkoutAi|explainAiWorkout|requestAiGenerateStream|buildWarehouseDigestForAi|resetAiBetaForm)\(/.test(index));
ok("the old generator's start-up code is gone", !/initAiTagChips\(\);|initAiPresetsUi\(\);/.test(index));
ok("the server no longer lists the generator's events", !/ai_generate_workout|ai_workout_explain/.test(read("api/event.js")));

/* ---- every source is read through the polite reader -------------------------------- */
const ACTIVE = ["myleo", "crossfit_com", "restoration", "cf1013", "tonbridge", "heroes", "benchmarks", "open_wods"];
for (const s of ACTIVE) {
  const src = read(`backend/scrapers/${s}.py`);
  ok(`${s}: every request goes through the polite reader`, /polite_get\(/.test(src) && !/requests\.get\(/.test(src));
}
const polite = read("backend/scrapers/_polite.py");
ok("the reader reuses a page within a run", /_cache\[url\] = r/.test(polite) && /if url in _cache/.test(polite));
ok("the reader waits between requests to one site", /time\.sleep\(wait\)/.test(polite));
ok("the reader looks like an ordinary browser, as it always did", /Mozilla\/5\.0/.test(polite) && !/Bot\//.test(polite));
ok("1013: never follows the reversePaginate link its robots.txt disallows", /'reversepaginate' in href\.lower\(\)/.test(read("backend/scrapers/cf1013.py")));
ok("Open: no monthly re-scrape of a site that no longer serves the page", /today\.month in \(2, 3, 4\)/.test(read("backend/scrapers/open_wods.py")));
for (const dead of ["arch", "panda", "linchpin", "others"]) {
  ok(`dead scraper ${dead}.py is gone`, !exists(`backend/scrapers/${dead}.py`));
}

/* ---- the engine asks only for what is missing or may still change ------------------ */
const engine = read("backend/fetch_all.py");
ok("no source is wiped before it is re-read", !/not in FORCE_REFRESH_SOURCES/.test(engine) && !/FORCE_REFRESH_SOURCES/.test(engine));
ok("a held day is not asked again unless its parser changed or it is today", /def needs_fetch\(/.test(engine) && /RETRY_DAYS/.test(engine));
ok("a failed re-read keeps what we have", /keeping what we already have/.test(engine));
ok("a re-read workout keeps its place (order is not news)", /day\[day\.index\(stored\)\] = wod/.test(engine));
ok("the file is rewritten only when a workout changed", /def save\(data, before\)/.test(engine) && /Nothing changed/.test(engine));

/* ---- the schedule: off the hour, silent when nothing changed ----------------------- */
const wf = read(".github/workflows/daily-fetch.yml");
const crons = [...wf.matchAll(/cron: '(\d+) /g)].map((m) => Number(m[1]));
ok("five daily runs remain", crons.length === 5);
ok("no run is scheduled on the hour (GitHub delays those by hours)", crons.every((m) => m !== 0 && m !== 30));
ok("a run with nothing new makes no commit", /Nothing new — no commit, no deploy/.test(wf));

/* ---- imported workouts never feed the coach's brain -------------------------------- */
ok("the weekly patterns digest is retired", !exists(".github/workflows/weekly-coach-patterns-digest.yml") && !exists("scripts/coach-weekly-patterns-digest.js"));
const serverSide = ["api", "lib"].flatMap((d) =>
  fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".js")).map((f) => read(`${d}/${f}`)));
ok("no server or coach code reads the imported workouts", serverSide.every((s) => !/workouts\.json|special_cache/.test(s.replace(/\/\*[\s\S]*?\*\//g, ""))));

/* ---- ...and the coach's brain carries nothing distilled from them (owner, 2026-11-29) - */
const brief = require(path.join(root, "lib", "coach-foundation-brief.js"));
const coachPrompt = require(path.join(root, "lib", "hamamen-prompt.js"));
const coachPolicy = require(path.join(root, "lib", "coach-policy.js"));
const SOURCE_FLAVOR = /דפוסי מקורות|source[- ]patterns?|myleo\s*\+\s*restoration|steal \(rebuild/i;
ok("the foundation brief has no source-patterns section", !SOURCE_FLAVOR.test(brief));
ok("the coach's prompt does not point at a source-patterns document", !SOURCE_FLAVOR.test(String(coachPrompt)));
ok("the coach's policy does not point at one either", !SOURCE_FLAVOR.test(String(coachPolicy)));
ok("the programming instruction does not name it", !/דפוסי מקורות/.test(read("api/personal-coach.js")));
ok("but the coach still must never copy a published workout", /Never\*\* copy a published session/.test(String(coachPolicy)));

/* ---- coaching notes show as notes ---------------------------------------------------- */
ok("the engine marks coaching notes on every save, locally", /from scrapers\._notes\s+import mark_notes/.test(engine) && /mark_notes\(w\.get\('sections'\)\)/.test(engine));
ok("a line that opens with work is never turned into a note", /_WORK_LEAD = re\.compile\(r'\^\[\\d:\]'\)/.test(read("backend/scrapers/_notes.py")));

/* ---- pounds → kilograms: never twice, pairs as pairs -------------------------------- */
{
  const a = index.indexOf("function formatLbToKg");
  let i = index.indexOf("{", a), d = 0;
  for (;; i++) { if (index[i] === "{") d++; else if (index[i] === "}") { d--; if (!d) break; } }
  const formatLbToKg = new Function(index.slice(a, i + 1) + "; return formatLbToKg;")();
  ok("a line that already gives kg is left alone", formatLbToKg("2 x 50/35lb (22.5/15kg)") === "2 x 50/35lb (22.5/15kg)");
  ok("a male/female pair converts as a pair", formatLbToKg("21 Thrusters 95/65 lb") === "21 Thrusters 95/65 lb (43/29 kg)");
  ok("a single load still converts", formatLbToKg("Deadlift 225lb") === "Deadlift 225lb (102 kg)");
}

/* ---- the disclaimer is there, and quiet --------------------------------------------- */
ok("About says what we are: free, non-commercial, credited", /id="about-disclaimer"/.test(index) && /non-commercial/i.test(index));

console.log("\naggregator-free-and-gentle: all passed");
