/**
 * ONE SCHEDULE TAB, FOUR WAYS TO DRAW A PLAN (owner, 2026-11-30).
 * Run: node scripts/schedule-tab.test.js
 *
 * His words, item by item:
 *   - the individual's and the gym client's schedule tab are ONE tab, in the gym card's design;
 *   - "Sessions a week" is required; "I have fixed training days" opens the weekdays, and only as
 *     many can be ticked as there are sessions;
 *   - "View rest days" plants rest days on the other days; unticked, the plan shows only the
 *     training days and rest is the athlete's own business;
 *   - "Pin the plan to a date" is the only way to get dates — and then every other day is rest;
 *   - recovery is ADDED on a day that is not a training day, never instead of a session;
 *   - the gym never has rest days or dates;
 *   - "Different times on different days" is gone;
 *   - older clients, the studio and the blank client are drawn exactly as before.
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const Pane = require("../admin-schedule-pane.js");
const SD = require("../lib/schedule-display.js");
const Store = require("../lib/client-program-store.js");
const Intake = require("../lib/client-intake.js");
const Plan = require("../lib/coach-week-fill-plan.js");
const Contract = require("../lib/coach-intake-sync-contract.js");
const GymBuild = require("../lib/gym-block-build.js");
const GymIntake = require("../lib/gym-intake.js");
const Display = require("../lib/pprog-display.js");

let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  passed += 1;
  console.log("ok —", name);
}
const text = (html) => String(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/* ── the tab ──────────────────────────────────────────────────────────────── */

const athleteHtml = Pane.html({ sessionsPerWeek: 3 }, { kind: "athlete", prefix: "a" });
const gymHtml = Pane.html({ sessionsPerWeek: 3 }, { kind: "gym", prefix: "g" });
ok("it opens on the gym card's own question", /How often, and in what shape\?/.test(athleteHtml));
ok("in the gym card's own classes", /class="chk-row"/.test(athleteHtml) && /class="sub-branch"/.test(athleteHtml) && /class="inline-num"/.test(athleteHtml));
ok("fixed days are a tick that opens the weekdays", /I have fixed training days/.test(athleteHtml) && /id="aFixedWrap" class="sub-branch" hidden/.test(athleteHtml));
ok("sixty minutes unless he changes it", /id="aMinutes" type="number" min="20" max="180" value="60"/.test(athleteHtml));
ok("the note under the length is gone", !/This decides how many exercises fit/.test(athleteHtml + gymHtml));
ok("\"Different times on different days\" is gone", !/Different times/.test(athleteHtml + gymHtml));
ok("the individual is offered rest days and a date", /View rest days/.test(athleteHtml) && /Pin the plan to a date/.test(athleteHtml));
ok("THE GYM IS NEVER OFFERED REST DAYS OR A DATE", !/View rest days/.test(gymHtml) && !/Pin the plan/.test(gymHtml));
ok("recovery is asked at the foot, for both", /Active recovery day\?/.test(athleteHtml) && /Active recovery day\?/.test(gymHtml));

