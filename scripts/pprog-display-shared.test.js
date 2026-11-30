/**
 * Shared brick display (admin + app) — T1/T2 Budget 2026-08-13.
 * Run: node scripts/pprog-display-shared.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const PprogDisplay = require("../lib/pprog-display.js");
const NormalizePprogBlock = require("../lib/normalize-pprog-block.js");

const root = path.join(__dirname, "..");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const admin = fs.readFileSync(path.join(root, "admin.html"), "utf8");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

ok("lib exports renderBrickView", typeof PprogDisplay.renderBrickView === "function");
ok("lib exports renderCalHtml", typeof PprogDisplay.renderCalHtml === "function");
ok("lib exports renderDayCardHtml", typeof PprogDisplay.renderDayCardHtml === "function");
ok("lib exports renderDayPartsHtml", typeof PprogDisplay.renderDayPartsHtml === "function");

const raw = {
  summaryLine: "Test brick",
  weeks: [
    {
      weekIndex: 1,
      phase: "build",
      theme: "Squat",
      overview: [
        { day: "sun", focus: "Rest" },
        { day: "mon", focus: "Squat" },
      ],
      days: {
        sun: { parts: [{ title: "REST DAY", lines: ["Rest"] }] },
        mon: {
          parts: [
            {
              title: "Strength",
              lines: ["Intent: squat pattern", "5x5 Back Squat:", "5 x 80kg"],
            },
          ],
        },
      },
    },
  ],
};
/* Four weeks, because that is what a brick is. The fixture used to hand normalize ONE week
   and assert it came back with five — the padding that invented an empty deload week for an
   athlete who never asked for one (POL-032, owner 2026-09-22). */
const raw4 = Object.assign({}, raw, {
  weeks: [1, 2, 3, 4].map(function (i) {
    return Object.assign({}, raw.weeks[0], { weekIndex: i });
  }),
});
const block = NormalizePprogBlock.normalize(raw4, raw4);
ok("normalize fills blockStart", /^\d{4}-\d{2}-\d{2}$/.test(block.blockStart));
ok("normalize keeps the four weeks it was given", block.weeks.length === 4);
ok("and invents no deload", !block.weeks.some(function (w) { return w.phase === "deload"; }));

const cal = PprogDisplay.renderCalHtml(block, 0, "mon", {
  calMode: "month",
  readOnly: true,
  hooks: { setDay: "adminPprogSetDay", shift: "adminPprogCalShift", toggleMode: "adminPprogToggleCalMode", jumpToday: "adminPprogJumpToday" },
});
ok("cal is a four-week brick", /pprog-cal-month-grid/.test(cal) && /W1/.test(cal) && /W4/.test(cal) && !/W5/.test(cal));
ok("cal has rest + training cells", /pprog-cal-cell/.test(cal));
ok("cal does not call personal-coach", !/personal-coach|generate_block|week_detail|revise_/.test(cal));

const week = block.weeks[0];
const card = PprogDisplay.renderDayCardHtml(block, week, 0, "mon", {
  readOnly: true,
  showFooter: false,
  israelTodayIso: block.blockStart,
});
ok("day card uses pprog-day-card", /pprog-day-card/.test(card));
ok("day card has format line", /pprog-part-format/.test(card) || /5x5|Back Squat/.test(card));
ok("read-only hides Done button", !/openPprogFinishFeedback/.test(card));
ok("read-only hides day chat footer", !/pprog-session-box/.test(card));

const restCard = PprogDisplay.renderDayCardHtml(block, week, 0, "sun", {
  readOnly: true,
  showFooter: false,
  israelTodayIso: block.blockStart,
});
ok("rest day title", /REST DAY/.test(restCard));

const brick = PprogDisplay.renderBrickView({
  block: block,
  activeWeekIndex: 0,
  activeDay: "mon",
  calMode: "month",
  readOnly: true,
  showFooter: false,
});
ok("brick view combines cal + card", /pprog-cal/.test(brick) && /pprog-day-card/.test(brick));

