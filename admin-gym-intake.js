/**
 * THE GYM QUESTIONNAIRE — the screen.
 *
 * SAME LOOK, SEPARATE PLUMBING. That is the whole design, and it is the owner's instruction in
 * two halves. The look: a FLOATING card over the screen, like every other questionnaire in this
 * module, built out of the same classes as the studio card — .fld, .chk-row, .pick-row,
 * .sub-branch, .inline-num, .grid2. Those rules are scoped to #clientScreen, so admin.html
 * repeats them under #gymIntakeModal rather than widening the originals, which serve the studio
 * card and must not move. It was first built INSIDE #clientScreen for exactly that reason and
 * came out splitting the screen in two, looking nothing like the others (owner, 2026-09-30).
 * The plumbing: every answer lives in this file's own state and leaves through lib/gym-intake.js.
 * It never touches intakeState, never becomes a fixedIntakePacket, and never reaches the
 * functional brain.
 *
 * THE THREE RULES OF A TICK THAT OPENS A QUESTION, from the design spec:
 *   1. the sub-area is the NEXT SIBLING of the .chk-row, never inside it
 *   2. it opens and closes with the `hidden` ATTRIBUTE only — never style.display, because a
 *      class with a display of its own beats the browser's [hidden] rule and the box comes back
 *   3. CLOSING ERASES THE ANSWER. An answer nobody meant to give is a data bug, and here it
 *      would reach the planning brain as though it had been asked for.
 *
 * The same three hold for the choice tree, where the trigger is a number rather than a tick:
 * change the sessions and the split that no longer belongs to that number is erased.
 */