const three = Pane.html({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"] }, { kind: "athlete", prefix: "a" });
const lockedDays = ["sun", "tue", "wed", "fri"].every((d) => new RegExp('id="aDay-' + d + '" type="checkbox" disabled').test(three));
ok("THREE SESSIONS, THREE TICKS: the other days lock once three are ticked", lockedDays);
ok("the ticked ones stay free to untick", /id="aDay-mon" type="checkbox" checked>/.test(three));
ok("a date needs fixed days first", /id="aPin" type="checkbox" disabled/.test(athleteHtml));
/* Its own row, outside the fixed-days box (owner, 2026-11-30), and waiting for fixed days. */
ok("VIEW REST DAYS STANDS OUTSIDE THE FIXED-DAYS BOX",
  three.indexOf('id="aRest"') > three.indexOf("</div>", three.indexOf('id="aFixedWrap"')));
ok("and waits for fixed days, like the date", /id="aRest" type="checkbox" disabled/.test(athleteHtml));

/* What a change erases — one copy of the rules, for both cards. */
function fakeDoc(values) {
  return { getElementById: (id) => (id in values ? values[id] : null) };
}
const el = (v, checked) => ({ value: v === undefined ? "" : v, checked: !!checked });
let doc = fakeDoc({
  aSessions: el("3"), aFixed: el("", false), aMinutes: el("60"), aDeload: el("", false), aArNo: el("", true), aArYes: el("", false),
});
let r = Pane.change(doc, "a", { sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], showRestDays: true, pinToDate: true, activeRecovery: "yes", activeRecoveryDays: ["wed"] }, "athlete", "aFixed", false);
ok("CLOSING FIXED DAYS ERASES the days, rest days, the date and recovery",
  r.state.trainingDays.length === 0 && !r.state.showRestDays && !r.state.pinToDate && r.state.activeRecovery === "no");
doc = fakeDoc({
  aSessions: el("3"), aFixed: el("", false), aMinutes: el("60"), aDeload: el("", false), aArNo: el("", false), aArYes: el("", true),
});
r = Pane.change(doc, "a", { sessionsPerWeek: 3 }, "athlete", "aArYes", false);
ok("YES TO RECOVERY OPENS THE POPUP and turns fixed days on", r.popup === true && r.state.fixedDays === true);
const pop = Pane.html({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], activeRecovery: "yes" }, { kind: "athlete", prefix: "a", popupOpen: true });
ok("in the popup, recovery can only go on a day that is not a training day",
  ["mon", "thu", "sat"].every((d) => new RegExp('id="aPopAr-' + d + '" type="checkbox" disabled').test(pop)) &&
  /id="aPopAr-wed" type="checkbox">/.test(pop));
ok("and it says recovery is on top of the sessions", /on top of the training days/.test(pop));
ok("TWO BOXES, NOT ONE LIST: training days and recovery days apart",
  (pop.match(/class="sched-box(?: is-recovery)?"/g) || []).length === 2 &&
    pop.indexOf("aPopDay-") < pop.indexOf("sched-box is-recovery") &&
    pop.indexOf("sched-box is-recovery") < pop.indexOf("aPopAr-"));
const norm = Pane.normalize({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], activeRecovery: "yes", activeRecoveryDays: ["thu", "wed"] }, "athlete");
ok("A RECOVERY DAY NEVER SITS ON A TRAINING DAY", norm.activeRecoveryDays.join(",") === "wed");
ok("and never takes a session's place: three sessions stay three", norm.sessionsPerWeek === 3 && norm.trainingDays.length === 3);