/* 24.2: the in-app coach was deleted from index.html, so the app no longer loads the shared
   display at all. The admin and client.html still do, and are checked here. */
ok("the public app no longer loads the coach display", !/pprog-display\.js/.test(index) && !/PprogDisplay\./.test(index));
ok("admin loads pprog-display.js", /pprog-display\.js/.test(admin));
ok("admin uses renderBrickView", /PprogDisplay\.renderBrickView/.test(admin));
ok("admin normalizes on load", /NormalizePprogBlock\.normalize/.test(admin));
/* 24.1 (owner, 2026-11-29): the public app never talks to the admin. The in-app coach that
   pushed snapshots and pulled admin edits has been off since 21.7; in 24.1 its doors were
   shut and their helpers removed. Inverted rather than deleted, so re-opening a door fails
   the suite and says why. */
ok("T3 retired: the snapshot sender is gone with the coach (24.2)", !/function pushAdminSnapshot\(/.test(index));
ok("T3 retired: no snapshot URL in the app", !/function pprogAdminSnapshotUrl/.test(index));
ok("T4 pendingAdminDayEdit wired in the admin", /pendingAdminDayEdit/.test(admin) && !/adminPprogReviseDay/.test(admin));
ok("admin local day edit UI", /allowEdit:\s*true/.test(admin) && /adminPprogStartEdit/.test(admin) && /pprog-edit-btn/.test(admin));
ok("admin save day hook no LLM", /function adminPprogEditSave/.test(admin) && /admin_save_day/.test(admin) && !/generate_week_detail|revise_day/.test(admin.slice(admin.indexOf("function adminPprogEditSave"), admin.indexOf("function changeBlockMonth"))));
ok("pending parts copy has a space after Session pending", /Session pending\.<\/strong> Overview/.test(fs.readFileSync(path.join(root, "lib", "pprog-display.js"), "utf8")));
ok("edit pencil only when allowEdit", /pprog-edit-btn/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { allowEdit: true, readOnly: true, showFooter: false, israelTodayIso: block.blockStart })) && !/pprog-edit-btn/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { readOnly: true, showFooter: false })));
/* This assertion used to say "no pencil on rest day" — it pinned exactly the bug the
 * owner reported: a rest day could not be edited, so it could not be turned into a
 * session. 21.7 reverses it. Inverted rather than deleted, so re-locking rest days
 * fails the suite and says why. */
