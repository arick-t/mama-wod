/**
 * A MONTH IS BUILT FOR ONE CLIENT, ONE AT A TIME, ON THE DAYS HE TRAINS.
 * Run: node scripts/build-bound-to-client.test.js
 *
 * The owner's demo test, 2026-11-30: אהרון (gym), then אבי (individual, Sun/Tue/Thu), then
 * סטודיו רעננה, back to back. What came back:
 *   - אבי: week 1 with FIVE sessions, weeks 2–4 empty, and the banner "the month is written";
 *   - the studio: nothing at all.
 * Three causes, each guarded here by running the page's own code:
 *   1. a REST DAY card counted as a written day, so any month with rest days looked done;
 *   2. every step read and wrote "whichever client is on screen";
 *   3. the schedule was the brain's to keep — and it did not.
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const admin = fs.readFileSync(path.join(root, "admin.html"), "utf8");
const Brief = require("../lib/coach-client-brief.js");
const Plan = require("../lib/coach-week-fill-plan.js");
const Store = require("../lib/client-program-store.js");
const Intake = require("../lib/client-intake.js");

let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  passed += 1;
  console.log("ok —", name);
}

/* ── 1. a rest card is not a written week ──────────────────────────────── */

const rest = {};
for (const k of Intake.DAY_KEYS) rest[k] = ["sun", "tue", "thu"].indexOf(k) < 0;
const AVI_INTAKE = Intake.normalizeIntake({
  clientName: "אבי", scheduleMode: "weekly_schedule", includeRestDays: true, restDays: rest,
  sessionsPerWeek: 3, sessionMinutes: 60, population: "Individual athlete",
});
const freshWeeks = [1, 2, 3, 4].map((i) => Store.emptyWeek(i, AVI_INTAKE));
ok("a new month carries rest cards on the rest days", /REST DAY/.test(JSON.stringify(freshWeeks[0].days.mon)));
ok("A NEW MONTH WITH REST DAYS IS NOT 'ALREADY WRITTEN'", Plan.planFor({ weeks: freshWeeks }).done === false);
ok("all four weeks are still to write", Plan.planFor({ weeks: freshWeeks }).missing.join(",") === "1,2,3,4");
ok("a rest card alone is not a written day", Plan.dayIsWritten(freshWeeks[0].days.mon) === false);
ok("but a session is", Plan.dayIsWritten({ parts: [{ title: "A", lines: ["5x5 back squat"] }] }) === true);
ok("and a week of one session and six rests IS written", Plan.weekIsWritten({
  days: Object.assign({}, freshWeeks[0].days, { sun: { parts: [{ title: "A", lines: ["Row 2k"] }] } }),
}) === true);

/* ── 3. the schedule is the software's ─────────────────────────────────── */

ok("the rest weekdays are read from the intake", Plan.restDayKeysFor(AVI_INTAKE).join(",") === "mon,wed,fri,sat");
ok("a session-count studio pins no weekdays", Plan.restDayKeysFor({ scheduleMode: "session_count", sessionsPerWeek: 5 }).length === 0);
const fiveDays = {
  days: {
    sun: { parts: [{ title: "A", lines: ["x"] }] }, mon: { parts: [{ title: "B", lines: ["x"] }] },
    tue: { parts: [{ title: "C", lines: ["x"] }] }, wed: { parts: [] },
    thu: { parts: [{ title: "D", lines: ["x"] }] }, fri: { parts: [{ title: "E", lines: ["x"] }] }, sat: { parts: [] },
  },
  overview: Intake.DAY_KEYS.map((d) => ({ day: d, focus: d === "wed" || d === "sat" ? "Rest" : "Work" })),
};
const enforced = Plan.enforceRestDays(fiveDays, Plan.restDayKeysFor(AVI_INTAKE));
const sessions = Intake.DAY_KEYS.filter((d) => Plan.dayIsWritten(enforced.week.days[d]));
ok("FIVE SESSIONS FOR A THREE-DAY ATHLETE COME OUT AS THREE", sessions.join(",") === "sun,tue,thu");
ok("and it says which two it turned to rest", enforced.removed.join(",") === "mon,fri");
ok("the overview row agrees", enforced.week.overview.filter((r) => r.focus === "Rest").map((r) => r.day).join(",") === "mon,wed,fri,sat");
ok("the brain's answer itself is not mutated", Plan.dayIsWritten(fiveDays.days.mon) === true);
ok("the ordinary save never runs this — a day he writes by hand on a rest day is his",
  !/enforceRestDays/.test(fs.readFileSync(path.join(root, "api", "client-program.js"), "utf8")));