const gaps = Pane.problems({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon"] }, { kind: "athlete", tab: "Schedule" });
ok("what is missing is said with its tab", gaps.length === 1 && gaps[0].tab === "Schedule" && /pick exactly 3/.test(gaps[0].msg));
const popupHtml = Pane.gapsHtml([{ step: 2, tab: "Schedule", msg: "x" }], "close1");
ok("the end-of-card popup lists each gap as a button to its tab", /data-gapgo="2"/.test(popupHtml) && /class="gap-tab">Schedule/.test(popupHtml));

/* ── how each answer is drawn ─────────────────────────────────────────────── */

const sessionsD = SD.fromAthlete({ sessionsPerWeek: 3, fixedDays: false });
const daysD = SD.fromAthlete({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"] });
const restD = SD.fromAthlete({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], showRestDays: true });
const datedD = SD.fromAthlete({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], pinToDate: true });
ok("no fixed days → sessions", sessionsD.mode === "sessions" && sessionsD.sessions === 3);
ok("fixed days → days", daysD.mode === "days");
ok("fixed days + view rest days → days_rest", restD.mode === "days_rest");
ok("pinned to a date → dated", datedD.mode === "dated");
ok("AN OLDER CLIENT HAS NO DISPLAY and is drawn as before", SD.fromAthlete({ trainingDays: ["sun", "tue"] }) === null);
ok("the gym: sessions, or its own days — never rest, never dated",
  SD.fromGym({ sessionsPerWeek: 3, fixedDays: false }).mode === "sessions" &&
    SD.fromGym({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "wed", "fri"] }).mode === "days");

ok("sessions: three numbered columns, no dates", JSON.stringify(SD.calendarOpts({ display: sessionsD })) === JSON.stringify({ sessionColumns: 3, noDates: true }));
ok("days: only the training days, no dates", SD.calendarOpts({ display: daysD }).dayColumns.join(",") === "mon,thu,sat" && SD.calendarOpts({ display: daysD }).noDates === true);
ok("days with rest: all seven, no dates", SD.calendarOpts({ display: restD }).dayColumns.length === 7 && SD.calendarOpts({ display: restD }).noDates === true);
ok("dated: the classic calendar", JSON.stringify(SD.calendarOpts({ display: datedD })) === "{}");
ok("a programme with no display is untouched", JSON.stringify(SD.calendarOpts({})) === "{}");

const block = { blockStart: "2026-11-29", weeks: [{ days: { mon: { parts: [{ title: "A", lines: ["Squat"] }] } } }] };
const daysCal = text(Display.renderCalHtml(block, 0, "mon", Object.assign({ calMode: "block" }, SD.calendarOpts({ display: daysD }))));
ok("THE CALENDAR NAMES THE DAYS instead of dating them", /Mon Thu Sat/.test(daysCal) && !/Nov 29/.test(daysCal) && !/Today/.test(daysCal));
const sessCal = text(Display.renderCalHtml(block, 0, "sun", Object.assign({ calMode: "block" }, SD.calendarOpts({ display: sessionsD }))));
ok("and a sessions plan numbers them, with no dates either", /1 2 3/.test(sessCal) && !/Nov 29/.test(sessCal));
const oldCal = text(Display.renderCalHtml(block, 0, "sun", { calMode: "block" }));
ok("an older plan still shows its dates", /Nov 29/.test(oldCal) && /Today/.test(oldCal));

/* ── the month the store lays out ─────────────────────────────────────────── */

const shape = (d) => Intake.normalizeIntake(Object.assign({ clientName: "x" }, SD.intakeSchedule(d)));
const restMonth = [1, 2].map((i) => Store.emptyWeek(i, shape(restD)));
const daysMonth = [1, 2].map((i) => Store.emptyWeek(i, shape(daysD)));
ok("rest days shown: the other days carry the rest card", /REST DAY/.test(JSON.stringify(restMonth[0].days.sun)));
ok("REST DAYS NOT SHOWN: no rest card anywhere", !/REST DAY/.test(JSON.stringify(daysMonth)));

/* ── his button: show / hide rest days ────────────────────────────────────── */

const prog = { display: daysD, intake: shape(daysD), weeks: daysMonth.map((w) => JSON.parse(JSON.stringify(w))) };
prog.weeks[0].days.mon.parts = [{ title: "A", lines: ["Back squat 5x5"] }];
const shown = Store.restView(prog, true);
ok("SHOW plants the rest card on every non-training day", /REST DAY/.test(JSON.stringify(shown.weeks[0].days.sun)) && shown.display.mode === "days_rest");
ok("and leaves the session alone", /Back squat 5x5/.test(JSON.stringify(shown.weeks[0].days.mon)));
const hidden = Store.restView(Object.assign({}, prog, shown), false);
ok("HIDE takes the cards off again", !/REST DAY/.test(JSON.stringify(hidden.weeks)) && hidden.display.mode === "days");
ok("and still leaves the session alone", /Back squat 5x5/.test(JSON.stringify(hidden.weeks[0].days.mon)));
ok("a sessions plan has no weekday to put rest on", Store.restView({ display: sessionsD }, true) === null);
const admin = fs.readFileSync(path.join(root, "admin.html"), "utf8");
ok("the button sits beside צור לבנת המשך, only on a fixed-days plan",
  /צור לבנת המשך<\/button>' \+\s*\/\*[^*]*\*\/\s*restViewButtonHtml\(p\)/.test(admin) && /if \(!d \|\| \(d\.mode !== "days" && d\.mode !== "days_rest"\)\) return "";/.test(admin));

/* ── what the brain is told, and what the software keeps ──────────────────── */

const sessionsPacket = Contract.buildFixedIntakePrompt({ sessionsPerWeek: 3, fixedDays: false, activeRecoveryPref: "no" });
ok("a sessions plan is written in the first slots, in order", /SESSIONS PER WEEK: 3\. NO FIXED WEEKDAYS/.test(sessionsPacket) && /day slots Sun, Mon, Tue/.test(sessionsPacket));
ok("and the brain is told the plan has no dates — no mid-week rest in week 1", /THIS PLAN HAS NO DATES/.test(sessionsPacket));
const arPacket = Contract.buildFixedIntakePrompt({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], activeRecoveryPref: "yes", activeRecoveryDays: ["wed"], pinToDate: true });
ok("recovery is told as an addition, never a replacement", /IN ADDITION to the training sessions/.test(arPacket) && /NEVER replaces a training session/.test(arPacket));
ok("a dated plan keeps the date rules", !/THIS PLAN HAS NO DATES/.test(arPacket));

const brainWeek = { days: {}, overview: [] };
["sun", "mon", "tue", "wed", "thu", "fri", "sat"].forEach((d) => {
  brainWeek.days[d] = { parts: [{ title: "Part", lines: ["Row 2k"] }] };
});
const keptDays = Plan.enforceSchedule(brainWeek, SD.allowedFor({ display: daysD }));
ok("FIXED DAYS: a session anywhere else is emptied, not turned into rest",
  ["mon", "thu", "sat"].every((d) => Plan.dayIsWritten(keptDays.week.days[d])) &&
    keptDays.week.days.sun.parts.length === 0);
const keptRest = Plan.enforceSchedule(brainWeek, SD.allowedFor({ display: restD }));
ok("REST SHOWN: the other days become rest days", /REST DAY/.test(JSON.stringify(keptRest.week.days.sun)));
const keptSlots = Plan.enforceSchedule(brainWeek, SD.allowedFor({ display: sessionsD }));
ok("SESSIONS: exactly the first three slots", ["sun", "mon", "tue"].every((d) => Plan.dayIsWritten(keptSlots.week.days[d])) && !Plan.dayIsWritten(keptSlots.week.days.wed));
const withAr = Plan.enforceSchedule(brainWeek, SD.allowedFor({ display: SD.fromAthlete({ sessionsPerWeek: 3, fixedDays: true, trainingDays: ["mon", "thu", "sat"], activeRecoveryPref: "yes", activeRecoveryDays: ["wed"] }) }));
ok("THREE SESSIONS PLUS RECOVERY IS FOUR DAYS", ["mon", "wed", "thu", "sat"].every((d) => Plan.dayIsWritten(withAr.week.days[d])));

/* A STUDIO (or any plan sold as N sessions): the brain wrote Sun/Mon/Wed/Fri with REST DAY
   between them — the real answer of 2026-11-30 — and the software moves them into slots 1..4. */
const studioWeek = { days: {
  sun: { parts: [{ title: "S1", lines: ["a"] }] }, mon: { parts: [{ title: "S2", lines: ["b"] }] },
  tue: { parts: [{ title: "REST DAY", lines: ["Rest"] }] }, wed: { parts: [{ title: "S3", lines: ["c"] }] },
  thu: { parts: [{ title: "REST DAY", lines: ["Rest"] }] }, fri: { parts: [{ title: "S4", lines: ["d"] }] },
  sat: { parts: [{ title: "REST DAY", lines: ["Rest"] }] } },
  overview: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => ({ day: d, focus: d === "tue" || d === "thu" || d === "sat" ? "Rest" : "W" })) };