ok("pencil IS shown on a rest day (21.7)", /pprog-edit-btn/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "sun", { allowEdit: true, readOnly: true, showFooter: false, israelTodayIso: block.blockStart })));
ok("no pencil on past day", !/pprog-edit-btn/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { allowEdit: true, readOnly: true, showFooter: false, israelTodayIso: NormalizePprogBlock.addDaysIso(block.blockStart, 3) })));
ok("edit mode has Note and Work line chips", /＋ Note/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { allowEdit: true, editing: true, editDraft: { rest: false, parts: [{ title: "Part A", notes: [""], format: "", work: [""] }] }, readOnly: true, showFooter: false, israelTodayIso: block.blockStart })) && /＋ Work line/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { allowEdit: true, editing: true, editDraft: { rest: false, parts: [{ title: "Part A", notes: [""], format: "", work: [""] }] }, readOnly: true, showFooter: false, israelTodayIso: block.blockStart })));
ok("coach updated banner", /pprog-coach-updated-banner/.test(PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", { readOnly: true, showFooter: false, israelTodayIso: block.blockStart })) === false);
ok("coach updated banner when notice set", /המאמן עדכן את האימון/.test(PprogDisplay.renderDayCardHtml(block, Object.assign({}, block.weeks[0], { days: Object.assign({}, block.weeks[0].days, { mon: Object.assign({}, block.weeks[0].days.mon, { coachUpdatedNotice: "המאמן עדכן את האימון" }) }) }), 0, "mon", { readOnly: true, showFooter: false, israelTodayIso: block.blockStart })));
ok("default cal has no admin done dots", !/pprog-done-dot/.test(PprogDisplay.renderCalHtml(block, 0, "mon", { calMode: "month" })));

/* --- one icon, one share format, one flag with two directions ------- */

ok("the WhatsApp mark lives in the library", typeof PprogDisplay.waIconSvg === "function" && PprogDisplay.waIconSvg().indexOf("<svg") === 0);
ok("so does the shared-day message", typeof PprogDisplay.dayShareText === "function");

const shareBlock = {
  blockStart: "2026-08-30",
  weeks: [
    {
      weekIndex: 1,
      overview: [{ day: "mon", focus: "Strength" }],
      days: { mon: { parts: [{ title: "Part A", lines: ["Every 2:00 x 5", "1 Clean"] }] } },
    },
  ],
};
const shared = PprogDisplay.dayShareText(shareBlock, 0, "mon", { title: "DUCK-WOD", footer: "Train with DUCK-WOD" });
ok("the message names the day", /Mon . 31 August/.test(shared));
ok("it carries the focus", /Strength/.test(shared));
/* THE RULE CHANGED (owner, 2026-09-09). A part is headed by its POSITION and then
   its own name — "Part A" was a prefix nobody could rename away, so it is gone from
   the heading everywhere the day is drawn or shared. An unnamed part is just its
   number; a named one is "1 — Back Squat". */
ok("an unnamed part is shared as its number", /(^|\n)1(\s|$)/.test(shared));
ok("and the words Part A are gone from it", shared.indexOf("Part A") < 0);
const named = PprogDisplay.dayShareText(
  {
    blockStart: shareBlock.blockStart,
    weeks: [
      {
        weekIndex: 1,
        overview: [{ day: "mon", focus: "Strength" }],
        days: { mon: { parts: [{ title: "Part A — Back Squat", lines: ["5x5"] }] } },
      },
    ],
  },
  0,
  "mon",
  {}
);
ok("a named part is shared by its name, numbered", /1 — Back Squat/.test(named));
ok("without the prefix the coach's brain wrote into it", named.indexOf("Part A") < 0);
ok("work lines are bulleted", /. 1 Clean/.test(shared));
ok("a day with nothing in it shares nothing", PprogDisplay.dayShareText(shareBlock, 0, "tue", {}).indexOf("Part") < 0);

/* The flag field is the page's choice: the owner watches the client's edits, the
   client watches the coach's. Same renderer, two directions. */
const coachSide = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true,
  dayModifiedField: "coachModified",
  dayModifiedLabel: "COACH UPDATED",
});
ok("no flag when the field is not set", coachSide.indexOf("COACH UPDATED") < 0);

const flaggedBlock = JSON.parse(JSON.stringify(shareBlock));
flaggedBlock.weeks[0].days.mon.coachModified = true;
const flagged = PprogDisplay.renderDayCardHtml(flaggedBlock, flaggedBlock.weeks[0], 0, "mon", {
  allowEdit: true,
  dayModifiedField: "coachModified",
  dayModifiedLabel: "COACH UPDATED",
});
ok("the named field raises the flag", flagged.indexOf("COACH UPDATED") >= 0);

/* A page can put its own control beside the date, but only while editing. */
const withAction = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true,
  editing: true,
  editDraft: { wi: 0, day: "mon", parts: [] },
  editHeaderActionsHtml: '<button class="rest-inline">Rest day</button>',
});
ok("the header slot renders while editing", withAction.indexOf("rest-inline") >= 0);
const noAction = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true,
  editHeaderActionsHtml: '<button class="rest-inline">Rest day</button>',
});
ok("and not when the day is merely being read", noAction.indexOf("rest-inline") < 0);