(function () {
  "use strict";

  function L() {
    return typeof window !== "undefined" ? window.GymIntake : null;
  }
  function el(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /** Everything this questionnaire holds. Its own object, on purpose. */
  var state = {};
  var step = 0;
  /* The furthest tab this questionnaire has been opened to. See render(). */
  var reached = 0;

  /* WHOSE NEXT MONTH THIS IS, when it is a next month at all.
     null on a new client. Set when the card is opened from an existing gym client's tab, and
     it is the only thing that decides whether "Build" creates a client or adds a block. */
  var continuing = null;


  function reset() {
    reached = 0;
    schedPopup = false;
    continuing = null;
    state = {
      clientName: "",
      /* WHAT THEY PAY. Not the brain's business and never sent to it — since 23.1 the monthly
         charge is planted in the book the moment a delivery link is issued, so a client created
         without it is a client who never appears on an invoice. */
      monthlyAmount: "",
      paymentMethod: "",
      gender: "",
      age: "",
      bodyweight: "",
      experience: "",
      outputLanguage: "en",
      fullyEquipped: false,
      equipment: {},
      extras: {},
      sessionsPerWeek: 0,
      split: "",
      fixedDays: false,
      trainingDays: [],
      activeRecovery: "no",
      activeRecoveryDays: [],
      /* Sixty unless he changes it — the length an ordinary gym session actually runs. */
      sessionMinutes: 60,
      deloadWeek: false,
      deloadEveryWeeks: "",
      noLimits: false,
      avoid: {},
      injuries: "",
      goalHealth: false,
      goalHypertrophy: false,
      emphasis: "",
      emphasisNote: "",
    };
    step = 0;
  }
  reset();

  /* ── the panes ───────────────────────────────────────────────────────────── */

  function paneProfile() {
    return (
      '<p class="pprog-fixed-title">Who is this athlete?</p>' +
      '<div class="grid2">' +
      fld("Name", '<input id="gxName" type="text" maxlength="120" value="' + esc(state.clientName) + '">') +
      fld("Age", '<input id="gxAge" type="number" min="12" max="90" value="' + esc(state.age) + '">') +
      "</div>" +
      '<div class="grid2">' +
      fld(
        "Gender",
        '<select id="gxGender">' +
          opt("", "—", state.gender) +
          opt("male", "Male", state.gender) +
          opt("female", "Female", state.gender) +
          "</select>"
      ) +
      fld("Bodyweight (kg)", '<input id="gxWeight" type="number" min="35" max="200" value="' + esc(state.bodyweight) + '">') +
      "</div>" +
      fld(
        "Experience in a gym",
        '<select id="gxExperience">' +
          opt("", "—", state.experience) +
          opt("new", "New to the gym", state.experience) +
          opt("returning", "Returning after a long break", state.experience) +
          opt("experienced", "Trains regularly", state.experience) +
          "</select>"
      ) +
      '<div class="grid2">' +
      fld("Monthly amount (₪)", '<input id="gxAmount" type="number" min="0" step="1" value="' + esc(state.monthlyAmount) + '">') +
      fld("Payment method", '<input id="gxPayMethod" type="text" maxlength="200" value="' + esc(state.paymentMethod) + '">') +
      "</div>" +
      '<p class="meta">Payment details stay with you. The client never sees them, and neither does the brain.</p>' +
      '<p class="pprog-fixed-note">Which language the ATHLETE reads their programme in. This card stays English either way.</p>' +
      '<div class="pick-row">' +
      chk("gxLangEn", "English", state.outputLanguage !== "he", "radio", "gxLang") +
      chk("gxLangHe", "Hebrew", state.outputLanguage === "he", "radio", "gxLang") +
      "</div>"
    );
  }

  function paneEquipment() {
    var open = !state.fullyEquipped;
    return (
      '<p class="pprog-fixed-title">What does this gym have?</p>' +
      '<label class="chk-row pprog-skills-all">' +
      '<input id="gxFullyEquipped" type="checkbox"' +
      (state.fullyEquipped ? " checked" : "") +
      ">" +
      "<span>A fully equipped commercial gym — everything standard is here</span></label>" +
      '<div id="gxEquipWrap" class="sub-branch"' +
      (open ? "" : " hidden") +
      ">" +
      '<p class="meta">Tick what this gym actually has. Anything unticked will not appear in the programme.</p>' +
      (L() ? L().EQUIPMENT : [])
        .map(function (r) {
          return chk("gxEq-" + r.id, r.label, state.equipment[r.id] === true);
        })
        .join("") +
      "</div>" +
      '<label class="chk-row"><input id="gxHasExtras" type="checkbox"' +
      (hasExtras() ? " checked" : "") +
      "><span>It also has some less common machines</span></label>" +
      '<div id="gxExtrasWrap" class="sub-branch"' +
      (hasExtras() ? "" : " hidden") +
      ">" +
      '<p class="meta">Each of these is confirmed rather than assumed, and the programme never rests on one.</p>' +
      (L() ? L().EXTRAS : [])
        .map(function (r) {
          return chk("gxEx-" + r.id, r.label, state.extras[r.id] === true);
        })
        .join("") +
      "</div>"
    );
  }

  /* THE SCHEDULE TAB IS SHARED with the individual's questionnaire (admin-schedule-pane.js,
     owner 2026-11-30). This card adds only what is its own: the split for that number. */
  var schedPopup = false;
  function splitHtml() {
    var lib = L();
    var splits = state.sessionsPerWeek ? lib.splitsFor(state.sessionsPerWeek) : [];
    return (
      '<div id="gxSplitWrap" class="sub-branch"' +
      (splits.length ? "" : " hidden") +
      ">" +
      '<p class="meta">The number of sessions decides which shapes are possible. The first is the default.</p>' +
      splits
        .map(function (s, i) {
          /* The label alone said "pairing 1", which tells a coach nothing about which muscles
             land on which day — and he has to choose between them (owner, 2026-09-30). */
          return (
            chk("gxSplit-" + s, lib.SPLITS[s].label + (i === 0 ? "  ·  default" : ""), state.split === s, "radio", "gxSplit") +
            '<p class="meta" style="margin:-4px 0 12px 30px">' + esc(lib.SPLITS[s].detail) + "</p>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function paneSchedule() {
    var lib = L();
    return window.SchedulePane.html(state, {
      kind: "gym",
      prefix: "gxs",
      sessionsOptions: [2, 3, 4, 5, 6],
      splitHtml: splitHtml(),
      deloadMin: lib ? lib.MIN_DELOAD_EVERY : 6,
      deloadMax: lib ? lib.MAX_DELOAD_EVERY : 12,
      blockWeeks: lib ? lib.BLOCK_WEEKS : 6,
      popupOpen: schedPopup,
    });
  }

  function paneInjuries() {
    var lib = L();
    var open = !state.noLimits;
    return (
      '<p class="pprog-fixed-title">Anything to program around?</p>' +
      '<p class="pprog-fixed-note">A limit to design around — not a rehabilitation plan. This product does not write those.</p>' +
      '<label class="chk-row pprog-skills-all"><input id="gxNoLimits" type="checkbox"' +
      (state.noLimits ? " checked" : "") +
      "><span>Nothing to report</span></label>" +
      '<div id="gxLimitsWrap" class="sub-branch"' +
      (open ? "" : " hidden") +
      ">" +
      '<p class="meta">Tick a family and nothing from it is prescribed. A family can be acted on; a sentence cannot.</p>' +
      lib.AVOID_DEFS.map(function (d) {
        return chk("gxAvoid-" + d.id, d.label, state.avoid[d.id] === true);
      }).join("") +
      fld(
        "Anything else worth knowing",
        '<textarea id="gxInjuries" maxlength="400" placeholder="Right knee — pain under load after 90 degrees">' + esc(state.injuries) + "</textarea>"
      ) +
      "</div>"
    );
  }

  function paneGoals() {
    var lib = L();
    return (
      '<p class="pprog-fixed-title">What are they here for?</p>' +
      '<p class="pprog-fixed-note">Both is a normal answer.</p>' +
      '<div class="pick-row">' +
      chk("gxGoalHealth", "A healthy, active life", state.goalHealth) +
      chk("gxGoalHyper", "Muscle growth", state.goalHypertrophy) +
      "</div>" +
      '<p class="pprog-fixed-title" style="margin-top:14px">Anything to put first?</p>' +
      '<p class="pprog-fixed-note">A muscle group chosen here is trained FIRST in its sessions, while they are fresh. ' +
      "That is the whole meaning of emphasis — putting it later is not emphasis, whatever the plan calls it.</p>" +
      '<div class="pick-row">' +
      chk("gxEmphasis-", "No preference", !state.emphasis, "radio", "gxEmphasis") +
      lib.EMPHASIS_DEFS.map(function (d) {
        return chk("gxEmphasis-" + d.id, d.label, state.emphasis === d.id, "radio", "gxEmphasis");
      }).join("") +
      "</div>" +
      fld(
        "Anything else the coach should know (optional)",
        '<input id="gxEmphasisNote" type="text" maxlength="200" placeholder="Training for a wedding in March" value="' +
          esc(state.emphasisNote) +
          '">'
      )
    );
  }

  /* ── small builders, all using the classes the design spec fixed ──────────── */

  function fld(label, control) {
    return '<label class="fld"><span>' + esc(label) + "</span>" + control + "</label>";
  }
  function opt(value, label, current) {
    return '<option value="' + esc(value) + '"' + (String(current) === String(value) ? " selected" : "") + ">" + esc(label) + "</option>";
  }
  function chk(id, label, on, type, name) {
    return (
      '<label class="chk-row"><input id="' +
      id +
      '" type="' +
      (type || "checkbox") +
      '"' +
      (name ? ' name="' + name + '"' : "") +
      (on ? " checked" : "") +
      "><span>" +
      esc(label) +
      "</span></label>"
    );
  }
  function hasExtras() {
    for (var k in state.extras) {
      if (state.extras[k]) return true;
    }
    return false;
  }

  /* In the order STEPS names them: schedule before equipment (owner, 2026-09-30). */
  var PANES = [paneProfile, paneSchedule, paneEquipment, paneInjuries, paneGoals];

  /* ── render ──────────────────────────────────────────────────────────────── */

  function isOpen() {
    var m = el("gymIntakeModal");
    return !!(m && m.classList.contains("open"));
  }

  function render() {
    var lib = L();
    if (!lib || !el("gymIntakeModal")) return;
    var steps = lib.STEPS;
    if (step < 0) step = 0;
    if (step > steps.length - 1) step = steps.length - 1;

    /* EVERY TAB IS OPEN, ALWAYS (owner, 2026-11-30: "אני יכול לעבור חופשי בין הלשוניות
       השונות גם אם לא סיימתי למלא"). What is unfinished is caught once, at the end, by the
       popup that says what is missing and where — see gapsPopup(). */
    if (step > reached) reached = step;
    el("gymIntakeTabs").innerHTML = steps
      .map(function (s, i) {
        var cls = i === step ? "on" : i < reached ? "done" : "";
        return (
          '<button type="button" data-gxstep="' + i + '"' +
          (cls ? ' class="' + cls + '"' : "") +
          ">" + esc(s.label) + "</button>"
        );
      })
      .join("");
    el("gymIntakeStep").textContent = "Step " + (step + 1) + " of " + steps.length;
    /* NOT ".ipane". That class belongs to the studio card, whose tab switcher hides every one of
       them on the page — so a gym pane wearing it drew itself perfectly and then disappeared
       (2026-09-30). Its own class, its own switcher. */
    el("gymIntakeBody").innerHTML = '<div class="gym-pane" data-pane="' + steps[step].id + '">' + PANES[step]() + "</div>";

    el("gxPrev").hidden = step === 0;
    var last = step === steps.length - 1;
    el("gxNext").hidden = last;
    el("gxCreate").hidden = !last;
    setErr("");
  }

  /**
   * What is missing, tab by tab — the whole list at once, never the first line alone.
   * The library's own check stays the final word (lib/gym-intake.js missing()); this only
   * says WHERE each answer is asked, so a click takes him there.
   */
  function gapRows() {
    var lib = L();
    var tabOf = {};
    lib.STEPS.forEach(function (s, i) { tabOf[s.id] = i; });
    var where = function (msg) {
      if (/name/i.test(msg)) return "gym_profile";
      if (/equipment|equipped/i.test(msg)) return "gym_equipment";
      if (/goal/i.test(msg)) return "gym_goals";
      if (/program around|nothing to report/i.test(msg)) return "gym_injuries";
      return "gym_schedule";
    };
    return lib.missing(state).map(function (msg) {
      var id = where(msg);
      var i = tabOf[id] || 0;
      return { step: i, tab: lib.STEPS[i].label, msg: msg };
    });
  }

  /** The popup over the card. null closes it. */
  function gapsPopup(rows) {
    var host = el("gymIntakeBody");
    if (!host) return;
    var old = host.querySelector(".sched-popup.gaps");
    if (old) old.parentNode.removeChild(old);
    if (!rows) return;
    host.insertAdjacentHTML("beforeend", window.SchedulePane.gapsHtml(rows, "gxGapsClose"));
  }

  /** One row, always in the DOM so the card cannot jump when it fills. */
  function setErr(msg) {
    var box = el("gymIntakeErr");
    if (box) box.textContent = msg || "";
  }

  /* ── reading the screen back into state ──────────────────────────────────── */

  function readPane() {
    var lib = L();
    var v = function (id) {
      var n = el(id);
      return n ? n.value : "";
    };
    var c = function (id) {
      var n = el(id);
      return !!(n && n.checked);
    };
    if (el("gxName")) {
      state.clientName = v("gxName");
      state.age = v("gxAge");
      state.gender = v("gxGender");
      state.bodyweight = v("gxWeight");
      state.experience = v("gxExperience");
      state.monthlyAmount = v("gxAmount");
      state.paymentMethod = v("gxPayMethod");
      state.outputLanguage = c("gxLangHe") ? "he" : "en";
    }
    if (el("gxFullyEquipped")) {
      state.fullyEquipped = c("gxFullyEquipped");
      lib.EQUIPMENT.forEach(function (r) {
        if (el("gxEq-" + r.id)) state.equipment[r.id] = c("gxEq-" + r.id);
      });
      lib.EXTRAS.forEach(function (r) {
        if (el("gxEx-" + r.id)) state.extras[r.id] = c("gxEx-" + r.id);
      });
    }
    if (el("gxsSessions")) {
      var sched = window.SchedulePane.read(document, "gxs", state, "gym");
      Object.assign(state, sched);
      var picked = "";
      lib.splitsFor(state.sessionsPerWeek).forEach(function (s) {
        if (c("gxSplit-" + s)) picked = s;
      });
      state.split = picked;
    }
    if (el("gxNoLimits")) {
      state.noLimits = c("gxNoLimits");
      lib.AVOID_DEFS.forEach(function (d) {
        if (el("gxAvoid-" + d.id)) state.avoid[d.id] = c("gxAvoid-" + d.id);
      });
      state.injuries = v("gxInjuries");
    }
    if (el("gxGoalHealth")) {
      state.goalHealth = c("gxGoalHealth");
      state.goalHypertrophy = c("gxGoalHyper");
      var picked = "";
      lib.EMPHASIS_DEFS.forEach(function (d) {
        if (c("gxEmphasis-" + d.id)) picked = d.id;
      });
      state.emphasis = picked;
      state.emphasisNote = v("gxEmphasisNote");
    }
  }

  /* ── the events ──────────────────────────────────────────────────────────── */

  /* LISTEN ON THE CARD ITSELF — not on the document, and not on the backdrop either.
     The card carries onclick="event.stopPropagation()" like every other modal here, so a click
     inside it never reaches the document OR the backdrop around it. Every button went dead the
     moment this became a floating card, and binding one level up did not fix it (2026-09-30).
     stopPropagation stops the climb to ancestors; it does not stop another listener on the same
     element, so the card is the one place a listener both survives every redraw of its contents
     and actually hears them. */
  function on(type, fn) {
    document.addEventListener("DOMContentLoaded", bind);
    bind();
    function bind() {
      var m = el("gymIntakeModal");
      var card = m && m.querySelector(".intake-workspace");
      if (!card || card["_gx_" + type]) return;
      card["_gx_" + type] = true;
      card.addEventListener(type, fn);
    }
  }

  on("change", function (ev) {
    var t = ev.target;
    if (!t || !t.id || !isOpen()) return;

    /* A tick that opens a question. Closing ERASES the answer — see the file header. */
    if (t.id === "gxFullyEquipped") {
      readPane();
      var wrap = el("gxEquipWrap");
      if (wrap) wrap.hidden = t.checked;
      if (t.checked) state.equipment = {};
      render();
      return;
    }
    if (t.id === "gxHasExtras") {
      readPane();
      if (!t.checked) state.extras = {};
      var ex = el("gxExtrasWrap");
      if (ex) ex.hidden = !t.checked;
      if (!t.checked) render();
      return;
    }
    if (t.id === "gxNoLimits") {
      readPane();
      /* Same rule as everywhere else in this card: closing ERASES. "Nothing to report" that
         still carried three ticked families underneath would be a lie in the packet. */
      if (t.checked) {
        state.avoid = {};
        state.injuries = "";
      }
      var lw = el("gxLimitsWrap");
      if (lw) lw.hidden = t.checked;
      if (t.checked) render();
      return;
    }
    /* THE SHARED SCHEDULE TAB. Every rule about what a change erases lives in the pane. */
    if (/^gxs/.test(t.id)) {
      readPane();
      var res = window.SchedulePane.change(document, "gxs", state, "gym", t.id, schedPopup);
      Object.assign(state, res.state);
      schedPopup = res.popup;
      /* The tree. A different number of sessions means the split that was chosen may no
         longer exist — and a split nobody chose must never survive into the packet. */
      var still = L().splitsFor(state.sessionsPerWeek);
      if (still.indexOf(state.split) < 0) state.split = "";
      render();
      return;
    }
  });

  on("click", function (ev) {
    var t = ev.target;
    if (!t) return;
    if (!isOpen()) return;

    if (t.id && /^gxs(ArEdit|PopDone|PopCancel)$/.test(t.id)) {
      readPane();
      var resC = window.SchedulePane.change(document, "gxs", state, "gym", t.id, schedPopup);
      Object.assign(state, resC.state);
      schedPopup = resC.popup;
      render();
      return;
    }
    var tab = t.closest ? t.closest("[data-gxstep]") : null;
    if (tab) {
      readPane();
      step = parseInt(tab.getAttribute("data-gxstep"), 10) || 0;
      render();
      return;
    }
    if (t.id === "gxNext") {
      readPane();
      step++;
      render();
      return;
    }
    if (t.id === "gxPrev") {
      readPane();
      step--;
      render();
      return;
    }
    if (t.id === "gxCreate") {
      readPane();
      var rows = gapRows();
      if (rows.length) {
        gapsPopup(rows);
        return;
      }
      setErr("");
      submit(L().normalize(state));
      return;
    }
    var go = t.closest ? t.closest("[data-gapgo]") : null;
    if (go) {
      gapsPopup(null);
      step = parseInt(go.getAttribute("data-gapgo"), 10) || 0;
      render();
      return;
    }
    if (t.id === "gxGapsClose") {
      gapsPopup(null);
      return;
    }
  });

  /* ── sending it to the gym brain ─────────────────────────────────────────── */

  /**
   * One call, and the button says so while it runs.
   *
   * A gym block is one week written once, so there is no progress bar to draw and no week-by-week
   * fill to narrate. What comes back is the month, plus whatever the check found — and the check's
   * findings go to the coach rather than being acted on automatically, because the coach is the
   * one carrying the responsibility (see lib/gym-brief.js).
   */
  /**
   * One call, with the duck on screen while it runs — and then the client's own tab.
   *
   * IT DOES NOT POP THE FINISHED MONTH UP IN A BOX. It used to, and the owner's answer on
   * seeing it (2026-10-03): "זה אמור להיות בלשונית הלקוח - לא ככה אנחנו עושים את זה", and he
   * was right twice over. A month in a read-only box is a month nobody can open a day of, so
   * the exercises were not clickable either. Every other kind of client in this module ends a
   * questionnaire the same way: the client exists, his tab is open, and the programme is in
   * it — editable, with the calendar, the pencil and the delivery link all where they always
   * are. There is nothing a preview could show that his own tab does not show better.
   *
   * What the check found travels with it and is drawn as a banner at the top of that tab.
   */
  function submit(answers) {
    var btn = el("gxCreate");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Building…";
    }
    buildOverlay(true);
    var url = typeof window.adminApiUrl === "function" ? window.adminApiUrl("/api/gym-coach") : "/api/gym-coach";
    var payload = { gymIntake: answers };
    /* A continuation tells the brain what came before — which exercises not to repeat, which
       muscle was short, and the week the last deload fell on. Without it block two is a coin
       toss that lands on block one (lib/gym-handoff.js). */
    if (continuing && continuing.handoff) payload.gymHandoff = continuing.handoff;
    if (typeof window.withAdminPassword === "function") payload = window.withAdminPassword(payload);
    var headers = typeof window.adminAuthHeaders === "function"
      ? window.adminAuthHeaders()
      : { "Content-Type": "application/json" };

    var done = function () {
      buildOverlay(false);
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Build the block";
      }
    };

    fetch(url, { method: "POST", headers: headers, body: JSON.stringify(payload) })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, status: r.status, j: j || {} };
        });
      })
      .then(function (x) {
        if (!x.ok || !x.j.ok) {
          done();
          setErr(x.j.error || "The coach could not build this block.");
          return;
        }
        /* The page that owns the client list decides what to do with a finished block; this
           card's job ends when it has one. */
        if (typeof window.gymIntakeSubmit === "function") {
          done();
          window.gymIntakeSubmit(answers, x.j);
          return;
        }
        window.gymLastBlock = x.j;
        /* A NEXT MONTH IS APPENDED, NOT A SECOND CLIENT. */
        if (continuing) {
          if (!window.ClientScreen || !window.ClientScreen.addGymBlock) {
            done();
            setErr("The clients screen has not loaded yet — try again in a moment.");
            return;
          }
          window.ClientScreen.addGymBlock(
            continuing,
            answers,
            (x.j.block && x.j.block.weeks) || [],
            { blocking: x.j.blocking || [], flags: x.j.flags || [], model: x.j.model || "" }
          ).then(function (r) {
            done();
            if (!r || !r.ok) {
              setErr((r && r.error) || "The block was written but could not be added.");
              return;
            }
            setErr("");
            closeGymIntake();
            if (typeof window.showHdrToast === "function") {
              window.showHdrToast(r.warn ? r.warn : "לבנה " + (r.blockIndex || "") + " נוספה ✓", r.warn ? "warn" : "ok");
            }
          });
          return;
        }
        if (!window.ClientScreen || !window.ClientScreen.createGym) {
          done();
          setErr("The clients screen has not loaded yet — try again in a moment.");
          return;
        }
        /* The money and the name are NOT in `answers` on purpose: that object is what goes to
           the brain, and what a client pays is none of its business. */
        var form = {
          clientName: state.clientName,
          clientGender: state.gender,
          monthlyAmount: state.monthlyAmount,
          paymentMethod: state.paymentMethod,
          outputLanguage: state.outputLanguage,
          gymIntake: answers,
        };
        window.ClientScreen.createGym(form, (x.j.block && x.j.block.weeks) || [], {
          blocking: x.j.blocking || [],
          flags: x.j.flags || [],
          model: x.j.model || "",
        }).then(function (r) {
          done();
          if (!r || !r.ok) {
            setErr((r && r.error) || "The block was written but the client could not be created.");
            return;
          }
          setErr("");
          closeGymIntake();
          if (typeof window.showHdrToast === "function") {
            window.showHdrToast(r.warn ? r.warn : "נוצר לקוח חדר כושר ✓", r.warn ? "warn" : "ok");
          }
        });
      })
      .catch(function (e) {
        done();
        setErr("Network error: " + String((e && e.message) || e).slice(0, 120));
      });
  }

  /** The thinking duck, over the card, while the brain writes. */
  function buildOverlay(on) {
    var overlay = el("gymBuildOverlay");
    var video = el("gymBuildVideo");
    var fallback = el("gymBuildFallback");
    if (!overlay) return;
    if (!on) {
      overlay.classList.remove("open");
      overlay.hidden = true;
      if (video) {
        try { video.pause(); } catch (ePause) {}
      }
      return;
    }
    overlay.hidden = false;
    overlay.classList.add("open");
    if (fallback) fallback.hidden = true;
    if (!video) return;
    /* A still duck is better than no duck: if the video will not play, show the picture. */
    var toPicture = function () {
      if (fallback) fallback.hidden = false;
      video.hidden = true;
    };
    try {
      video.muted = true;
      video.playsInline = true;
      video.loop = true;
      video.hidden = false;
      var played = video.play();
      if (played && typeof played.catch === "function") played.catch(toPicture);
    } catch (ePlay) {
      toPicture();
    }
  }


  /* ── the door in, and the door out ───────────────────────────────────────── */

  window.openGymIntake = function openGymIntake() {
    reset();
    var modal = el("gymIntakeModal");
    if (!modal) return;
    el("gymIntakeTitle").textContent = "New gym client";
    modal.classList.add("open");
    render();
  };

  /**
   * THE SAME QUESTIONNAIRE, FOR A MONTH THAT FOLLOWS ONE.
   *
   * It opens on HIS answers rather than on an empty form, because almost nothing about an
   * athlete changes between blocks — and the few things that do (a day moved, a machine that
   * broke, a goal that shifted) are exactly what the coach came here to change. The profile
   * tab is the same tab: a continuation is still allowed to correct a name or a price.
   *
   * What makes it a continuation is `continuing`, and the only thing that reads it is the
   * build: a first block creates a client, a continuation appends a block to one.
   *
   * @param {object} o {programId, version, answers, handoff, clientName, ...}
   */
  window.openGymBlockFor = function openGymBlockFor(o) {
    var src = o && typeof o === "object" ? o : {};
    if (!src.programId) return;
    reset();
    var modal = el("gymIntakeModal");
    if (!modal) return;
    continuing = {
      programId: String(src.programId),
      version: parseInt(src.version, 10) || 0,
      handoff: src.handoff && typeof src.handoff === "object" ? src.handoff : null,
    };
    /* His answers, as they were last time. normalize() fills whatever is missing. */
    var lib = L();
    if (lib && src.answers) {
      var v = lib.normalize(src.answers);
      Object.keys(v).forEach(function (k) {
        if (v[k] !== undefined && v[k] !== null) state[k] = v[k];
      });
    }
    if (src.clientName) state.clientName = String(src.clientName);
    if (src.monthlyAmount !== undefined) state.monthlyAmount = src.monthlyAmount;
    if (src.paymentMethod !== undefined) state.paymentMethod = src.paymentMethod;
    if (src.outputLanguage) state.outputLanguage = src.outputLanguage === "he" ? "he" : "en";
    el("gymIntakeTitle").textContent =
      "לבנה בהמשך · " + (src.clientName || "") +
      (continuing.handoff && continuing.handoff.nextStartWeek
        ? " · שבועות " + continuing.handoff.nextStartWeek + " ואילך"
        : "");
    modal.classList.add("open");
    render();
  };
  window.closeGymIntake = function closeGymIntake() {
    var modal = el("gymIntakeModal");
    if (modal) modal.classList.remove("open");
  };
  /* For tests and for the page that will save it. */
  window.gymIntakeAnswers = function gymIntakeAnswers() {
    readPane();
    return L().normalize(state);
  };
  window.gymIntakePacket = function gymIntakePacket() {
    readPane();
    return L().buildGymPacket(state);
  };
})();