const compacted = Plan.enforceSchedule(studioWeek, { allowed: ["sun", "mon", "tue", "wed"], compact: true }).week;
ok("A STUDIO'S FOUR SESSIONS LAND IN SLOTS 1–4, in the brain's order",
  ["S1", "S2", "S3", "S4"].every((t, i) => compacted.days[["sun", "mon", "tue", "wed"][i]].parts[0].title === t));
ok("and no rest card is left anywhere", !/REST DAY/.test(JSON.stringify(compacted)));
const adminSrc = fs.readFileSync(path.join(root, "admin.html"), "utf8");
ok("the admin build compacts every session-count programme, studios included",
  /intake\.scheduleMode === "session_count" && sold >= 1 && sold <= 7\) \{\s*return \{ allowed: L\.plan\.DAY_KEYS\.slice\(0, sold\), restCards: false, compact: true \};/.test(adminSrc));

/* The gym: no weekday means the first slots, in the order the brain wrote them. */
const gw = { days: { mon: { parts: [{ title: "A", lines: ["Squat 3x8"] }] }, wed: { parts: [{ title: "B", lines: ["Row 3x8"] }] }, fri: { parts: [{ title: "C", lines: ["Press 3x8"] }] } } };
const gSessions = GymBuild.buildBlock(gw, { answers: { sessionsPerWeek: 3, fixedDays: false } });
ok("A GYM SESSIONS PLAN STANDS IN SLOTS 1–3", Object.keys(gSessions.block.weeks[0].days).filter((k) => gSessions.block.weeks[0].days[k].parts.length).join(",") === "sun,mon,tue");
ok("in the order the brain wrote them", /Squat/.test(JSON.stringify(gSessions.block.weeks[0].days.sun)) && /Press/.test(JSON.stringify(gSessions.block.weeks[0].days.tue)));
const gOld = GymBuild.buildBlock(gw, { answers: { sessionsPerWeek: 3, trainingDays: ["mon", "wed", "fri"] } });
ok("an older gym client is laid out exactly as before", Object.keys(gOld.block.weeks[0].days).filter((k) => gOld.block.weeks[0].days[k].parts.length).join(",") === "mon,wed,fri");
ok("the gym packet tells recovery as an addition too",
  /ON TOP of the 3 training sessions/.test(GymIntake.buildGymPacket({ sessionsPerWeek: 3, split: "full_body", fixedDays: true, trainingDays: ["mon", "wed", "fri"], activeRecovery: "yes", activeRecoveryDays: ["sat"] })));