/* Sharing on an editable surface is an explicit opt-in, never a widened condition. */
const noShare = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true,
});
ok("an editable card has no share button by default", noShare.indexOf("pprog-share-wa") < 0);
const withShare = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true, showShare: true,
});
ok("showShare turns it on", withShare.indexOf("pprog-share-wa") >= 0);
const editingShare = PprogDisplay.renderDayCardHtml(shareBlock, shareBlock.weeks[0], 0, "mon", {
  allowEdit: true, showShare: true,
  editing: true, editDraft: { wi: 0, day: "mon", parts: [] },
});
ok("it steps out of the way while editing", editingShare.indexOf("pprog-share-wa") < 0);


/* --- what counts as "typed" ----------------------------------------
 * A session whose TITLE the coach wrote — "Strength — heavy singles" — was refused with
 * "nothing typed", because only lines were counted. He had typed; we were not looking
 * there (owner, 2026-09-02). A generated heading is still not content.
 */
const titleOnly = { day: "sun", parts: [{ title: "Strength — heavy singles", notes: [""], format: "", work: [""] }] };
const headingOnly = { day: "sun", parts: [{ title: "Part A", notes: [""], format: "", work: [""] }] };
const withWork = { day: "sun", parts: [{ title: "Part A", notes: [""], format: "", work: ["5x5 back squat"] }] };
ok("a written title is content", PprogDisplay.draftHasContent(titleOnly) === true);
ok("a generated heading is not", PprogDisplay.draftHasContent(headingOnly) === false);
ok("and lines still count", PprogDisplay.draftHasContent(withWork) === true);


/* --- a programme is months, not one five-week brick --------------------
 * The ceiling was written as the number 5, from when a brick always was five weeks. On
 * an eight-week programme it clamped the active week to five and dropped every selected
 * day past it from the side-by-side strip (owner, 2026-09-03).
 */
function wkFull() {
  const w = { weekIndex: 1, phase: "build", overview: [], days: {} };
  ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].forEach(function (k) {
    w.days[k] = { parts: [{ title: "Part A", lines: ["work"] }] };
  });
  return w;
}
const longBlock = { blockStart: "2026-08-30", weeks: Array.from({ length: 8 }, wkFull) };
const deepCards = PprogDisplay.renderBrickView({
  block: longBlock,
  activeWeekIndex: 6,
  activeDay: "sun",
  weekRows: 8,
  calMode: "block",
  selectedDays: [{ wi: 5, day: "sun" }, { wi: 6, day: "mon" }],
});
ok("days in week 6 and 7 still render side by side", (deepCards.match(/pprog-day-card/g) || []).length === 2);
ok("and the second block is what is shown", /Block 2/.test(deepCards));


/* --- Hebrew reads right to left, English is untouched (owner, 2026-09-05) --
 * He types "פולי עליון 3X15" and the card showed "3X15פולי עליון". Each line now
 * carries dir="auto", which reads that line's FIRST STRONG letter and nothing else:
 * a line starting in English is laid out exactly as it was, and one starting in
 * Hebrew reads right to left. His rule: if it changes English, English wins.
 * ------------------------------------------------------------------------- */

const bidi = PprogDisplay.renderDayPartsHtml([
  { id: "p", title: "Part A", lines: ["12 min EMOM", "פולי עליון 3X15", "10 push-ups"] },
]);
ok("every work line decides its own direction", (bidi.match(/<li dir="auto">/g) || []).length >= 2);
ok("the Hebrew line is there whole", bidi.indexOf("פולי עליון 3X15") >= 0);
ok("and so is the English one", bidi.indexOf("10 push-ups") >= 0);
ok("nothing was forced to RTL", bidi.indexOf('dir="rtl"') < 0);

const src = fs.readFileSync(path.join(__dirname, "..", "lib", "pprog-display.js"), "utf8");
ok("notes decide too", /class="pprog-part-note" dir="auto"/.test(src));
ok("so does a format line", /class="pprog-part-format" dir="auto"/.test(src));
/* The heading is now two elements — a number that leads in the page's direction and
   the name, which still decides its own (owner, 2026-09-09). */
