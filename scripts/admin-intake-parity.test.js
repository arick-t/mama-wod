/**
 * Admin intake parity + sync contract (HARD).
 * Run: node scripts/admin-intake-parity.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const CoachIntakeSync = require("../lib/coach-intake-sync-contract");
const JoinMail = require("../lib/admin-intake-complete-mail");

const root = path.join(__dirname, "..");
const adminHtml = fs.readFileSync(path.join(root, "admin.html"), "utf8");
const handoff = fs.readFileSync(path.join(root, "scripts/lib/admin/admin-handoff.js"), "utf8");
const snap = fs.readFileSync(path.join(root, "scripts/lib/admin/admin-snapshot.js"), "utf8");
const fixedJs = fs.readFileSync(path.join(root, "admin-fixed-intake.js"), "utf8");
const claimHtml = fs.readFileSync(path.join(root, "claim.html"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

const sample = {
  displayName: "Ariel",
  gender: "male",
  preferredLanguage: "en",
  age: "34",
  bodyweight: "82",
  experience: "4 years CF",
  trainingLocations: { functional_gym: true },
  trainingSetup: "Well-equipped functional training gym",
  trainingDays: ["sun", "mon", "wed", "fri"],
  scheduleNotes: "sessions ~60 min",
  activeRecoveryPref: "no",
  lifts: { back_squat: "120", deadlift: "140", clean_jerk: "", snatch: "", run_2000: "8.5" },
  skills: { pullups: true, toes_to_bar: true },
  sessionLimits: "Max 55 min",
  injuries: "No injuries",
  goals: "Engine + strength",
  intakeComplete: true,
};

const packet = CoachIntakeSync.buildFixedIntakePrompt(sample);
ok("packet starts FIXED INTAKE COMPLETE", /^FIXED INTAKE COMPLETE/i.test(packet));
/* --- four weeks, and the deload is a fact we hand over ------------------
 * Settled by the owner on 2026-09-02 and written into the coach's layers: a brick is a
 * MONTH. The deload runs on an absolute week counter across months, so it can land on
 * week 2 of one block and week 4 of the next — which means the coach must be TOLD where
 * it is. "A deload week is given to you. Never choose one yourself."
 */
ok("the packet asks for four weeks", /build a full 4-week training brick/.test(packet));
ok("and says exactly four", /exactly 4 weeks/.test(packet));
ok("nothing asks for a fifth week any more", !/5-week|exactly 5 weeks|Week 5/.test(packet));
const wk4 = CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { blockStartWeek: 1, deloadEveryWeeks: 4 }));
ok("the deload is stated as a position", /^DELOAD: week 4 of this 4-week block/m.test(wk4));
ok("and the coach is told not to move it", /Do NOT choose a different one, and do NOT add a fifth week/.test(wk4));
const wk2 = CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { blockStartWeek: 3, deloadEveryWeeks: 4 }));
ok("a block that starts mid-cadence carries the deload where it really lands", /^DELOAD: week 2 of/m.test(wk2));
const none = CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { blockStartWeek: 1, deloadEveryWeeks: 6 }));
ok("a block with no deload in it says so", /^DELOAD: no deload week falls inside this block/m.test(none));
ok("block 1 of a monthly cadence deloads in week 4", CoachIntakeSync.deloadWeekIndexForBlock(1, 4) === 4);
ok("so does block 2, counted absolutely", CoachIntakeSync.deloadWeekIndexForBlock(5, 4) === 4);
ok("a cadence of six leaves a four-week block clean", CoachIntakeSync.deloadWeekIndexForBlock(1, 6) === null);
ok("no cadence means no deload", CoachIntakeSync.deloadWeekIndexForBlock(1, 0) === null);

/* The coach asked for both as FIELDS: reading them out of prose is one substring away
   from being wrong, and was (coach agent, 2026-09-02). */
const gen = CoachIntakeSync.athleteProfileForGenerateBlock(
  Object.assign({}, sample, { competitor: true }),
  { blockStartWeek: 5, deloadEveryWeeks: 4 }
);
ok("the profile states competitor as a boolean", gen.competitor === true);
ok("the profile states the block length", gen.blockWeeks === 4);
ok("and where the deload is", gen.deloadWeekIndex === 4);
ok("packet has schedule", /Training days: Sun, Mon, Wed, Fri/.test(packet));
ok("packet has lifts", /Back Squat: 120 kg/.test(packet));
ok("packet has goals", /Engine \+ strength/.test(packet));
/* Competing changes what a block is for, so the coach is told in as many words rather
   than left to notice it inside free text (owner, 2026-09-02). */
ok("packet states whether the athlete competes", /^COMPETITOR: no —/m.test(packet));
ok(
  "and says so plainly when they do",
  /^COMPETITOR: YES/m.test(CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { competitor: true })))
);
/* --- the four marks the coach asked for on 2026-09-02 ------------------
 * Its argument, and it is right: the intake is remarkably precise about what an athlete
 * CAN do — fourteen lifts in kg, fourteen skills as marks — and free text in the two
 * things that actually LIMIT a prescription: what load is available, and what movement
 * is forbidden. Every answer that carries a decision now gets its own tagged line, in
 * both directions, each carrying the instruction for when there is no answer.
 */
const marked = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, {
    improveFocus: { max_strength: true, gymnastics: true },
    avoidMovements: { deep_squat: true, jumping: true },
    avoidInProgram: "No burpees, ever.",
  })
);
const unmarked = CoachIntakeSync.buildFixedIntakePrompt(sample);
/* Goals became a checklist asked of everyone on 2026-09-15; the marks travel in the same
   field, so an intake answered before that day still reads as what it said. */
ok("the block goals are stated", /^BLOCK GOALS: Max strength/m.test(marked));
ok("and stated when nothing was chosen", /^BLOCK GOALS: none selected/m.test(unmarked));
ok("what to program around is stated", /^AVOID: Deep squat/m.test(marked));
ok("and stated when nothing was marked", /^AVOID: none marked\.$/m.test(unmarked));
/* "Heaviest implement" was one number for a whole setup, and it is gone (owner, 2026-09-14).
   It could not say "dumbbells to 15 but a 40 kg sandbag", and the checklist that replaces it
   carries a ceiling per implement. */
