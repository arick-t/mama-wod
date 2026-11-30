/**
 * THE SCHEDULE TAB — one tab, two questionnaires (owner, 2026-11-30).
 *
 * The individual's questionnaire and the gym questionnaire ask "how often" with ONE tab now,
 * built from the gym tab's own classes and look (.chk-row, .pick-row, .sub-branch, .fld,
 * .inline-num). Before this the individual was asked to tick weekdays first, which forced a
 * weekly plan — and with it rest days — on everybody, when most people simply train N times a
 * week and pick the days themselves.
 *
 * What it asks, top to bottom:
 *   Sessions a week                      — required
 *   [gym only] the split for that number — passed in by the gym card (splitHtml)
 *   ☐ I have fixed training days         — opens the weekdays; exactly N may be ticked
 *   ☐ View rest days                     — individual only, needs fixed days
 *   Session length                       — 60 unless changed
 *   ☐ Include a deload week              — as before
 *   ☐ Pin the plan to a date             — individual only, needs fixed days; dates + every rest day
 *   Active recovery day?  No / Yes       — Yes needs fixed days; recovery days are ADDED on days
 *                                          that are not training days, never instead of a session
 *
 * The gym never has rest days or a pinned date (owner, 2026-11-30: "אנחנו לא כוללים ימי מנוחה
 * למשתמש חדר כושר כלל").
 *
 * Same three rules as every tick that opens a question in this module: the sub-area is the next
 * sibling, it opens with the `hidden` attribute only, and CLOSING ERASES THE ANSWER.
 *
 * Browser: window.SchedulePane. Node (tests): module.exports.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SchedulePane = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  var DAY_LABELS = { sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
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

  /** The schedule answers, cleaned. Nothing invented; a closed question carries no answer. */
  function normalize(raw, kind) {
    var r = isObj(raw) ? raw : {};
    var gym = kind === "gym";
    var n = parseInt(r.sessionsPerWeek, 10);
    if (!(n >= 1 && n <= 7)) n = 0;
    var fixed = r.fixedDays === true;
    var training = fixed ? days(r.trainingDays) : [];
    var arYes = r.activeRecovery === "yes";
    var ar = arYes ? days(r.activeRecoveryDays).filter(function (d) { return training.indexOf(d) < 0; }) : [];
    var mins = parseInt(r.sessionMinutes, 10);
    var deloadOn = r.deloadWeek === true;
    var every = parseInt(r.deloadEveryWeeks, 10);
    return {
      sessionsPerWeek: n,
      fixedDays: fixed,
      trainingDays: training,
      showRestDays: !gym && fixed && r.showRestDays === true,
      pinToDate: !gym && fixed && r.pinToDate === true,
      sessionMinutes: mins >= 20 && mins <= 180 ? mins : 60,
      deloadWeek: deloadOn,
      deloadEveryWeeks: deloadOn && every > 0 ? every : 0,
      activeRecovery: arYes ? "yes" : "no",
      activeRecoveryDays: ar,
    };
  }

  /**
   * What is wrong with the schedule, as {tab, msg} rows for the popup at the end.
   * @param {object} raw answers
   * @param {{kind:string, tab:string, deloadMin:number, deloadMax:number}} cfg
   */
  function problems(raw, cfg) {
    var c = cfg || {};
    var v = normalize(raw, c.kind);
    var tab = c.tab || "Schedule";
    var out = [];
    var push = function (msg) {
      out.push({ tab: tab, msg: msg });
    };
    if (!v.sessionsPerWeek) push("How many sessions a week?");
    if (v.fixedDays && v.sessionsPerWeek && v.trainingDays.length !== v.sessionsPerWeek) {
      push("Fixed training days: pick exactly " + v.sessionsPerWeek + " days — " + v.trainingDays.length + " ticked.");
    }
    if (v.activeRecovery === "yes" && !v.fixedDays) push("Active recovery needs fixed training days.");
    if (v.activeRecovery === "yes" && v.fixedDays && !v.activeRecoveryDays.length) {
      push("Active recovery is on — pick at least one recovery day.");
    }
    var min = c.deloadMin || 4;
    var max = c.deloadMax || 12;
    if (v.deloadWeek && !(v.deloadEveryWeeks >= min && v.deloadEveryWeeks <= max)) {
      push("A deload week is on — say how often, between " + min + " and " + max + " weeks.");
    }
    return out;
  }

  /* ── the markup, in the gym card's own classes ─────────────────────────── */

  function chk(id, label, on, extra) {
    return (
      '<label class="chk-row"><input id="' + id + '" type="checkbox"' + (on ? " checked" : "") +
      (extra || "") + "><span>" + esc(label) + "</span></label>"
    );
  }
  function radio(id, name, label, on) {
    return (
      '<label class="chk-row"><input id="' + id + '" type="radio" name="' + name + '"' +
      (on ? " checked" : "") + "><span>" + esc(label) + "</span></label>"
    );
  }

  /**
   * @param {object} raw current answers
   * @param {{kind:string, prefix:string, sessionsOptions:number[], splitHtml:string,
   *          deloadMin:number, deloadMax:number, blockWeeks:number, popupOpen:boolean}} cfg
   */
  function html(raw, cfg) {
    var c = cfg || {};
    var p = c.prefix || "sp";
    var gym = c.kind === "gym";
    var v = normalize(raw, c.kind);
    var opts = Array.isArray(c.sessionsOptions) && c.sessionsOptions.length ? c.sessionsOptions : [2, 3, 4, 5, 6];
    var full = v.sessionsPerWeek > 0 && v.trainingDays.length >= v.sessionsPerWeek;
    var dayRow = function (idPart, picked, disabledFn) {
      return (
        '<div class="pick-row">' +
        DAY_KEYS.map(function (d) {
          var on = picked.indexOf(d) >= 0;
          var dis = disabledFn ? disabledFn(d, on) : false;
          return chk(p + idPart + d, DAY_LABELS[d], on, dis ? " disabled" : "");
        }).join("") +
        "</div>"
      );
    };
    var out =
      '<div class="sched-pane" data-sched="' + esc(p) + '">' +
      '<p class="pprog-fixed-title">How often, and in what shape?</p>' +
      '<label class="chk-row" style="cursor:default"><span>Sessions a week</span>' +
      '<select id="' + p + 'Sessions" class="inline-num">' +
      '<option value=""' + (v.sessionsPerWeek ? "" : " selected") + ">—</option>" +
      opts.map(function (n) {
        return '<option value="' + n + '"' + (v.sessionsPerWeek === n ? " selected" : "") + ">" + n + "</option>";
      }).join("") +
      "</select></label>" +
      (c.splitHtml || "") +
      chk(p + "Fixed", "I have fixed training days", v.fixedDays) +
      '<div id="' + p + 'FixedWrap" class="sub-branch"' + (v.fixedDays ? "" : " hidden") + ">" +
      '<p class="meta">' +
      (v.sessionsPerWeek
        ? "Tick " + v.sessionsPerWeek + " days." + (full ? " All " + v.sessionsPerWeek + " are ticked." : "")
        : "Choose the number of sessions first.") +
      "</p>" +
      dayRow("Day-", v.trainingDays, function (d, on) {
        return !on && (!v.sessionsPerWeek || full);
      }) +
      "</div>" +
      /* ITS OWN ROW, outside the fixed-days box (owner, 2026-11-30) — still meaningless without
         fixed days, so it waits for them the way the date does. */
      (gym
        ? ""
        : chk(p + "Rest", "View rest days", v.showRestDays, v.fixedDays ? "" : " disabled") +
          '<p class="meta" style="margin:-4px 0 12px 30px">' +
          (v.fixedDays
            ? "Every day that is not a training day shows as a rest day."
            : "Needs fixed training days.") +
          "</p>") +
      '<label class="fld"><span>Session length (minutes)</span>' +
      '<input id="' + p + 'Minutes" type="number" min="20" max="180" value="' + esc(v.sessionMinutes) + '"></label>' +
      chk(p + "Deload", "Include a deload week", v.deloadWeek) +
      '<div id="' + p + 'DeloadWrap" class="sub-branch"' + (v.deloadWeek ? "" : " hidden") + ">" +
      '<label class="chk-row" style="cursor:default"><span>One deload week every</span>' +
      '<input id="' + p + 'DeloadEvery" type="number" class="inline-num" min="' + (c.deloadMin || 4) +
      '" max="' + (c.deloadMax || 12) + '" value="' + esc(v.deloadEveryWeeks || "") + '"><span>weeks</span></label>' +
      '<p class="meta">Counted continuously across blocks' +
      (c.blockWeeks ? ". A block is " + c.blockWeeks + " weeks." : ".") + "</p>" +
      "</div>" +
      (gym
        ? ""
        : chk(p + "Pin", "Pin the plan to a date", v.pinToDate, v.fixedDays ? "" : " disabled") +
          '<p class="meta" style="margin:-4px 0 12px 30px">' +
          (v.fixedDays
            ? "The plan starts on the day of this questionnaire, with dates, and every other day is a rest day."
            : "Needs fixed training days.") +
          "</p>") +
      '<p class="pprog-fixed-title" style="margin-top:14px">Active recovery day?</p>' +
      '<div class="pick-row">' +
      radio(p + "ArNo", p + "Ar", "No", v.activeRecovery !== "yes") +
      radio(p + "ArYes", p + "Ar", "Yes", v.activeRecovery === "yes") +
      "</div>" +
      (v.activeRecovery === "yes"
        ? '<p class="meta">Recovery on ' +
          (v.activeRecoveryDays.length
            ? v.activeRecoveryDays.map(function (d) { return DAY_LABELS[d]; }).join(", ")
            : "— no day picked yet") +
          ', in addition to the ' + (v.sessionsPerWeek || "N") + ' sessions. ' +
          '<button type="button" class="ghost sm" id="' + p + 'ArEdit">Change</button></p>'
        : "") +
      (c.popupOpen ? popupHtml(v, p) : "") +
      "</div>";
    return out;
  }

  /**
   * The popup that a "Yes" to active recovery opens. Training days first — exactly N — and
   * the recovery days below them, only on the days left over. A recovery day is ADDED to the
   * week; it never takes a session's place (owner, 2026-11-30: "משתמש שבחר 3 אימונים בשבוע ==
   * הוא רוצה להתאמן 3 פעמים ולא להמיר אימון אחד באימון ACTIVE RECOVERY").
   */
  function popupHtml(v, p) {
    var full = v.sessionsPerWeek > 0 && v.trainingDays.length >= v.sessionsPerWeek;
    var row = function (idPart, picked, disabledFn) {
      return (
        '<div class="pick-row">' +
        DAY_KEYS.map(function (d) {
          var on = picked.indexOf(d) >= 0;
          return chk(p + idPart + d, DAY_LABELS[d], on, disabledFn(d, on) ? " disabled" : "");
        }).join("") +
        "</div>"
      );
    };
    return (
      '<div class="sched-popup" role="dialog" aria-modal="true">' +
      '<div class="sched-popup-card">' +
      '<p class="pprog-fixed-title">Active recovery — set the week</p>' +
      '<p class="meta">Recovery days come on top of the training days, on days that are not training days.</p>' +
      /* TWO BOXES, not one list (owner, 2026-11-30): the training days and the recovery days
         are two different answers and must not read as one row of ticks. */
      '<div class="sched-box">' +
      '<p class="sched-box-title">Training days <span>— tick ' + (v.sessionsPerWeek || "the number of sessions") + "</span></p>" +
      row("PopDay-", v.trainingDays, function (d, on) {
        return !on && (!v.sessionsPerWeek || full);
      }) +
      "</div>" +
      '<div class="sched-box is-recovery">' +
      '<p class="sched-box-title">Active recovery days <span>— on days that are not training days</span></p>' +
      row("PopAr-", v.activeRecoveryDays, function (d) {
        return v.trainingDays.indexOf(d) >= 0;
      }) +
      "</div>" +
      '<div class="row" style="justify-content:flex-end;gap:8px">' +
      '<button type="button" class="ghost" id="' + p + 'PopCancel">Cancel</button>' +
      '<button type="button" id="' + p + 'PopDone">Done</button>' +
      "</div></div></div>"
    );
  }

  /** Read whatever of the pane is on screen into a copy of the answers. */
  function read(doc, prefix, current, kind) {
    var p = prefix || "sp";
    var st = Object.assign({}, current || {});
    var g = function (id) {
      return doc.getElementById(p + id);
    };
    var on = function (id) {
      var n = g(id);
      return !!(n && n.checked);
    };
    if (!g("Sessions")) return st;
    st.sessionsPerWeek = parseInt(g("Sessions").value, 10) || 0;
    st.fixedDays = on("Fixed");
    var pop = !!g("PopDone");
    var pick = function (part) {
      return DAY_KEYS.filter(function (d) {
        return on(part + d);
      });
    };
    st.trainingDays = st.fixedDays ? (pop ? pick("PopDay-") : pick("Day-")) : [];
    if (pop) st.activeRecoveryDays = pick("PopAr-");
    st.showRestDays = kind !== "gym" && st.fixedDays && on("Rest");
    st.pinToDate = kind !== "gym" && st.fixedDays && on("Pin");
    st.sessionMinutes = g("Minutes") ? g("Minutes").value : st.sessionMinutes;
    st.deloadWeek = on("Deload");
    st.deloadEveryWeeks = st.deloadWeek && g("DeloadEvery") ? g("DeloadEvery").value : "";
    st.activeRecovery = on("ArYes") ? "yes" : "no";
    if (st.activeRecovery !== "yes") st.activeRecoveryDays = [];
    return st;
  }

  /**
   * One change, applied. Returns {state, popup} — the host stores the state and redraws.
   * Every rule about what a change ERASES lives here, so the two questionnaires cannot drift.
   */
  function change(doc, prefix, current, kind, targetId, popupOpen) {
    var p = prefix || "sp";
    var st = read(doc, p, current, kind);
    var id = String(targetId || "").slice(p.length);
    var popup = !!popupOpen;
    var n = parseInt(st.sessionsPerWeek, 10) || 0;
    if (id === "Sessions") {
      /* A different number: the days ticked for the old one are no longer an answer. */
      if (Array.isArray(st.trainingDays) && st.trainingDays.length > n) st.trainingDays = [];
    }
    if (id === "Fixed" && !st.fixedDays) {
      st.trainingDays = [];
      st.showRestDays = false;
      st.pinToDate = false;
      st.activeRecovery = "no";
      st.activeRecoveryDays = [];
    }
    if (id === "ArYes") {
      /* Yes needs a weekly schedule: the popup opens and asks for it. */
      st.fixedDays = true;
      popup = true;
    }
    if (id === "ArNo") {
      st.activeRecoveryDays = [];
      popup = false;
    }
    if (id === "ArEdit") popup = true;
    if (/^PopDay-/.test(id) || /^Day-/.test(id)) {
      /* A recovery day can never sit on a training day. */
      st.activeRecoveryDays = (st.activeRecoveryDays || []).filter(function (d) {
        return st.trainingDays.indexOf(d) < 0;
      });
    }
    if (id === "PopDone") popup = false;
    if (id === "PopCancel") {
      popup = false;
      if (!(st.activeRecoveryDays || []).length) st.activeRecovery = "no";
    }
    return { state: st, popup: popup };
  }

  /**
   * THE END-OF-QUESTIONNAIRE POPUP, shared by every questionnaire (owner, 2026-11-30): every
   * tab can be opened at any time, and what is still missing is said once, at the end, all of
   * it, each line naming its tab. A click on a line goes to that tab.
   * @param {{step:number|string, tab:string, msg:string}[]} rows
   * @param {string} closeId the id of the close button, so each card can hear its own
   */
  function gapsHtml(rows, closeId) {
    return (
      '<div class="sched-popup gaps" role="dialog" aria-modal="true">' +
      '<div class="sched-popup-card">' +
      '<p class="pprog-fixed-title">Not finished yet</p>' +
      '<p class="meta">These answers are missing. Tap one to go to its tab.</p>' +
      '<div class="gaps-list">' +
      (rows || []).map(function (r) {
        return (
          '<button type="button" class="gap-row" data-gapgo="' + esc(r.step) + '">' +
          '<span class="gap-tab">' + esc(r.tab) + "</span>" +
          '<span class="gap-msg">' + esc(r.msg) + "</span></button>"
        );
      }).join("") +
      "</div>" +
      '<div class="row" style="justify-content:flex-end">' +
      '<button type="button" class="ghost" id="' + esc(closeId || "gapsClose") + '">Close</button>' +
      "</div></div></div>"
    );
  }

  return {
    gapsHtml: gapsHtml,
    DAY_KEYS: DAY_KEYS,
    DAY_LABELS: DAY_LABELS,
    normalize: normalize,
    problems: problems,
    html: html,
    read: read,
    change: change,
  };
});