ok("and the part's name", /class="pprog-part-name" dir="auto"/.test(src));
ok("with its number beside it, not inside the text", /class="pprog-part-n" aria-hidden="true"/.test(src));
/* Checked on what is DRAWN rather than on the source line: the work row now also
   carries a number and a colour pencil, so the two tags are no longer neighbours. */
const bidiEditor = PprogDisplay.renderDayCardHtml(block, block.weeks[0], 0, "mon", {
  allowEdit: true, editing: true, readOnly: true, showFooter: false, israelTodayIso: block.blockStart,
  editDraft: { wi: 0, day: "mon", parts: [{ title: "Part A", notes: ["הערה"], format: "", work: ["יד קדמית 3X15"] }] },
});
ok("the fields he types into as well", /class="pprog-edit-note pprog-part-note" dir="auto"/.test(src) && /class="pprog-edit-work-row">(?:<span[^>]*>[^<]*<\/span>)?<input type="text" dir="auto"/.test(bidiEditor));

/* --- a note can be removed (owner, 2026-09-05) ---------------------------- */

ok("a note is rendered in a row with a remove button", /pprog-edit-note-row[\s\S]{0,1200}pprog-edit-del-line/.test(src));
ok("which calls a hook of its own", /var removeNoteFn = hook\(opts, "editRemoveNote", "adminPprogEditRemoveNote"\);/.test(src));

/* --- a day can be given a name --------------------------------------------- */

ok("a named day shows the name", /var dayTitle = String\(\(dayData && dayData\.title\) \|\| ""\)\.trim\(\);/.test(src));
ok("with the automatic label kept beside it", /class="pprog-day-when"/.test(src));
ok("and the heading becomes a field only where the page allows it", /opts\.allowTitleEdit === true/.test(src));


/* --- a note he wrote stays a note (owner, 2026-09-05) ---------------------
 * Lines are stored flat, so their shape is worked out again when they are drawn — by
 * rules that are English ("note:", "cue:", "rest between sets"). A note in Hebrew
 * matched none of them and came back as a work line the moment it was saved. A part
 * now remembers how many of its leading lines he wrote as notes.
 * ------------------------------------------------------------------------- */

const hebPart = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [{ title: "Part B", notes: ["בדיקה בדיקה"], format: "", work: ["לבחור 3 תרגילים", "bench press 3 X15"] }],
});
ok("the note is still the first line stored", hebPart[0].lines[0] === "בדיקה בדיקה");
ok("and the part records how many notes it has", hebPart[0].noteLines === 1);
const hebHtml = PprogDisplay.renderDayPartsHtml(hebPart);
ok("so it is drawn as a note", hebHtml.indexOf('class="pprog-part-note" dir="auto">בדיקה בדיקה') >= 0);
ok("and never as a work line", hebHtml.indexOf('<li dir="auto">בדיקה בדיקה') < 0);

/* English must be exactly as it was — his rule. */
const engPart = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [{ title: "Part A", notes: ["12 min duration / strength priority"], format: "EMOM 12", work: ["3 back squats"] }],
});
const engHtml = PprogDisplay.renderDayPartsHtml(engPart);
ok("an English note is still a note", engHtml.indexOf("12 min duration / strength priority") >= 0 && engHtml.indexOf("pprog-part-note") >= 0);
ok("the format is still the format", engHtml.indexOf("pprog-part-format") >= 0 && engHtml.indexOf("EMOM 12") >= 0);

/* A part written before today carries no count and must classify as it always did. */
const legacy = PprogDisplay.renderDayPartsHtml([
  { id: "x", title: "Part A", lines: ["Note: keep it light", "EMOM 12", "3 back squats"] },
]);
ok("a part with no count is read the old way", legacy.indexOf("pprog-part-note") >= 0 && legacy.indexOf("Note: keep it light") >= 0);