const ticked = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, {
    equipmentList: {
      DUMBBELL: { have: true, cap: 15 },
      "PULLUP BAR": { have: true },
      RINGS: { have: false },
      "SKIPPING ROPE": { have: true },
    },
  })
);
ok("a ticked inventory reaches the coach", /EQUIPMENT - CHECKED INVENTORY/.test(ticked));
ok("with the ceiling on the implement it belongs to", /DUMBBELL\s+available · MAX LOAD 15 kg/.test(ticked));
ok("and an explicit absence for what was not ticked", /RINGS\s+NOT AVAILABLE/.test(ticked));
/* One athlete is never asked how many barbells the place owns. */
ok("no station counts for one person", !/rotation station/.test(ticked));
ok("the old single number is gone from the packet", !/HEAVIEST IMPLEMENT: 24/.test(marked));
/* --- ticking NOTHING is an answer, and a dangerous one to misread ---------
 * "Where do you usually train?" was removed on 2026-09-15 as a duplicate of the
 * checklist. It was also, quietly, what stopped an athlete with no kit from being read
 * as a full gym: an empty list used to render no inventory at all, and the fallback
 * below then told the coach "full gym loading available". An athlete who owns a floor
 * and a wall must reach the coach as exactly that.
 * ------------------------------------------------------------------------- */
const nothingTicked = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, {
    trainingLocations: {},
    trainingSetup: "Equipment answered item by item",
    equipmentList: { DUMBBELL: { have: false }, "PULLUP BAR": { have: false }, RINGS: { have: false } },
  })
);
ok("an all-no checklist still reaches the coach as an inventory", /EQUIPMENT - CHECKED INVENTORY/.test(nothingTicked));
ok("every line of it an explicit absence", /DUMBBELL\s+NOT AVAILABLE/.test(nothingTicked) && /RINGS\s+NOT AVAILABLE/.test(nothingTicked));
ok("AND NOBODY IS SILENTLY TREATED AS A FULL GYM", !/full gym loading available/.test(nothingTicked));
/* --- two places, two inventories, and the days that tell them apart -------
 * The second place used to be a sentence and one "heaviest there" number — the shape
 * the first place had just been rescued from, and one no check can measure a brick
 * against (owner, 2026-09-15).
 * ------------------------------------------------------------------------- */
const twoPlaceIntake = Object.assign({}, sample, {
  trainingDays: ["mon", "tue", "wed", "fri", "sat"],
  equipmentList: { DUMBBELL: { have: true, cap: 30 }, ROW: { have: true } },
  trainsMultipleLocations: true,
  secondaryLocationDays: ["fri", "sat"],
  secondaryEquipmentList: { DUMBBELL: { have: true, cap: 15 }, ROW: { have: false } },
});
const twoLists = CoachIntakeSync.buildFixedIntakePrompt(twoPlaceIntake);
ok("the first place is headed by the days it owns", /FIRST PLACE - Mon, Tue, Wed:/.test(twoLists));
ok("and the second by its own", /SECOND PLACE - Fri, Sat:/.test(twoLists));
ok("each carries its own ceiling", /MAX LOAD 30 kg/.test(twoLists) && /MAX LOAD 15 kg/.test(twoLists));
ok("the coach is told they do not swap", /THE TWO LISTS ARE NOT INTERCHANGEABLE/.test(twoLists));
ok(
  "and that an unnamed day belongs to the first place",
  /any training day not named as the second place happens in the first/.test(twoLists)
);
ok("the old free-text second setting is gone from the packet", !/What is there:/.test(twoLists));
/* Days named but no second list: one place, and the packet says so rather than guessing. */
const halfSecond = Object.assign({}, twoPlaceIntake, { secondaryEquipmentList: {} });
const halfText = CoachIntakeSync.buildFixedIntakePrompt(halfSecond);
ok("a second place with no list does not split the week", !/SECOND PLACE - /.test(halfText));
/* The structured second list must survive the round trip, or the checker never sees it. */
const roundTripped = CoachIntakeSync.normalizeIntakeProfile(twoPlaceIntake);
ok(
  "THE SECOND LIST SURVIVES THE ROUND TRIP",
  roundTripped.secondaryEquipmentList &&
    roundTripped.secondaryEquipmentList.DUMBBELL &&
    roundTripped.secondaryEquipmentList.DUMBBELL.cap === 15
);
/* A profile that never saw the checklist still falls back to the old wording. */
const neverAsked = Object.assign({}, sample, { trainingLocations: { functional_gym: true } });
delete neverAsked.equipmentList;
ok("an intake from before the checklist is unchanged", /full gym loading available/.test(neverAsked ? CoachIntakeSync.buildFixedIntakePrompt(neverAsked) : ""));
/* --- and the line reads the ROOM, not the value ------------------------
 * In a proper box the question is never asked, so a zero there means "no ceiling", not
 * "unknown". The old wording told the coach "never by a kg figure" for an athlete who
 * had just reported fourteen lifts in kg — it would have cancelled the %1RM table for
 * most of them (coach agent, 2026-09-03).
 */
const fullGym = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, { trainingLocations: { functional_gym: true }, heaviestImplementKg: 0 })
);
const smallRoom = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, { trainingLocations: { other_home: true }, heaviestImplementKg: 0 })
);
ok("a full gym is told to prescribe by %1RM", /^HEAVIEST IMPLEMENT: full gym loading available/m.test(fullGym));
ok("and is never told to avoid kg figures", !/never by a kg figure/.test(fullGym));
ok("a limited room carries the ceiling warning", /^HEAVIEST IMPLEMENT: not stated/m.test(smallRoom) && /never by a kg figure/.test(smallRoom));
/* Older profiles carry only the sentence, not the map — and an explicit map always wins
   over the sentence, which is why this one is built without one. */
const legacyRoom = Object.assign({}, sample);
delete legacyRoom.trainingLocations;
legacyRoom.trainingSetup = "Other - home or limited equipment";
legacyRoom.heaviestImplementKg = 0;
ok(
  "a legacy profile is read from its setup text",
  /never by a kg figure/.test(CoachIntakeSync.buildFixedIntakePrompt(legacyRoom))
);