/* ── 4. the wall is always there (POL-027), so it is never "missing" ──── */

const Check = require("../lib/coach-brick-check.js");
const wallWeek = { weeks: [{ days: { sun: { parts: [{ title: "Part B", lines: ["3 rounds: 5 Wall Walks, 10 Box Jumps"] }] } } }] };
const boxList = { BARBELL: { have: true }, BOX: { have: true }, "PULLUP BAR": { have: true } };
const wallFound = Check.checkBrick(wallWeek, { equipmentList: boxList }).blocking.join(" ");
ok("A WALL WALK IS NOT 'EQUIPMENT THAT DOES NOT EXIST' — nobody is ever asked about the wall", !/WALL DRILLS/.test(wallFound));
const noWall = Object.assign({}, boxList, { "WALL DRILLS": { have: false } });
ok("unless somebody said there is no clear wall", /WALL DRILLS/.test(Check.checkBrick(wallWeek, { equipmentList: noWall }).blocking.join(" ")));
ok("and a missing rower is still caught", /ROW/.test(Check.checkBrick(
  { weeks: [{ days: { sun: { parts: [{ title: "A", lines: ["Row 2000m"] }] } } }] }, { equipmentList: boxList }
).blocking.join(" ")));

/* ── 2. the build belongs to its client — the page's own code, run ─────── */

function lift(from, to) {
  const i = admin.indexOf(from);
  assert.ok(i >= 0, "cannot find in admin.html: " + from);
  const j = admin.indexOf(to, i);
  assert.ok(j > i, "cannot find the end of: " + from);
  return admin.slice(i, j + to.length);
}
const region = lift("function brainIsBuildingThis()", "brainStep();\n    });\n  }");
const startSrc =
  lift("function brainAutoStart(why)", "return brainBegin(S.program, blockIndex, why);\n  }") + "\n" +
  lift("function brainBegin(program, blockIndex, why)", "brainStep();\n    return true;\n  }");
const cvInit = lift("var cvBrain = {", "};");
const timeNote = lift("var BRAIN_TIME_NOTE =", "\";");

function studio(pid, name) {
  const intake = Intake.normalizeIntake({
    clientName: name, population: "adults", equipment: "functional_gym", maxAthletesAtOnce: 10,
    sessionMinutes: 60, scheduleMode: "session_count", sessionsPerWeek: 5,
  });
  return {
    programId: pid, clientKind: "coach", clientName: name, intake: intake, version: 1,
    blocks: [{ blockIndex: 1, startWeek: 1, weekCount: 4 }],
    weeks: [1, 2, 3, 4].map((i) => Store.emptyWeek(i, intake)),
  };
}
function athlete(pid, name) {
  return {
    programId: pid, clientKind: "athlete", clientName: name, intake: AVI_INTAKE, version: 1,
    athleteIntake: { displayName: name, trainingDays: ["sun", "tue", "thu"], trainingDaysMap: { sun: true, tue: true, thu: true }, sessionMinutes: 60 },
    blocks: [{ blockIndex: 1, startWeek: 1, weekCount: 4 }],
    weeks: [1, 2, 3, 4].map((i) => Store.emptyWeek(i, AVI_INTAKE)),
  };
}
function brainWeek(days) {
  const w = { days: {}, overview: [] };
  for (const d of Intake.DAY_KEYS) {
    w.days[d] = days.indexOf(d) >= 0 ? { parts: [{ title: "Part A", lines: ["Back squat 5x5"] }] } : { parts: [] };
    w.overview.push({ day: d, focus: days.indexOf(d) >= 0 ? "Squat" : "Rest" });
  }
  return w;
}

