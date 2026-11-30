/**
 * HOW A PROGRAMME IS DRAWN, decided once from the schedule answers (owner, 2026-11-30).
 *
 * Four shapes, and every screen that draws a programme — the owner's admin, the client's own
 * page — reads the same one from `program.display`:
 *
 *   sessions   — N sessions a week, no weekday: columns "1 2 3", no dates.
 *   days       — fixed training days: one column per training (and recovery) day, named by
 *                weekday, no dates, and no rest days at all — rest is the athlete's.
 *   days_rest  — fixed days AND "view rest days": all seven weekdays, rest days marked with the
 *                resting duck, still no dates.
 *   dated      — "pin the plan to a date": the classic calendar, dates from the questionnaire
 *                day, every other day a rest day.
 *
 * A programme with no `display` (every client before 2026-11-30, the studio, the blank client)
 * is drawn exactly as it always was: nothing here changes them.
 *
 * Browser: window.ScheduleDisplay. Node: require("./schedule-display").
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ScheduleDisplay = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  var MODES = ["sessions", "days", "days_rest", "dated"];

  function isObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function days(list) {
    return Array.isArray(list)
      ? DAY_KEYS.filter(function (d) {
          return list.indexOf(d) >= 0;
        })
      : [];
  }

  /**
   * The display an individual's answers ask for. null when the answers predate the shared
   * schedule tab — those clients keep the calendar they always had.
   */
  function fromAthlete(a) {
    if (!isObj(a) || (a.fixedDays === undefined && a.sessionsPerWeek === undefined)) return null;
    var n = parseInt(a.sessionsPerWeek, 10) || 0;
    var training = a.fixedDays === true ? days(a.trainingDays) : [];
    var recovery = a.activeRecoveryPref === "yes" ? days(a.activeRecoveryDays).filter(function (d) {
      return training.indexOf(d) < 0;
    }) : [];
    if (!training.length) return { mode: "sessions", sessions: n, days: [], recovery: [] };
    var mode = a.pinToDate === true ? "dated" : a.showRestDays === true ? "days_rest" : "days";
    return { mode: mode, sessions: n || training.length, days: training, recovery: recovery };
  }

  /** The gym never has rest days or dates (owner, 2026-11-30). */
  function fromGym(g) {
    if (!isObj(g)) return null;
    var n = parseInt(g.sessionsPerWeek, 10) || 0;
    var fixed = g.fixedDays === true || (g.fixedDays === undefined && Array.isArray(g.trainingDays) && g.trainingDays.length > 0);
    var training = fixed ? days(g.trainingDays) : [];
    var recovery = g.activeRecovery === "yes" ? days(g.activeRecoveryDays).filter(function (d) {
      return training.indexOf(d) < 0;
    }) : [];
    if (!training.length) return { mode: "sessions", sessions: n, days: [], recovery: [] };
    return { mode: "days", sessions: n || training.length, days: training, recovery: recovery };
  }

  /** A display as it may be stored: only known modes, only weekday keys. */
  function clean(d) {
    if (!isObj(d) || MODES.indexOf(d.mode) < 0) return null;
    var n = parseInt(d.sessions, 10);
    return {
      mode: d.mode,
      sessions: n >= 1 && n <= 7 ? n : 0,
      days: days(d.days),
      recovery: days(d.recovery),
    };
  }

  /**
   * The questionnaire-shaped schedule the store lays a month out with (lib/client-intake.js):
   * which weekdays are rest days, and whether rest days exist at all.
   */
  function intakeSchedule(d) {
    var v = clean(d);
    if (!v) return null;
    if (v.mode === "sessions") {
      return { scheduleMode: "session_count", sessionsPerWeek: v.sessions, includeRestDays: false, restDays: {} };
    }
    var used = v.days.concat(v.recovery);
    var rest = {};
    DAY_KEYS.forEach(function (k) {
      rest[k] = used.indexOf(k) < 0;
    });
    return {
      scheduleMode: "weekly_schedule",
      sessionsPerWeek: v.days.length,
      /* Only the two shapes that SHOW rest days have them in the month. */
      includeRestDays: v.mode === "days_rest" || v.mode === "dated",
      restDays: rest,
    };
  }

  /**
   * What the calendar renderer (lib/pprog-display.js) is told. Empty for a programme with no
   * display, so it draws as it always did.
   */
  function calendarOpts(program) {
    var v = clean(program && program.display);
    if (!v) return {};
    if (v.mode === "sessions") return { sessionColumns: v.sessions || 7, noDates: true };
    if (v.mode === "days") return { dayColumns: v.days.concat(v.recovery).sort(byWeek), noDates: true };
    if (v.mode === "days_rest") return { dayColumns: DAY_KEYS.slice(), noDates: true };
    return {};
  }
  function byWeek(a, b) {
    return DAY_KEYS.indexOf(a) - DAY_KEYS.indexOf(b);
  }

  /**
   * Where the brain may put a session in this programme, and whether the other days carry the
   * REST DAY card — for lib/coach-week-fill-plan.js enforceSchedule(). null for a programme with
   * no display: the old rule (the intake's rest weekdays) still applies to those.
   */
  function allowedFor(program) {
    var v = clean(program && program.display);
    if (!v) return null;
    if (v.mode === "sessions") {
      return { allowed: DAY_KEYS.slice(0, v.sessions || 7), restCards: false, compact: true };
    }
    return {
      allowed: v.days.concat(v.recovery),
      restCards: v.mode === "days_rest" || v.mode === "dated",
    };
  }

  /** The other shape of the same week, for the owner's "show / hide rest days" button. */
  function toggledRest(d) {
    var v = clean(d);
    if (!v || (v.mode !== "days" && v.mode !== "days_rest")) return null;
    return Object.assign({}, v, { mode: v.mode === "days" ? "days_rest" : "days" });
  }

  return {
    DAY_KEYS: DAY_KEYS,
    MODES: MODES,
    fromAthlete: fromAthlete,
    fromGym: fromGym,
    clean: clean,
    intakeSchedule: intakeSchedule,
    calendarOpts: calendarOpts,
    allowedFor: allowedFor,
    toggledRest: toggledRest,
  };
});