/* The box under the movement families reached the coach nowhere at all. */
ok(
  "what else to program around has a line of its own",
  /^AVOID \(also\): no burpees after the knee$/m.test(
    CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { avoidMovementsOther: "no burpees after the knee" }))
  )
);
ok("and it is there when empty too", /^AVOID \(also\): nothing else stated\.$/m.test(unmarked));
ok("what he does not want is stated", /^DOES NOT WANT: No burpees, ever\.$/m.test(marked));
ok("and stated when nothing was said", /^DOES NOT WANT: nothing stated\.$/m.test(unmarked));

/* Keys, not prose — the same reason competitor became a key. */
const withMarks = CoachIntakeSync.athleteProfileForGenerateBlock(
  Object.assign({}, sample, {
    improveFocus: { engine: true },
    avoidMovements: { running: true },
    equipmentList: { DUMBBELL: { have: true, cap: 32 } },
    avoidInProgram: "no burpees",
  })
);
ok("improveFocus is a field", withMarks.improveFocus && withMarks.improveFocus.engine === true);
ok("avoidMovements is a field", withMarks.avoidMovements && withMarks.avoidMovements.running === true);
ok("the ticked inventory travels with the profile", withMarks.equipmentList && withMarks.equipmentList.DUMBBELL && withMarks.equipmentList.DUMBBELL.cap === 32);
ok("avoidInProgram is a field", withMarks.avoidInProgram === "no burpees");
/* An unanswered checklist is an empty object, never a claim that the athlete owns nothing. */
ok("an unanswered checklist is empty, not a claim", JSON.stringify(CoachIntakeSync.athleteProfileForGenerateBlock(sample).equipmentList) === "{}");
/* The ids ARE the contract: they map one-to-one onto the coach's substitution matrix,
   so renaming one silently would break it. */
ok(
  "the avoid families are exactly the seven agreed",
  CoachIntakeSync.AVOID_MOVEMENT_DEFS.map(function (d) { return d.id; }).join(",") ===
    "deep_squat,hinge_deadlift,overhead_press,hanging_bar,kipping,jumping,running"
);
ok(
  "and the improve focuses are the six agreed",
  CoachIntakeSync.IMPROVE_FOCUS_DEFS.map(function (d) { return d.id; }).join(",") ===
    "max_strength,engine,gymnastics,olympic_lifting,general_fitness,specific_skill"
);

/* --- one athlete, two settings (coach agent, 2026-09-03) --------------
 * A box on weekdays and a garage on Saturday was described as "limited equipment", and
 * the packet printed four maxima in kilograms and then forbade kilograms underneath
 * them. That is the same failure that cancelled %1RM for a full gym, coming in through
 * the second door. */
const twoPlaces = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, {
    trainingDays: ["mon", "tue", "thu", "fri", "sat"],
    trainingSetup: "Well-equipped functional training gym",
    trainingLocations: { functional_gym: true },
    trainsMultipleLocations: true,
    secondaryLocationDays: ["sat"],
    secondaryLocationEquipment: "kettlebell 24/32, dumbbells 15+22.5",
    secondaryHeaviestImplementKg: 32,
  })
);
ok("the primary days are named", /^FIRST PLACE \(Mon, Tue, Thu, Fri\)$/m.test(twoPlaces));
ok("and so is the other place", /^SECOND PLACE \(Sat\)$/m.test(twoPlaces));
ok(
  "an intake that described its second place in a sentence still carries it",
  /SECOND PLACE, as it was described before there was a list for it: kettlebell 24\/32/.test(twoPlaces)
);
ok("the coach is told to name the setting", /^LOAD: TWO SETTINGS\./m.test(twoPlaces) && /NAME THE SETTING in the session itself,/.test(twoPlaces));
ok("NEVER forbid kilograms for an athlete with a full gym", !/never by a kg figure/.test(twoPlaces));
ok("the second room states its own ceiling", /^HEAVIEST IMPLEMENT \(Sat\): 32 kg\.$/m.test(twoPlaces));
/* Ticked but with no days named is not a guess. */
const vagueSecond = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, { trainsMultipleLocations: true, secondaryLocationDays: [] })
);
ok(
  "no days named is said, not guessed",
  /SECOND PLACE: reported, but no days were named - treat the first place as the whole week/.test(vagueSecond)
);
ok("and the load line is not suppressed", /^LOAD: TWO SETTINGS\./m.test(vagueSecond));

/* --- a long day survives ---------------------------------------------- */
const perDay = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, {
    trainingDays: ["mon", "sat"],
    sessionMinutes: 45,
    sessionTimesDiffer: true,
    sessionMinutesByDay: { mon: 45, sat: 60 },
  })
);
ok("each day carries its own ceiling", /^Mon 45 · Sat 60 minutes \(each a ceiling, not a target\)$/m.test(perDay));
ok("a uniform week is unchanged", /^60 minutes$/m.test(CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { sessionMinutes: 60 }))));

/* --- a stated limit beats a marked skill ------------------------------- */
/* The owner's ruling, 2026-09-03: a movement limitation is the clause that wins. */
const clash = CoachIntakeSync.buildFixedIntakePrompt(
  Object.assign({}, sample, { skills: { all_skills: true }, avoidMovements: { deep_squat: true } })
);
ok("the contradiction is settled in the packet", /^AVOID OVERRIDES THESE MARKED SKILLS: Pistol\./m.test(clash));
ok("and the avoid list is named as the winner", /the avoid list wins/.test(clash));
ok("with nothing to settle it says so", /^AVOID OVERRIDES THESE MARKED SKILLS: none/m.test(unmarked));

/* --- ten of what? ------------------------------------------------------ */
ok("a bare number is years, because that is what the question asks", /^Experience: 10 years$/m.test(CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { experience: "10" }))));
ok("and a sentence is left alone", /^Experience: 4 years CF$/m.test(CoachIntakeSync.buildFixedIntakePrompt(sample)));
ok("the question names the unit", /label: "Training experience \(years\)"/.test(fs.readFileSync(path.join(root, "lib", "coach-intake-sync-contract.js"), "utf8")));

/* --- the individual chooses their own down week ------------------------ */
ok("a cadence he chose lands in the block", /^DELOAD: week 4 of this 4-week block/m.test(CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { blockStartWeek: 1, deloadEveryWeeks: 4 }))));
ok("and choosing none is respected", /^DELOAD: no deload week falls inside this block/m.test(CoachIntakeSync.buildFixedIntakePrompt(Object.assign({}, sample, { blockStartWeek: 1, deloadEveryWeeks: 0 }))));