function harness() {
  const server = {};          // programId → stored programme
  const saves = [];           // [programId, weekIndexes written]
  const pendingFetch = [];    // brain calls not yet answered
  const banners = [];
  const S = { program: null };
  const api = function (body) {
    if (body.action === "read") {
      return Promise.resolve({ status: 200, body: { ok: true, program: JSON.parse(JSON.stringify(server[body.programId])) } });
    }
    if (body.action === "save") {
      const cur = server[body.programId];
      if (Number(body.expectedVersion) !== cur.version) return Promise.resolve({ status: 409, body: {} });
      const next = Object.assign({}, cur, { weeks: Store.markRestDays(body.program.weeks, cur.intake), version: cur.version + 1 });
      server[body.programId] = next;
      saves.push(body.programId);
      return Promise.resolve({ status: 200, body: { ok: true, program: JSON.parse(JSON.stringify(next)) } });
    }
    return Promise.resolve({ status: 400, body: {} });
  };
  const fetchFn = function (url, init) {
    return new Promise(function (resolve) {
      pendingFetch.push({ body: JSON.parse(init.body), resolve: resolve });
    });
  };
  const deps = {
    S: S, api: api, fetch: fetchFn, banner: (k, m) => banners.push(m),
    renderDetail: () => {}, el: () => null, esc: (x) => String(x),
    adminApiUrl: (u) => u, adminAuthHeaders: () => ({}), withAdminPassword: (b) => b,
    parseBlockFromText: (t, j) => j.block, showBrickFlags: () => {}, friendlyCoachError: (j) => j.error || "err",
    brainNoteCheck: () => {}, brainCheckHtml: () => "", currentBlockIndex: () => 1,
    clientBlockHandoff: () => "", brainLibs: () => ({ brief: Brief, plan: Plan }),
    window: { ScheduleDisplay: require("../lib/schedule-display.js") },
  };
  const names = Object.keys(deps);
  const make = new Function(
    ...names,
    cvInit + "\n" + timeNote + "\n" + region + "\n" + startSrc +
      "\nreturn { cvBrain: cvBrain, brainAutoStart: brainAutoStart, brainPendingDays: brainPendingDays };"
  );
  const page = make(...names.map((n) => deps[n]));
  function answer(ix, week) {
    const call = pendingFetch.splice(ix, 1)[0];
    const isBlock = call.body.action !== "generate_week_detail";
    const j = isBlock
      ? { ok: true, block: { weeks: [week, { theme: "W2", overview: week.overview }, { theme: "W3", overview: week.overview }, { theme: "W4", overview: week.overview }] } }
      : { ok: true, week: week };
    call.resolve({ ok: true, status: 200, json: () => Promise.resolve(j) });
    return call.body;
  }
  return { server, saves, pendingFetch, banners, S, page, answer };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

(async function () {
  const h = harness();
  h.server.avi = athlete("avi", "אבי");
  h.server.studio = studio("studio", "סטודיו רעננה");

  /* He finishes Avi's questionnaire: Avi is on screen and the build starts. */
  h.S.program = JSON.parse(JSON.stringify(h.server.avi));
  ok("Avi's month starts building", h.page.brainAutoStart("intake") === true);
  ok("one call to the brain, for week 1", h.pendingFetch.length === 1);
  const pend = h.page.brainPendingDays();
  ok("Avi's training days show the hourglass, his rest days do not",
    pend["w1:sun"] === true && pend["w1:tue"] === true && pend["w1:mon"] === undefined);

  /* While week 1 is with the brain he opens the studio and finishes ITS questionnaire. */
  h.S.program = JSON.parse(JSON.stringify(h.server.studio));
  ok("THE STUDIO WAITS ITS TURN instead of being silently skipped", h.page.brainAutoStart("intake") === true);
  ok("still only one call in flight", h.pendingFetch.length === 1);
  ok("and he is told who is first", /אבי/.test(h.banners.join(" ")) && /בתור/.test(h.banners.join(" ")));
  ok("the hourglass belongs to Avi, not to the screen", h.page.brainPendingDays() === null);

  /* Avi's week 1 lands — five sessions — while the STUDIO is on screen. */
  const sent1 = h.answer(0, brainWeek(["sun", "mon", "tue", "thu", "fri"]));
  ok("week 1 was asked as a block", sent1.action !== "generate_week_detail");
  for (let i = 0; i < 5; i++) await tick();
  ok("WEEK 1 WAS SAVED ON AVI", h.saves[0] === "avi");
  ok("NOTHING WAS WRITTEN INTO THE STUDIO", JSON.stringify(h.server.studio.weeks) === JSON.stringify(studio("studio", "סטודיו רעננה").weeks));
  const w1 = h.server.avi.weeks[0].days;
  ok("Avi's week 1 holds exactly his three days",
    Intake.DAY_KEYS.filter((d) => Plan.dayIsWritten(w1[d])).join(",") === "sun,tue,thu");
  ok("THE BUILD DID NOT STOP AFTER WEEK 1 — week 2 is with the brain", h.pendingFetch.length === 1 &&
    h.pendingFetch[0].body.action === "generate_week_detail" && h.pendingFetch[0].body.weekIndex === 2);
  ok("and week 2 is asked for on his days only",
    h.pendingFetch[0].body.overview.filter((r) => r.focus !== "Rest").map((r) => r.day).join(",") === "sun,tue,thu");

  /* Weeks 2–4 land. */
  for (const wi of [2, 3, 4]) {
    h.answer(0, brainWeek(["sun", "tue", "thu"]));
    for (let i = 0; i < 5; i++) await tick();
    ok("week " + wi + " saved on Avi", h.saves[h.saves.length - 1] === "avi");
  }
  ok("AVI'S MONTH IS WHOLE: four weeks written", Plan.planFor({ weeks: h.server.avi.weeks }).done === true);
  ok("every week holds only his three days", h.server.avi.weeks.every((w) =>
    Intake.DAY_KEYS.filter((d) => Plan.dayIsWritten(w.days[d])).join(",") === "sun,tue,thu"));

  /* Then the studio starts by itself, from the server's copy. */
  for (let i = 0; i < 5; i++) await tick();
  ok("THE STUDIO STARTED BY ITSELF when Avi finished", h.page.cvBrain.pid === "studio" && h.pendingFetch.length === 1);
  h.answer(0, brainWeek(["sun", "mon", "tue", "wed", "thu"]));
  for (let i = 0; i < 5; i++) await tick();
  ok("the studio's week 1 is saved on the studio", h.saves[h.saves.length - 1] === "studio");
  ok("and Avi's month is left as it was", Plan.planFor({ weeks: h.server.avi.weeks }).done === true);

  /* He saves something on the studio himself while week 2 is with the brain. */
  h.server.studio = Object.assign({}, h.server.studio, { version: h.server.studio.version + 1 });
  h.answer(0, brainWeek(["sun", "mon", "tue", "wed", "thu"]));
  for (let i = 0; i < 8; i++) await tick();
  ok("A SAVE OF HIS OWN DOES NOT THROW THE PAID WEEK AWAY: week 2 is re-applied and saved",
    Plan.weekIsWritten(h.server.studio.weeks[1]) && !h.page.cvBrain.errors.studio);

  console.log("\nAll build-bound-to-client checks passed (" + passed + " assertions).");
})().catch(function (e) {
  console.error(e);
  process.exit(1);
});