/* Two notes, and one of them Hebrew. */
const twoNotes = PprogDisplay.partsFromDraft({
  day: "mon",
  parts: [{ title: "Part C", notes: ["Cue: brace", "שים לב לגב"], format: "", work: ["5x5"] }],
});
ok("both are kept", twoNotes[0].noteLines === 2);
const twoHtml = PprogDisplay.renderDayPartsHtml(twoNotes);
ok("and both are drawn as notes", (twoHtml.match(/pprog-part-note/g) || []).length >= 2);
ok("the work line is still work", twoHtml.indexOf("<li dir=\"auto\">5x5</li>") >= 0);


/* --- the count is always beside the pencil (owner, 2026-09-05) ------------ */

const untouchedBlock = {
  blockStart: "2026-09-06",
  weeks: [
    {
      weekIndex: 1,
      days: { sun: { parts: [] }, mon: { parts: [] }, tue: { parts: [] }, wed: { parts: [] }, thu: { parts: [] }, fri: { parts: [] }, sat: { parts: [] } },
      overview: [],
    },
  ],
};
const editableDay = PprogDisplay.renderBrickView({
  block: untouchedBlock, activeWi: 0, activeDay: "sun", calMode: "week", allowEdit: true, showFooter: false,
});
ok("a day he has never touched still shows the count", editableDay.indexOf("pprog-day-when") >= 0);
/* And it keeps its heading: the note beside the pencil repeats the label, it does not
   take its place — an unnamed day was left with a yellow note and no title at all
   (owner, 2026-09-05). */
ok("and keeps the automatic heading too", /class="source-name">[^<]+/.test(editableDay));
ok("both say the same thing", (editableDay.match(/Sun · 6 September/g) || []).length >= 2);
const readOnlyDay = PprogDisplay.renderBrickView({
  block: untouchedBlock, activeWi: 0, activeDay: "sun", calMode: "week", allowEdit: false, showFooter: false,
});
ok("where there is no pencil it stays the heading instead", readOnlyDay.indexOf("pprog-day-when") < 0);
ok("so a read-only day never loses its name", /class="source-name">[^<]+/.test(readOnlyDay));
ok("it is light yellow and italic", /\.pprog-day-when\{[^}]*color:#F5D97A;font-style:italic/.test(admin));

/* --- a part written here remembers its own SHAPE (owner, 2026-09-05) ------- */

/* The classifier guesses by English words — "note:", "AMRAP", "3 rounds". A session
   written in Hebrew has none of them, so the guess moved his lines between the boxes
   every time the card was drawn: he edited a work line on production and it came back
   as a note, or appeared not to have been saved at all.
   A part saved from the editor now records how many leading lines are notes and
   whether the next one is the format line, and that is READ rather than guessed. */

const shaped = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [{ title: "Part C", notes: ["הערה"], format: "AMRAP 12", work: ["10 מתח", "15 שכיבות"] }],
});
ok("the shape is written down with the lines", shaped[0].noteLines === 1 && shaped[0].formatLine === 1);
ok("in the order the card reads them back", shaped[0].lines.join("|") === "הערה|AMRAP 12|10 מתח|15 שכיבות");

const readBack = PprogDisplay.draftFromDayData({ parts: shaped }, false)[0];
ok("the note comes back a note", readBack.notes.join("|") === "הערה");
ok("the format line comes back the format line", readBack.format === "AMRAP 12");
ok("and both work lines come back work", readBack.work.join("|") === "10 מתח|15 שכיבות");

/* The exact shape that used to break: a work line sitting before a line that contains
   a word the guesser knows. */