/* --- the studio's own packet ------------------------------------------
 * Its twin, and deliberately NOT briefFor(): that one is a reminder for the owner while
 * he writes by hand, and a string serving two masters follows neither rule. */
const StudioIntake = require("../lib/client-intake.js");
const studioPacket = StudioIntake.buildStudioIntakePrompt({
  scheduleMode: "session_count",
  sessionsPerWeek: 3,
  sessionsDiffer: true,
  sessionTypes: ["long strength + short metcon", "partner metcon, one part only", "stations"],
  maxAthletesAtOnce: 10,
  avoidInProgram: "no barbell snatches",
  population: "CrossFit class 12-20",
  ageFrom: 18,
  ageTo: 45,
  levels: { mixed: true },
  sessionMinutes: 60,
  deloadWeek: true,
  deloadEveryWeeks: 4,
});
ok("the studio packet exists and asks for four weeks", /^STUDIO INTAKE COMPLETE/.test(studioPacket) && /exactly 4 weeks/.test(studioPacket));
/* Capacity, asked as a number because that is the answer he actually gives; the
   equipment count stays in the equipment box (coach agent, 2026-09-03). */
ok("it states how many train at once", /^MAX AT ONCE: 10 athletes at the busiest class\.$/m.test(studioPacket));
ok("and what the place does not do", /^DOES NOT DO: no barbell snatches$/m.test(studioPacket));
ok("the session types arrive in order", /1\. long strength \+ short metcon[\s\S]*2\. partner metcon[\s\S]*3\. stations/.test(studioPacket));
ok("and it says there are no weekdays in this mode", /WEEKDAYS: none/.test(studioPacket));
const emptyStudio = StudioIntake.buildStudioIntakePrompt({});
/* Three answers, not two: a room with no ceiling and a question nobody answered are
   different rooms, and the coach does different things in them. */
ok("an unanswered capacity carries its instruction", /^MAX AT ONCE: not stated - do NOT assume one station per person\.$/m.test(emptyStudio));
ok("and a room with no ceiling says so", /^MAX AT ONCE: no practical limit/m.test(StudioIntake.buildStudioIntakePrompt({ noCapacityCap: true })));
ok("silence about what it does not do is stated too", /^DOES NOT DO: nothing stated\.$/m.test(emptyStudio));
ok("briefFor stays a human reminder, not a prompt", !/BLOCK_JSON/.test(StudioIntake.briefFor({})));

ok("the tick box is on the Goals step", /id="adm-fx-competitor"/.test(fixedJs));
/* The improve list belonged to that tick box until 2026-09-15 — six boxes shown only to
   a competitor. Goals are now a checklist asked of everyone, with a better list, so
   keeping it would have put two overlapping questions on one screen. The marks travel in
   the same field, so nothing downstream changed shape. */