/* ── every questionnaire: free tabs, one popup at the end ─────────────────── */

const fixed = fs.readFileSync(path.join(root, "admin-fixed-intake.js"), "utf8");
const gymJs = fs.readFileSync(path.join(root, "admin-gym-intake.js"), "utf8");
ok("the individual's card: no tab is dead", !/i > reached \? " disabled"/.test(fixed));
ok("the gym card: no tab is dead", gymJs.indexOf('(i > reached ? " disabled" : "")') < 0);
ok("the studio card ends on the same popup", /intakeGapsPopup\(intakeGapRows\(problems\)\)/.test(admin));
ok("all three use the one popup", /SchedulePane\.gapsHtml\(/.test(fixed) && /SchedulePane\.gapsHtml\(/.test(gymJs) && /SchedulePane\.gapsHtml\(/.test(admin));
ok("Recovery is not a tab of its own any more", /return k !== "recovery";/.test(fixed));

/* ── the client's own page reads the same display ─────────────────────────── */

const client = fs.readFileSync(path.join(root, "client.html"), "utf8");
const payload = fs.readFileSync(path.join(root, "lib", "client-view-payload.js"), "utf8");
ok("the client's page loads the same rules", /<script src="lib\/schedule-display\.js"><\/script>/.test(client) && /dayColumns: displayOpts\(\)\.dayColumns/.test(client));
ok("the display reaches it — never the intake", /if \(program\.display\) out\.display = program\.display;/.test(payload));

console.log("\nAll schedule-tab checks passed (" + passed + " assertions).");