const trap = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [{ title: "Part C", notes: [], format: "", work: ["10 מתח", "AMRAP 12", "שונה"] }],
});
const trapBack = PprogDisplay.draftFromDayData({ parts: trap }, false)[0];
ok("a work line that merely mentions AMRAP stays a work line", trapBack.work.join("|") === "10 מתח|AMRAP 12|שונה");
ok("and nothing is pulled out as a note", trapBack.notes.length === 0 && trapBack.format === "");

/* Nothing older changes: a part with no shape on file is classified exactly as before. */
const legacyShape = PprogDisplay.classifyPartLines(["Note: keep the chest up", "AMRAP 12", "10 pull-ups"]);
ok("a part with no shape on file is still guessed", legacyShape.notes.length === 1 && legacyShape.format === "AMRAP 12" && legacyShape.work.length === 1);
const halfLegacy = PprogDisplay.classifyPartLines(["הערה", "AMRAP 12", "10 מתח"], 1);
ok("and one that knows only its notes keeps that much", halfLegacy.notes.join("|") === "הערה" && halfLegacy.format === "AMRAP 12");

/* The shape crosses to the client and back, or their copy is read differently. */
const Payload = require("../lib/client-view-payload.js");
ok("the shape is a field the client may carry", Payload.PART_FIELDS.indexOf("formatLine") >= 0);
const sentShape = Payload.programForClient({
  weeks: [{ weekIndex: 1, days: { sun: { parts: shaped } } }],
  approvedThroughWeek: 1,
}).weeks[0].days.sun.parts[0];
ok("and it arrives with it", sentShape.formatLine === 1 && sentShape.noteLines === 1);

/* --- the numbers stand in a column on a phone (owner, 2026-09-05) --------- */

/* On an iPhone the circle drifted into the middle of a Hebrew line, in a different
   place on every line. The row is laid out left-to-right on a phone so the circles line
   up down the left edge; the text keeps its own direction inside its own box, so a
   Hebrew line still reads right-to-left and an English one is untouched. */
const numberedHtml = PprogDisplay.renderDayPartsHtml(
  [{ id: "n", title: "Part A", lines: ["פולי עליון 3X15", "חתירה במכונה 2X12"], numbered: true }],
  null,
  {}
);
ok("a numbered line puts its text in a box of its own", /<span class="pprog-li-text" dir="auto">/.test(numberedHtml));
ok("carrying the same dir=auto the line had", (numberedHtml.match(/dir="auto"/g) || []).length >= 4);

const plainHtml = PprogDisplay.renderDayPartsHtml(
  [{ id: "p", title: "Part A", lines: ["5x5", "10 pull-ups"] }],
  null,
  {}
);
/* Nothing changes for a line with no number — same one text node it always was. */
ok("a line with no number is untouched", plainHtml.indexOf('<li dir="auto">5x5</li>') >= 0);
ok("and has no text box at all", plainHtml.indexOf("pprog-li-text") < 0);