ok("the competitor-only improve list is gone", !/adm-fx-improve-wrap/.test(fixedJs) && !/data-improve-id/.test(fixedJs));
ok("GOALS ARE ASKED OF EVERYONE", /data-goal-id/.test(fixedJs));
ok("and the healthy-lifestyle answer leads, in a box of its own", /pprog-skills-all"><input type="checkbox" data-goal-id="healthy_lifestyle"/.test(fixedJs));
ok("at most two travel", /Pick at most " \+$/m.test(fixedJs) || /MAX_GOALS/.test(fixedJs));
ok("a third is refused, not silently swapped", /Pick at most " \+ S.MAX_GOALS \+ " goals/.test(fixedJs));
ok("the named skill only travels with the goal that asks for it", /improveMap.specific_skill === true && improveOtherEl/.test(fixedJs));
/* A calorie-deficit tick and a free line under it lasted an afternoon: this product does
   not deal in nutrition, and a box that invites prose invites prose nobody can act on
   (owner, 2026-09-15). */
ok("nutrition is not asked about", !/adm-fx-deficit|inCalorieDeficit/.test(fixedJs));
ok("AND NO FREE LINE SURVIVES ON THE GOALS STEP", !/id="adm-fx-goals"/.test(fixedJs));
ok("and it is carried on the profile", CoachIntakeSync.normalizeIntakeProfile(Object.assign({}, sample, { competitor: true })).competitor === true);

const profile = CoachIntakeSync.normalizeIntakeProfile(sample);
ok("normalized has fixedIntakePacket", /^FIXED INTAKE COMPLETE/i.test(profile.fixedIntakePacket));
ok("skillsSummary non-empty", !!profile.skillsSummary);

ok(
  "join mail not ready on create (no Terms)",
  !JoinMail.snapshotReadyForJoinMail({
    currentBlock: { blockStart: "2026-08-09", weeks: [{ theme: "W1" }] },
    intakeNotifySent: false,
  })
);
ok(
  "join mail not ready without blockStart",
  !JoinMail.snapshotReadyForJoinMail({
    currentBlock: { weeks: [{ theme: "W1" }] },
    declarationAcceptedAt: "2026-08-13T12:00:00.000Z",
    intakeNotifySent: false,
  })
);
ok(
  "join mail ready after Terms + real block",
  JoinMail.snapshotReadyForJoinMail({
    currentBlock: { blockStart: "2026-08-09", weeks: [{ theme: "W1" }] },
    declarationAcceptedAt: "2026-08-13T12:00:00.000Z",
    intakeNotifySent: false,
  })
);
ok(
  "join mail skipped if already sent",
  !JoinMail.snapshotReadyForJoinMail({
    currentBlock: { blockStart: "2026-08-09", weeks: [{ theme: "W1" }] },
    declarationAcceptedAt: "2026-08-13T12:00:00.000Z",
    joinMailSent: true,
  })
);

const apiProfile = CoachIntakeSync.athleteProfileForGenerateBlock(sample);
ok("generate profile has fixedIntakePacket", !!apiProfile.fixedIntakePacket);
ok("generate profile intakeComplete", apiProfile.intakeComplete === true);
ok("generate preferredLanguage en", apiProfile.preferredLanguage === "en");
const billed = CoachIntakeSync.athleteProfileForGenerateBlock(sample, {
  athleteId: "a_testuid1234",
  costCaps: { monthlyUnits: { "2026-08": 8 } },
  israelToday: "2026-08-13",
});
ok("generate profile carries athleteId", billed.athleteId === "a_testuid1234");
ok("generate profile monthlyUnitsUsed from map", billed.monthlyUnitsUsed === 8);
ok("newAthleteId format", /^a_[0-9a-f]{12}$/.test(CoachIntakeSync.newAthleteId()));
ok("brick fill units match cost lib", CoachIntakeSync.BRICK_FILL_UNITS === 8);

let phone = {
  legalAcceptedVersion: 1,
  legalAcceptedAt: "2026-01-01T00:00:00.000Z",
  skills: {},
  lifts: {},
  intakeComplete: false,
};
phone = CoachIntakeSync.applyIntakeProfileToPhoneStore(phone, profile);
ok("phone skills preserved", phone.skills && phone.skills.pullups);
ok("phone lifts preserved", phone.lifts && phone.lifts.back_squat === "120");
ok("phone intakeComplete", phone.intakeComplete === true);
ok("phone legal not auto-stamped", (phone.legalAcceptedVersion | 0) === 1);
ok("phone legalAcceptedAt preserved", phone.legalAcceptedAt === "2026-01-01T00:00:00.000Z");

ok("admin loads sync contract", /coach-intake-sync-contract\.js/.test(adminHtml));
ok("admin loads normalize block lib", /normalize-pprog-block\.js/.test(adminHtml));
ok("admin loads shared pprog display", /pprog-display\.js/.test(adminHtml));
ok("admin normalizes snapshot on list", /NormalizePprogBlock\.normalize/.test(adminHtml));
ok("admin block uses shared brick view", /PprogDisplay\.renderBrickView/.test(adminHtml));
ok("admin block render is read-only", /readOnly:\s*true/.test(adminHtml));
ok("admin fixed intake normalizes block", /NormalizePprogBlock\.normalize/.test(fixedJs));
ok("handoff stores lastHandoffPath", /lastHandoffPath/.test(handoff));
ok("admin create does not send join mail", !/sendAdminIntakeCompleteMail/.test(handoff));
ok("handoff inline in athlete card", /renderHandoffInline/.test(adminHtml) && /ath-handoff-inline/.test(adminHtml));
/* --- a click beside the box is not a decision ------------------------
 * He was two steps into an intake, clicked next to it by accident, and lost everything
 * he had typed (owner, 2026-09-03). */
ok("the intake box does not close on an outside click", !/id="intake-modal" onclick/.test(adminHtml));
ok("nor does the kind chooser", !/id="client-kind-modal" onclick/.test(adminHtml));
ok("and closing it on purpose asks first", /לצאת מהתחקור\? מה שהוקלד יימחק\./.test(fixedJs));
ok("but only while something is actually being filled in", /intakeState\.fixedActive && !intakeState\.intakeComplete/.test(fixedJs));

/* An individual pays like any other client, asked in their first step. */
ok("the individual intake asks what they pay", /id="adm-fx-amount"/.test(fixedJs) && /id="adm-fx-paymethod"/.test(fixedJs));
ok("and it travels with the client", /monthlyAmount: intakeState\.monthlyAmount/.test(fixedJs));

/* --- the questions behind the new lines (coach agent + owner, 2026-09-03) */
ok("the individual is asked about a second place", /id="adm-fx-multiplace"/.test(fixedJs) && /data-fx-second-day/.test(fixedJs));
/* What is there is a LIST now, not a sentence and a single number: the same catalogue
   ticked again, with ceilings of its own, because prose cannot be checked against a
   brick (owner, 2026-09-15). */
ok("and what is there — as a second checklist", /data-fx-eq2/.test(fixedJs) && /adm-fx-eq2-all/.test(fixedJs));
ok("with its own ceilings", /data-fx-eq2-cap/.test(fixedJs) || /esc\(attr\) \+$/m.test(fixedJs));
ok("the paragraph and the single number are gone", !/id="adm-fx-second-kit"/.test(fixedJs) && !/id="adm-fx-second-heaviest"/.test(fixedJs));
ok("and the free-text box beside the first list went with them", !/id="adm-fx-location-other"/.test(fixedJs));
ok("nothing is kept from a second place he unticked", /intakeState\.secondaryLocationDays = intakeState\.trainsMultipleLocations \? secondDays : \[\]/.test(fixedJs));
/* 2026-11-30: "Different times on different days" is gone (owner: "ספציפית מידי ולא
   רלוונטית ומסבכת אותנו"), and the schedule is the shared tab (admin-schedule-pane.js). */
ok("the individual's schedule is the shared tab", /window\.SchedulePane\.html\(schedState\(\)/.test(fixedJs));
ok("minutes per day are gone with \"different times\"", !/id="adm-fx-perday-wrap"/.test(fixedJs) && !/id="adm-fx-times-differ"/.test(fixedJs));
/* THE OTHER WAY ROUND SINCE 2026-09-22, kept in the shared tab: the tick is the question and
   the cadence follows it (POL-032). */
const pane = fs.readFileSync(path.join(root, "admin-schedule-pane.js"), "utf8");
ok("the deload is a tick, off unless asked for", /"Include a deload week", v\.deloadWeek/.test(pane));
ok("and the cadence opens only underneath it", /DeloadWrap" class="sub-branch"' \+ \(v\.deloadWeek \? "" : " hidden"\)/.test(pane));
ok("not asked for is zero, never a quiet four", /st\.deloadEveryWeeks = n\.deloadWeek && every >= 4 && every <= 12 \? every : 0/.test(fixedJs));
ok("all of it travels with the client", /trainsMultipleLocations: prof\.trainsMultipleLocations === true/.test(fixedJs) && /deloadEveryWeeks: prof\.deloadEveryWeeks/.test(fixedJs));

ok("admin loads fixed intake", /admin-fixed-intake\.js/.test(adminHtml));
/* The number is asserted as AGREEMENT, never as a literal. A pin like "5.4" here is
   how the badge sat on 5.1 for two releases while three shipped past it: the number
   could not move without editing tests, so every release skipped it
   (owner, 2026-09-14; the same trap one level over, 2026-09-16). */
function adminVersionAgrees(src) {
  var badge = (src.match(/var ADMIN_UI_VERSION = "([\d.]+)"/) || [])[1];
  var title = (src.match(/<title>DUCK-WOD Admin . ([\d.]+)</) || [])[1];
  return !!badge && badge === title;
}
ok("the admin label and the badge say the same number", adminVersionAgrees(adminHtml));
/* AGREEMENT, NOT A VALUE - a literal pin is how a version freezes while the badge
   goes on claiming the old brain. */
var wiredCoach = (adminHtml.match(/LIVE_COACH_VERSION = "([\d.]+)"/) || [])[1];
var appCoach = (index.match(/COACH_VERSION = "([\d.]+)"/) || [])[1];
ok("the admin names a coach version", /^\d+(\.\d+)*$/.test(wiredCoach || ""));
/* 24.2: the coach left the public app; the app names no coach at all now. */
ok("and the app names none", !appCoach);
ok(
  "admin shows Admin + Coach versions",
  /Admin \d+\.\d+/.test(adminHtml) &&
    /ver-coach/.test(adminHtml) &&
    /syncAdminVersionLabels/.test(adminHtml) &&
    (adminHtml.match(/var ADMIN_UI_VERSION = "([\d.]+)"/) || [])[1] ===
      (adminHtml.match(/<title>DUCK-WOD Admin · ([\d.]+)</) || [])[1]
);
ok(
  "admin intake uses pprog classes 1:1",
  /pprog-fixed-intake/.test(fixedJs) &&
    (/pprog-lifts-row/.test(fixedJs) || /renderFixedLiftsRowsHtml/.test(fixedJs))
);
ok(
  "shared numeric keyboard contract",
  /renderFixedLiftsRowsHtml/.test(
    fs.readFileSync(path.join(root, "lib", "coach-intake-sync-contract.js"), "utf8")
  ) &&
    /bindIntakeNumericKeyboards/.test(
      fs.readFileSync(path.join(root, "lib", "coach-intake-sync-contract.js"), "utf8")
    ) &&
    /renderFixedLiftsRowsHtml/.test(fixedJs) &&
    /bindIntakeNumericKeyboards/.test(fixedJs)
);
ok(
  "admin intake fixed lang en",
  /id="intake-fixed" lang="en" dir="ltr"/.test(adminHtml)
);
ok("admin skills vertical like app", /pprog-skills-picker/.test(fixedJs) && /adminFixedSkillAllChange/.test(fixedJs));
ok("admin No injuries chip", /pprog-fixed-chip/.test(fixedJs) && /adm-fx-no-injuries-btn/.test(fixedJs));
ok("admin build overlay uses coach video", /adminIntakeBuildOverlay/.test(adminHtml) && /coach-thinking\.mp4/.test(adminHtml));
ok("admin build restores goals on fail", /restoreAdminFixedGoals/.test(fixedJs));
ok("admin Build plan sends admin auth", /adminAuthHeaders\(\)/.test(fixedJs) && /adminProgramming:\s*true/.test(fixedJs));
ok("admin Build plan timeout kept", /180000/.test(fixedJs));
ok("admin does not auto-retry abort/timeout", /אל תלחץ Build שוב מיד/.test(fixedJs));
/* A session token IS being logged in. Gating Build on the raw password refused every
   build after an ordinary login — the login is what clears the password, so logging in
   again could not help (owner, 2026-09-02). */
ok("Build plan accepts a session, not only a password", /adminIsAuthed\(\)/.test(fixedJs));
ok("and it never gates on the password alone", !/if \(typeof adminPw !== "undefined" && !String\(adminPw \|\| ""\)\.trim\(\)\)/.test(fixedJs));
ok("admin generate_block sends athleteId", /athleteId: intakeState.athleteId/.test(fixedJs));
ok("admin records brick_fill on UID", /recordBrickFill/.test(fixedJs));
ok("handoff snapshot stores costCaps", /costCaps:/.test(handoff) && /cloneCostCaps/.test(handoff));
ok("handoff phone package inherits costCaps", /costCaps: CoachIntakeSync.cloneCostCaps\(snap.costCaps\)/.test(handoff));
ok("admin Build plan sends password body", /withAdminPassword\(payload\)/.test(fixedJs));
ok(
  "admin build error not blanket 503 gemini",
  /admin_not_configured/.test(adminHtml) &&
    /function friendlyCoachError[\s\S]*&& status === 503[\s\S]*GEMINI/.test(adminHtml) &&
    !/function friendlyCoachError[\s\S]*\|\| status === 503/.test(adminHtml)
);
ok("admin Build my plan CTA", /Build my plan/.test(fixedJs));
ok(
  "admin api base for GitHub Pages",
  /function getAdminApiBase/.test(adminHtml) &&
    /function adminApiUrl/.test(adminHtml) &&
    /fetch\(adminApiUrl\("\/api\//.test(adminHtml) &&
    !/fetch\("\/api\//.test(adminHtml)
);
ok("admin fixed intake uses adminApiUrl", /adminApiUrl\("\/api\/personal-coach"\)/.test(fixedJs));
/* The claim page builds its URL before fetching it — it may carry a code now. */
ok("claim uses adminApiUrl", /function adminApiUrl/.test(claimHtml) && /adminApiUrl\("\/api\/admin-handoff/.test(claimHtml));
ok("admin hides FAB during intake", /admin-intake-open/.test(adminHtml) && /setAdminIntakeModalOpen/.test(adminHtml) && /adminChatFabWrap[\s\S]*hidden/.test(adminHtml));
/* 2026-11-30: recovery is asked at the foot of the shared schedule tab, and Yes opens a popup
   that sets the week — training days first, recovery only on the days left over. */
const schedPane = fs.readFileSync(path.join(root, "admin-schedule-pane.js"), "utf8");
ok("admin recovery nested under Yes", /Active recovery day\?/.test(schedPane) && /if \(id === "ArYes"\) \{[\s\S]{0,160}popup = true;/.test(schedPane));
ok("admin recovery no Thu default", /activeRecoveryDay:\s*""/.test(fixedJs));
/* 24.2: the in-app coach was deleted from index.html. */
ok("the app has no intake questionnaire of its own", !/pprog-fixed-recovery-branch/.test(index));
ok("snapshot delete uses tombstone", /tombstone/.test(snap) && /isDeletedSnapshot/.test(snap));
ok("handoff package does not pre-accept legal", /pendingAthleteLegal:\s*true/.test(handoff) && /legalAcceptedVersion:\s*0/.test(handoff));
ok("the app holds no plan to gate", !/pprogEnsureLegalAccepted|pprogSkillsCheckboxChange/.test(index));
ok("fixed intake uses shared packet", /buildFixedIntakePrompt/.test(fixedJs));
ok("handoff stores intakeProfile", /intakeProfile/.test(handoff));
ok("handoff rejects stub block", /currentBlock required/.test(handoff));
ok("handoff requires FIXED packet", /fixedIntakePacket required/.test(handoff));
ok("handoff autoCreateLink", /autoCreateLink/.test(handoff));
ok("phone package applies intake", /applyIntakeProfileToPhoneStore/.test(handoff));
ok("snapshot allows intakeProfile", /"intakeProfile"/.test(snap) || /intakeProfile/.test(snap));
ok("the app loads neither coach library", !/coach-intake-sync-contract\.js|normalize-pprog-block\.js/.test(index));
/* 24.1 (owner, 2026-11-29): the public app never talks to the admin. The in-app coach that
   pushed snapshots and pulled admin edits has been off since 21.7; in 24.1 its doors were
   shut and their helpers removed. Inverted rather than deleted, so re-opening a door fails
   the suite and says why. */
ok("the app no longer pushes an intake to the admin", !/intakeProfile: intakeProfile/.test(index));
ok("the app builds no intake packet", !/CoachIntakeSync\./.test(index));
/* The reclaim flag travelled inside the snapshot push, which 24.1 shut; the rule that the
   app never mints a fresh identity still holds. */
ok(
  "phone keeps same athleteId on reclaim",
  !/reclaimSameAthlete:\s*true/.test(index) && !/pprogMintNewAthleteIdentity/.test(index)
);
ok(
  "join email after Terms on snapshot write",
  /sendAdminIntakeCompleteMail/.test(snap) &&
    /snapshotReadyForJoinMail/.test(snap) &&
    /declarationAcceptedAt/.test(fs.readFileSync(path.join(root, "lib", "admin-intake-complete-mail.js"), "utf8"))
);
ok("phone package does not pre-mark join mail", /intakeNotifySent:\s*false/.test(handoff) && /Join mail waits/.test(handoff));
ok("the app sends no join mail", !/sendAdminIntakeCompleteMail|legalAcceptedAt/.test(index));
ok("admin remembers session token not password", /pw-remember/.test(adminHtml) && /persistAdminSession/.test(adminHtml) && /tryRestoreAdminSession/.test(adminHtml) && /dw_admin_session/.test(adminHtml) && /clearLegacyAdminPasswordStore/.test(adminHtml));
/* ------------------------------------------------------------------------
 * THE POLL MUST NOT COST THE WHOLE LIST.
 *
 * It used to: every twenty seconds the admin downloaded every athlete in full, training
 * blocks and all, because building the list means fetching each object. Roughly 2,300
 * object reads and tens of megabytes an hour, per open tab. On 2026-09-02 Vercel
 * suspended the Blob store for the month and the whole product went dark — production
 * included.
 *
 * A poll asks one small question now. These assertions are the reason it stays that way.
 * --------------------------------------------------------------------- */
ok("the live poll is an empty function — nothing asks on its own (owner, 2026-11-29)", /function startAdminLivePoll\(\) \{\}/.test(adminHtml));
ok("⟳ asks for a stamp, not the list", /function adminManualRefresh[\s\S]{0,600}pollAdminListStamp\(\)/.test(adminHtml) && /action: "admin_list_stamp"/.test(adminHtml));
ok("the poll does NOT fetch the list directly", !/\}, ADMIN_POLL_MS\);[\s\S]{0,80}loadAthletes/.test(adminHtml));
ok("only a changed stamp pays for the list", /if \(!stamp \|\| stamp === lastAdminListStamp\) return;/.test(adminHtml));
ok("returning to the tab asks NOTHING — manual refresh only (owner, 2026-11-29)", !/if \(!document\.hidden && adminIsAuthed\(\)\) pollAdminListStamp\(\)/.test(adminHtml));
/* The literal moved on 2026-09-30, on the way back to the free plan: 45 seconds cost an
   open tab about 14,000 reads a month, two minutes costs roughly 5,300. Pinning the
   NUMBER is what let the badge lie for two releases elsewhere, so what is pinned here
   is the promise — never faster than it was. */
ok("the interval is not faster than it was",
  Number((adminHtml.match(/ADMIN_POLL_MS = (\d+)/) || [])[1]) >= 45000);
ok("the page remembers what it is holding", /lastAdminListStamp = String\(/.test(adminHtml));

/* The server side of the same promise. */
ok("the stamp is its own action", /body\.action === "admin_list_stamp"/.test(snap));
ok("it reads an index, not every athlete", /async function readSnapshotStamp/.test(snap) && /getJson\(SNAP_INDEX_KEY\)/.test(snap));
ok("the index is kept true on every write", /await touchSnapshotIndex\(id, payload\)/.test(snap));
ok("a full list still carries the stamp to compare against", /stamp: stampFromRows\(listed\.rows\)/.test(snap));
/* Rebuilding is the expensive path and must stay off the poll. */
ok("a rebuild only happens when there is no index at all", /if \(!idx \|\| !Array\.isArray\(idx\.rows\)\) idx = await rebuildSnapshotIndex\(\)/.test(snap));
ok("admin_list mints session token header", /mintAdminSessionToken/.test(snap) && /X-Admin-Session-Token/.test(snap));
ok("admin 401 forces logout", /forceAdminLogout/.test(adminHtml) && /loadAthletes[\s\S]{0,900}status === 401/.test(adminHtml));
ok("admin session uses ADMIN_SESSION_SECRET", /ADMIN_SESSION_SECRET/.test(fs.readFileSync(path.join(root, "scripts/lib/admin/admin-auth.js"), "utf8")));
ok(
  "snapshot does not stamp declaration from joinedAt",
  /declarationAcceptedAt: String\(/.test(snap) &&
    /existing\.declarationAcceptedAt \|\|\s*""/.test(snap)
);
ok("snapshot size fits full brick", /MAX_SNAPSHOT_BYTES = 256 \* 1024/.test(snap));
ok("admin_save_day pendingAdminDayEdit", /admin_save_day/.test(snap) && /pendingAdminDayEdit/.test(snap) && /function adminPprogEditSave/.test(adminHtml));
ok("admin edit pencil wired", /allowEdit:\s*true/.test(adminHtml) && /pprog-edit-btn/.test(adminHtml));
ok("T4 pull on existing offer", /pendingAdminDayEdit/.test(snap) && /athlete_pull_push_offer/.test(snap));
ok("the app neither fills weeks nor pushes snapshots (24.2)", !/Fill every week that still lacks real parts|pprogPushAdminSnapshotDebounced/.test(index));
ok(
  "snapshot reclaim same id",
  /snapshot_reclaim/.test(snap) && /allowUnboundBind/.test(snap)
);
/* 24.2: the intake sitting was in-app; Terms are signed on client.html now. */
ok("the app has no intake sitting", !/pprogRequireFreshLegalForNewIntakeSitting|intakeSittingLegalOk/.test(index));
/* 24.1: the device no longer sends it (the snapshot push is shut); the server still accepts it. */
ok(
  "admin gets declarationAcceptedAt from device",
  !/declarationAcceptedAt:\s*store\.legalAcceptedAt/.test(index) &&
    /declarationAcceptedAt/.test(snap) &&
    /CLIENT_ALLOWED_KEYS[\s\S]*declarationAcceptedAt/.test(snap)
);

/* ------------------------------------------------------------------------
 * Scheduling limits folded into the weekly schedule.
 *
 * They were two steps asking one question — when do you train, and for how long — four
 * steps apart, which is how an athlete ends up describing their week differently in each
 * half. The owner merged them on 2026-09-02, in the shape the studio intake already
 * uses: a number, and a tick box for the case a number cannot say it ("45 minutes, but
 * Friday can be 90").
 *
 * THREE files held this questionnaire and all three had to agree. Since 24.2 the athlete's
 * copy is gone with the in-app coach, so two remain: the contract and the admin's.
 * --------------------------------------------------------------------- */
const contractSrc = fs.readFileSync(path.join(root, "lib", "coach-intake-sync-contract.js"), "utf8");

ok("the contract has eight steps, not nine", /"skills",\s*\n\s*"injuries",/.test(contractSrc));
ok("there is no limits step left", !/"limits",/.test(contractSrc));
ok("the admin's copy has no limits step", !/key === "limits"/.test(fixedJs));

/* The number, asked in the shared schedule tab (2026-11-30): sixty unless he changes it, and
   one number for the week — "Different times on different days" is gone (owner: "ספציפית
   מידי ולא רלוונטית ומסבכת אותנו"). */
const sp = fs.readFileSync(path.join(root, "admin-schedule-pane.js"), "utf8");
ok("the admin asks how long a session is", /Session length \(minutes\)/.test(sp) && /Minutes" type="number" min="20" max="180"/.test(sp));
ok("sixty unless he changes it", /: 60,/.test(sp) && /sessionMinutes: 60,/.test(fixedJs));
ok("the different-times box is gone", !/id="adm-fx-times-differ"/.test(fixedJs) && !/function adminFixedToggleTimes\(\) \{[\s\S]{0,40}adm-fx-times-differ/.test(fixedJs));
/* Nothing is kept from the box that went: no per-day minutes, no free text. */
ok("nothing is kept from it", /st\.sessionTimesDiffer = false;/.test(fixedJs) && /st\.sessionMinutesByDay = \{\};/.test(fixedJs));
ok("and the athlete's old copy is gone from the app (24.2)", !/pprog-fx-minutes|pprogFixedToggleTimes/.test(index));

/* The point of asking: the coach has to be told. */
ok("the length reaches the coach's packet", /SESSION LENGTH:/.test(contractSrc));
ok("it travels with the rest of the intake", /"sessionMinutes",/.test(contractSrc));
ok("and onto the phone package", /pkg\.sessionMinutes = p\.sessionMinutes/.test(contractSrc));

/* ------------------------------------------------------------------------
 * A FAILED READ IS NOT AN EMPTY LIST.
 *
 * listSnapshots() used to turn any read failure into [], and the endpoint returned it
 * with ok:true. A storage hiccup therefore reached the owner as "you have no clients" —
 * no error, no logout, nothing to act on. On 2026-09-02 he sat looking at a strip that
 * said "0 לקוחות · 0 מתאמנים · 0 תוכניות" while his session, his header and his credit
 * balance all worked, and the only honest reading of that screen was that his data was
 * gone. It was not.
 * --------------------------------------------------------------------- */
ok(
  "a failed snapshot read is not swallowed into an empty list",
  !/if \(e && e\.code === "blob_required"\) throw e;\s*\n\s*return \[\];/.test(snap)
);
ok("the reason is written down where it happened", /indistinguishable from data loss/.test(snap));
/* Reporting it must not take the page down either — throwing turned the silent empty
   list into a 500 that would not open at all. The failure travels WITH the answer, so
   the admin still opens and still tells the truth about what it could not read. */
ok("a read failure is reported, not thrown", /listError: listed\.error \|\| undefined/.test(snap));
ok("the page refuses to believe an unreadable list", /לא הצלחתי לקרוא את רשימת המתאמנים/.test(adminHtml));
ok("and says nothing was deleted", /שום דבר לא נמחק/.test(adminHtml));

/* And the page must not present a failure as data. */
ok("a failed list refresh is always announced", /רענון הרשימה נכשל/.test(adminHtml));
/* The dangerous path was the one that answered "ok" with nothing in it — that one is
   never silent now. A dropped connection stays quiet on a background poll: a toast on
   every network blip is noise, and a blip never presented itself as data. */
ok(
  "a bad answer is announced even on a background poll",
  /showHdrToast\(\s*\n?\s*"רענון הרשימה נכשל"/.test(adminHtml)
);
ok("the page reads the server's own storage report", /function warnIfStorageIsNotDurable/.test(adminHtml));
ok("and says so plainly when it is not durable", /אחסון לא זמין בשרת/.test(adminHtml));
ok("the warning insists nothing was deleted", /שום דבר לא נמחק/.test(adminHtml));
ok("it is checked on both the restore and the refresh", (adminHtml.match(/warnIfStorageIsNotDurable\(/g) || []).length >= 3);

console.log("All admin intake parity / sync checks passed.");