const sharedCss = fs.readFileSync(path.join(__dirname, "..", "styles", "pprog-display.css"), "utf8");
ok("the column is a PHONE rule and nothing else", /@media \(max-width:719px\)\{[\s\S]*?li\.pprog-li-numbered\{[^}]*direction:ltr/.test(sharedCss));
ok("the text keeps its own box on the row", /li\.pprog-li-numbered \.pprog-li-text\{flex:1/.test(sharedCss));

/* --- a part he NAMED is a part (owner, 2026-09-08) ------------------------ */

/* "Full session details still loading…" belongs to a day the coach's brain has planned
   but not yet filled. His own day — headings typed, lines still to come — was being
   drawn as that, which read as if his work had been lost. */
function dayWith(parts, focus) {
  return {
    weekIndex: 1,
    days: { sun: { parts: parts }, mon: { parts: [] }, tue: { parts: [] }, wed: { parts: [] }, thu: { parts: [] }, fri: { parts: [] }, sat: { parts: [] } },
    overview: [{ day: "sun", focus: focus }],
  };
}
function cardFor(week) {
  return PprogDisplay.renderBrickView({
    block: { blockStart: "2026-09-06", weeks: [week] },
    activeWi: 0, activeDay: "sun", calMode: "week", allowEdit: true, showFooter: false,
  });
}

const namedOnly = cardFor(dayWith([{ id: "a", title: "Part A — גב", lines: [] }], "Part A — גב"));
ok("a part he named is not replaced by a loading message", /still loading/.test(namedOnly) === false);
ok("and his own heading is what he sees", namedOnly.indexOf("גב") >= 0);

const brainPlanned = cardFor(dayWith([], "Engine"));
ok("a day planned and not yet filled still says so", /still loading/.test(brainPlanned));
const emptyBox = cardFor(dayWith([{ id: "a", title: "Part A", lines: [] }], "Engine"));
ok("and so does one holding nothing but the empty box the editor opens with", /still loading/.test(emptyBox));

/* That empty box is no longer SAVED either: it used to be written in front of whatever
   was pasted underneath, and the day's focus line was then taken from it. */
const savedParts = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [
    { title: "Part A", notes: [""], format: "", work: [""] },
    { title: "Part A", notes: ["הערה"], format: "", work: ["10 מתח"] },
  ],
});
ok("an untouched default part is not saved", savedParts.length === 1);
ok("and what he wrote is", savedParts[0].lines.join("|") === "הערה|10 מתח");
const namedEmpty = PprogDisplay.partsFromDraft({
  day: "sun",
  parts: [{ title: "Part A — גב", notes: [], format: "", work: [""] }],
});
ok("a part he named is saved even with nothing under it yet", namedEmpty.length === 1 && namedEmpty[0].title === "Part A — גב");

console.log("All shared pprog-display checks passed.");

/* --- the Hebrew switch has to work where it is actually used ---------------
 * `root` belongs to the UMD wrapper, not to the factory, so the lookup for the
 * dictionary failed silently. In Node a require() rescued it and every test passed; in a
 * browser there is no require, so nothing happened at all and the owner watched a switch
 * that did nothing through a hard refresh (owner, 2026-09-20).
 * ------------------------------------------------------------------------- */
{
  const vm = require("vm");
  const box = {};
  box.self = box;
  vm.createContext(box);
  for (const f of ["lib/movement-he.js", "lib/pprog-display.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), box, { filename: f });
  }
  ok("both libraries load the way a browser loads them",
    typeof box.MovementHe === "object" && typeof box.PprogDisplay === "object");
  const day = { parts: [{ title: "X", noteLines: 1, formatLine: 1,
    lines: ["a note", "AMRAP in 12 minutes:", "10 Pullup"] }] };
  box.PprogDisplay.setLanguage("he");
  const he = String(box.PprogDisplay.renderDayPartsHtml(day.parts, day, {}));
  ok("A WORK LINE TURNS OVER IN THE BROWSER", /10 מתח/.test(he) && !/10 Pullup/.test(he));
  ok("and so does the format line", /12 דקות - מקסימום עבודה/.test(he));
  ok("the note is left as the coach wrote it", /a note/.test(he));
  /* A heading left in English over a Hebrew session was the one thing that still looked
     half-done (owner, 2026-09-20). */
  const named = { parts: [{ title: "Back Squat Heavy Volume", noteLines: 0, formatLine: 0,
    lines: ["10 Pullup"] }] };
  const titled = String(box.PprogDisplay.renderDayPartsHtml(named.parts, named, {}));
  ok("AND THE PART'S NAME TURNS OVER TOO", /סקוואט אחורי נפח כבד/.test(titled));
  ok("with no English left in it", !/Back Squat|Heavy Volume/.test(titled));
  box.PprogDisplay.setLanguage("en");
  const en = String(box.PprogDisplay.renderDayPartsHtml(day.parts, day, {}));
  ok("and English comes back exactly", /10 Pullup/.test(en) && /AMRAP in 12 minutes:/.test(en));
}
