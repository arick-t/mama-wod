/**
 * The mechanical check on a returned brick — what a machine can be CERTAIN about.
 *
 * WHY IT EXISTS. POL-027 already says "never invent missing machines/rigs/ropes/rings", and it
 * was sent, in full, in the prompt that produced עודד מכינה's first brick. The brick came back
 * with ring rows, single-unders, 50cm box jumps and a rower — none of which exist in that room —
 * and 22.5 kg dumbbells against a 15 kg ceiling. The doctrine was never missing. It had no teeth,
 * because the room arrived as a paragraph and a paragraph cannot be checked.
 *
 * Now it arrives as an inventory (lib/equipment-catalog.js), so the same sentence becomes a
 * testable fact, and this file is what tests it.
 *
 * TWO OUTPUTS, AND THE LINE BETWEEN THEM IS THE WHOLE DESIGN (owner, 2026-09-14):
 *
 *   blocking  things a machine is CERTAIN about. A movement whose implement was never ticked. A
 *             load above a stated ceiling. A week with no bodyweight work in it at all. A session
 *             count that is not the count that was asked for. These go back to the coach with the
 *             brick in hand and the list of violations — they are not shown to the owner as advice
 *             he has to act on, because there is nothing to weigh.
 *
 *   flags     things that need judgement. Whether a session actually matches the shape the owner
 *             described is not countable, and a warning that is sometimes wrong teaches people to
 *             ignore the ones that are right (the dosage rule, owner 2026-09-05).
 *
 * NOTHING HERE CAN BLOCK A BODYWEIGHT MOVEMENT. Equipment is additive (POL-027): the catalogue
 * says what a movement REQUIRES, never what the coach may write, and a week built with no
 * equipment-free work in it is itself a violation — the check runs in both directions. The owner
 * asked for that guard by name: "אסור בטעות שנשכח את הדברים שלא צריך ציוד בשבילם".
 *
 * NO MODEL CALL. NO COST. Pure functions over the returned JSON.
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./equipment-catalog.js"));
  } else {
    root.CoachBrickCheck = factory(root.EquipmentCatalog);
  }
})(typeof self !== "undefined" ? self : this, function (Catalog) {
  "use strict";

  var DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  /* Enough to act on, few enough to read. The same ceiling the flags use. */
  var MAX_VIOLATIONS = 12;

  function isObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  /**
   * Everything a part says, in the language a machine can read.
   *
   * `linesEn` when it is there — the English kept out of sight beside a Hebrew screen —
   * and the shown lines otherwise. Every check in this file reads a part through here,
   * so none of them can go blind when the product speaks Hebrew (owner, 2026-09-16).
   */
  function partText(part) {
    var en = part && part.linesEn;
    var lines = (Array.isArray(en) && en.length ? en : (part && part.lines)) || [];
    return String((part && (part.titleEn || part.title)) || "") + " " + lines.join(" ");
  }

  function isRestPart(part) {
    return /rest day/i.test(String((part && part.title) || ""));
  }

  /** Every written line of the brick, each tagged with where it came from. */
  function walkLines(block) {
    var out = [];
    var weeks = (block && block.weeks) || [];
    weeks.forEach(function (w, wi) {
      var idx = w.weekIndex || w.weekNumber || wi + 1;
      var days = (w && w.days) || {};
      DAY_KEYS.forEach(function (d) {
        var parts = (days[d] || {}).parts || [];
        parts.forEach(function (p) {
          if (isRestPart(p)) return;
          /* THE ENGLISH, WHEN THERE IS A SEPARATE COPY OF IT.
             A programme written for a Hebrew-speaking room shows Hebrew and nothing else
             — "10 מתח" reads better than "10 מתח (Pullup)" and the owner asked for the
             brackets gone. The English then lives in `linesEn`, out of sight, and THIS is
             what reads it: a check that can only see English would otherwise go blind the
             moment the product speaks Hebrew, which is how a whole week of sit-ups
             written "22 כפיפות בטן" was reported as having no bodyweight work in it
             (owner, 2026-09-16). */
          var shown = (p && p.lines) || [];
          var lines = Array.isArray(p && p.linesEn) && p.linesEn.length ? p.linesEn : shown;
          lines.forEach(function (line) {
            if (String(line || "").trim()) {
              out.push({ week: idx, day: d, text: String(line), part: p });
            }
          });
          if (!lines.length && p && p.title) {
            out.push({ week: idx, day: d, text: String(p.titleEn || p.title), part: p });
          }
        });
      });
    });
    return out;
  }

  function available(list, id) {
    var row = isObj(list) && isObj(list[id]) ? list[id] : null;
    /* FLOOR, WALL AND BODYWEIGHT ARE NEVER ASKED (POL-027), so an "always" item that nobody
       ticked is available — unless somebody explicitly said there is none. Treating the
       unasked wall as missing flagged every wall walk and handstand push-up as equipment that
       "does not exist here" (owner's demo test, 2026-11-30). */
    var item = Catalog.byId ? Catalog.byId(id) : null;
    if (item && item.group === "always") return !(row && row.have === false);
    return !!(row && row.have);
  }

  function answered(list) {
    if (!isObj(list)) return false;
    return Object.keys(list).some(function (k) {
      return list[k] && list[k].have;
    });
  }

  /**
   * Equipment. A group from requiredFor() is satisfied when ANY of its members is ticked, so a
   * goblet squat passes in a room with dumbbells and no kettlebells.
   */
  function equipmentViolations(lines, list, place) {
    var out = [];
    var seen = {};
    lines.forEach(function (l) {
      var groups = Catalog.requiredFor(l.text);
      groups.forEach(function (group) {
        var ok = group.some(function (id) {
          return available(list, id);
        });
        if (ok) return;
        /* One violation per missing implement, not one per line: the coach needs to know the
           rower does not exist, not to read it nine times. */
        var key = group.join("|");
        if (seen[key]) {
          seen[key].count++;
          return;
        }
        seen[key] = {
          kind: "equipment",
          need: group,
          count: 1,
          place: place || "",
          where: "W" + l.week + " " + l.day,
          example: l.text.slice(0, 90),
        };
        out.push(seen[key]);
      });
    });
    return out;
  }

  /**
   * Ceilings. Only a number the text itself states, compared with a ceiling the owner himself
   * typed — no inference, in either direction. This is the check that would have stopped 22.5 kg
   * in a room whose dumbbells stop at 15.
   */
  function ceilingViolations(lines, list, place) {
    var out = [];
    var seen = {};
    lines.forEach(function (l) {
      var groups = Catalog.requiredFor(l.text);
      var kgs = [];
      var re = /(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos)\b/gi;
      var m;
      while ((m = re.exec(l.text))) kgs.push(parseFloat(m[1]));
      if (!kgs.length) return;
      var heaviest = Math.max.apply(null, kgs);
      groups.forEach(function (group) {
        /* Ambiguous groups are skipped on purpose. "Goblet squat 20kg" may be a dumbbell or a
           kettlebell, and blocking against the lower of two ceilings would be a guess. */
        if (group.length !== 1) return;
        var item = Catalog.byId(group[0]);
        var row = isObj(list) && isObj(list[group[0]]) ? list[group[0]] : null;
        if (!item || item.ceiling !== "kg" || !row || !row.have || !row.cap) return;
        if (heaviest <= row.cap) return;
        var key = group[0];
        if (seen[key]) {
          seen[key].count++;
          return;
        }
        seen[key] = {
          kind: "ceiling",
          need: group,
          cap: row.cap,
          wrote: heaviest,
          count: 1,
          place: place || "",
          where: "W" + l.week + " " + l.day,
          example: l.text.slice(0, 90),
        };
        out.push(seen[key]);
      });
    });
    return out;
  }

  /**
   * A percentage of a maximum nobody has.
   *
   * THE one thing the owner rewrote by hand, line by line, in the first real studio
   * brick: "75% 1RM", "78%", "82-85%" written for seventeen-year-olds who had never
   * tested a lift. LOAD BASIS says it in the prompt and the prompt was obeyed in every
   * other respect and not in this one — so it is checked here too, where it is certain
   * (owner, 2026-09-15).
   *
   * Certain because the caller only passes false when there is genuinely no number: a
   * room never has one, and a person who reported lifts is allowed percentages and is
   * never checked here at all.
   */
  function percentViolations(lines, allowed) {
    if (allowed !== false) return [];
    var out = [];
    var seen = null;
    lines.forEach(function (l) {
      /* A load percentage, not a stray number: 30-100 and written as a percentage. */
      var m = /(?:^|[^0-9])([3-9][0-9]|100)%/.exec(String(l.text || ""));
      if (!m) return;
      if (seen) {
        seen.count++;
        return;
      }
      seen = {
        kind: "percent",
        wrote: m[1] + "%",
        count: 1,
        where: "W" + l.week + " " + l.day,
        example: l.text.slice(0, 90),
      };
      out.push(seen);
    });
    return out;
  }

  /**
   * The floor, in the other direction. A whole week with no equipment-free movement in it means
   * the coach read the inventory as a menu and forgot the pool that is always open.
   */
  function bodyweightViolations(block) {
    var out = [];
    var weeks = (block && block.weeks) || [];
    weeks.forEach(function (w, wi) {
      var idx = w.weekIndex || w.weekNumber || wi + 1;
      var days = (w && w.days) || {};
      var found = false;
      var wrote = false;
      DAY_KEYS.forEach(function (d) {
        ((days[d] || {}).parts || []).forEach(function (p) {
          if (isRestPart(p)) return;
          wrote = true;
          if (Catalog.hasBodyOnly(partText(p))) found = true;
        });
      });
      /* An empty week is a different problem and not this check's business. */
      if (wrote && !found) {
        out.push({ kind: "bodyweight", where: "W" + idx, count: 1 });
      }
    });
    return out;
  }

  /**
   * The count that was asked for. Countable, and therefore blocking — the owner asked for three
   * sessions with no weekdays attached and received four, hung on weekdays, every week.
   */
  function sessionCountViolations(block, want) {
    var out = [];
    var n = parseInt(want, 10);
    if (!(n > 0)) return out;
    var weeks = (block && block.weeks) || [];
    weeks.forEach(function (w, wi) {
      var idx = w.weekIndex || w.weekNumber || wi + 1;
      var days = (w && w.days) || {};
      var count = 0;
      DAY_KEYS.forEach(function (d) {
        var parts = (days[d] || {}).parts || [];
        var working = parts.filter(function (p) {
          return !isRestPart(p);
        });
        if (working.length) count++;
      });
      if (count !== n) {
        out.push({ kind: "sessions", where: "W" + idx, wrote: count, want: n, count: 1 });
      }
    });
    return out;
  }

  /**
   * A session written on a day the athlete does not train.
   *
   * An individual's week is pinned to weekdays — they train Monday, Wednesday and
   * Saturday — so a session on Tuesday is not a judgement call, it is a session they
   * cannot attend. The session COUNT is deliberately not checked for a person: an active
   * recovery day and an extra session the athlete asked for (POL-026) are both legitimate
   * reasons for a week to hold more than the days they named, and a blocking violation
   * that is sometimes wrong is worse than none (owner, 2026-09-15).
   *
   * The recovery day is allowed for exactly that reason: the athlete asked for it.
   */
  function offDayViolations(block, allowedDays) {
    var out = [];
    var allow = Array.isArray(allowedDays)
      ? allowedDays.filter(function (d) {
          return DAY_KEYS.indexOf(d) >= 0;
        })
      : [];
    if (!allow.length) return out;
    var seen = {};
    var weeks = (block && block.weeks) || [];
    weeks.forEach(function (w, wi) {
      var idx = w.weekIndex || w.weekNumber || wi + 1;
      var days = (w && w.days) || {};
      DAY_KEYS.forEach(function (d) {
        if (allow.indexOf(d) >= 0) return;
        var parts = (days[d] || {}).parts || [];
        var working = parts.filter(function (p) {
          return !isRestPart(p);
        });
        if (!working.length) return;
        if (seen[d]) {
          seen[d].count++;
          return;
        }
        seen[d] = { kind: "offday", day: d, count: 1, where: "W" + idx + " " + d, allow: allow.slice() };
        out.push(seen[d]);
      });
    });
    return out;
  }

  /**
   * THE OTHER HALF OF THE SAME FACT: a day they DO train, left without a session.
   *
   * offDayViolations above catches work written on a day they do not train. The mirror was
   * missing, and on 2026-10-05 two real athletes were handed a month with a session short:
   * one said Sun/Tue/Thu/Sat and got Tue/Thu/Sat for two weeks running, with Sunday written
   * out as "REST DAY" — a day he had named. The prompt told the brain plainly ("Training
   * days: Sun, Tue, Thu, Sat"); it wrote a rest day anyway.
   *
   * NARROW ON PURPOSE: only a day written out as an EXPLICIT REST DAY counts. A day merely
   * left empty is not flagged, because that would be a session COUNT check — and the owner
   * ruled on 2026-09-15 that an individual's count is deliberately not policed: an active
   * recovery day and an extra session he asked for are both legitimate. Writing "REST DAY" on
   * a weekday the athlete named is a different thing: it is not a quieter week, it is a direct
   * contradiction of a fact he gave us.
   *
   * And only in a week that HAS work in it — a week nobody has written yet is still being
   * filled, and flagging it would fire on every build while the fill runs.
   */
  function missingDayViolations(block, allowedDays) {
    var out = [];
    var allow = Array.isArray(allowedDays)
      ? allowedDays.filter(function (d) {
          return DAY_KEYS.indexOf(d) >= 0;
        })
      : [];
    if (!allow.length) return out;
    var seen = {};
    var weeks = (block && block.weeks) || [];
    weeks.forEach(function (w, wi) {
      var idx = w.weekIndex || w.weekNumber || wi + 1;
      var days = (w && w.days) || {};
      var worked = DAY_KEYS.filter(function (d) {
        return ((days[d] || {}).parts || []).filter(function (p) {
          return !isRestPart(p);
        }).length;
      });
      if (!worked.length) return;
      allow.forEach(function (d) {
        if (worked.indexOf(d) >= 0) return;
        /* Explicitly rested, not merely unwritten. See the note above. */
        var parts = (days[d] || {}).parts || [];
        if (!parts.length || !parts.some(isRestPart)) return;
        if (seen[d]) {
          seen[d].count++;
          return;
        }
        seen[d] = { kind: "missingday", day: d, count: 1, where: "W" + idx + " " + d, allow: allow.slice() };
        out.push(seen[d]);
      });
    });
    return out;
  }

  function sentence(v) {
    if (v.kind === "equipment") {
      return (
        v.need.join(" or ") +
        " is NOT available " + (v.place ? "at " + v.place : "here") + ", and was prescribed" +
        (v.count > 1 ? " " + v.count + " times" : "") +
        " (" + v.where + ": \"" + v.example + "\"). Rewrite those lines with what the place has."
      );
    }
    if (v.kind === "ceiling") {
      return (
        v.need[0] +
        " tops out at " + v.cap + " kg " + (v.place ? "at " + v.place : "here") +
        ", and " + v.wrote + " kg was prescribed" +
        (v.count > 1 ? " " + v.count + " times" : "") +
        " (" + v.where + ": \"" + v.example + "\"). Nothing heavier exists."
      );
    }
    if (v.kind === "percent") {
      return (
        "A percentage of a 1RM was prescribed (" + v.wrote + ")" +
        (v.count > 1 ? " " + v.count + " times" : "") +
        " (" + v.where + ": \"" + v.example + "\") and NOBODY HERE HAS A TESTED MAXIMUM. " +
        "A percentage has nothing to be a percentage of. Prescribe effort instead: an effort " +
        "out of ten for strength and the olympic lifts, reps in reserve for gymnastics."
      );
    }
    if (v.kind === "bodyweight") {
      return (
        v.where +
        " contains no bodyweight or floor movement at all. Equipment ADDS to that pool, it never " +
        "replaces it (POL-027): put real bodyweight work back into the week."
      );
    }
    if (v.kind === "offday") {
      return (
        "A session is written on " + v.day.toUpperCase() + ", which is not a day this athlete " +
        "trains" + (v.count > 1 ? " (" + v.count + " weeks)" : "") + " (" + v.where + "). They " +
        "train " + v.allow.join(", ").toUpperCase() + " — move the work onto those days."
      );
    }
    if (v.kind === "missingday") {
      return (
        v.day.toUpperCase() + " is written as a REST DAY, and it is a day this athlete trains" +
        (v.count > 1 ? " (" + v.count + " weeks)" : "") + " (" + v.where + "). They train " +
        v.allow.join(", ").toUpperCase() + " — put a session on it, or move the rest to a day off."
      );
    }
    if (v.kind === "sessions") {
      return (
        v.where + " has " + v.wrote + " sessions, and " + v.want + " were asked for. " +
        "Write exactly " + v.want + "."
      );
    }
    return "";
  }

  /**
   * @param {object} block        the BLOCK_JSON as returned
   * @param {object} [ctx]        { equipmentList, sessionsPerWeek, sessionTypes,
   *                                 secondary: { days, equipmentList },
   *                                 trainingDays: the weekdays an individual actually trains,
   *                                 percentagesAllowed: false when no maximum was ever tested }
   * @returns {{blocking: string[], flags: string[], violations: object[]}}
   */
  function checkBrick(block, ctx) {
    var c = isObj(ctx) ? ctx : {};
    var result = { blocking: [], flags: [], violations: [] };
    if (!block || !Array.isArray(block.weeks) || !Catalog) return result;

    var lines = walkLines(block);
    var list = c.equipmentList;
    var violations = [];

    /* TWO PLACES, TWO LISTS. An athlete who trains in a box on weekdays and a garage on
       Saturday has two inventories, and a day belongs to exactly one of them. Judging the
       garage's Saturday against the box's list is how a rower gets written into a room
       that has none — which is the same failure as עודד's, one level down (owner,
       2026-09-15). The split applies only when the second place was really answered:
       days named AND a list ticked. */
    var second = isObj(c.secondary) ? c.secondary : null;
    var secondDays = second && Array.isArray(second.days)
      ? second.days.filter(function (d) {
          return DAY_KEYS.indexOf(d) >= 0;
        })
      : [];
    var secondList = second ? second.equipmentList : null;
    var split = secondDays.length > 0 && answered(secondList);
    var firstLines = split
      ? lines.filter(function (l) {
          return secondDays.indexOf(l.day) < 0;
        })
      : lines;

    /* Every equipment check is skipped when the checklist was never filled. An intake answered
       before the list existed must not be read as "this place owns nothing" — real clients have
       hand-written programmes and an unanswered form is not a claim about their gym. */
    if (answered(list)) {
      violations = violations.concat(equipmentViolations(firstLines, list, split ? "the first place" : ""));
      violations = violations.concat(ceilingViolations(firstLines, list, split ? "the first place" : ""));
    }
    if (split) {
      var secondLines = lines.filter(function (l) {
        return secondDays.indexOf(l.day) >= 0;
      });
      violations = violations.concat(equipmentViolations(secondLines, secondList, "the second place"));
      violations = violations.concat(ceilingViolations(secondLines, secondList, "the second place"));
    }
    violations = violations.concat(percentViolations(lines, c.percentagesAllowed));
    violations = violations.concat(bodyweightViolations(block));
    violations = violations.concat(sessionCountViolations(block, c.sessionsPerWeek));
    violations = violations.concat(offDayViolations(block, c.trainingDays));
    violations = violations.concat(missingDayViolations(block, c.trainingDays));

    result.violations = violations.slice(0, MAX_VIOLATIONS);
    result.blocking = result.violations.map(sentence).filter(Boolean);

    /* Judgement, and therefore never blocking: a machine can count the sessions but cannot read
       whether session three is "a long metcon with no strength piece". */
    var types = Array.isArray(c.sessionTypes)
      ? c.sessionTypes.filter(function (t) {
          return String(t || "").trim();
        })
      : [];
    if (types.length) {
      result.flags.push(
        "Check each session against the " + types.length + " shapes you described — that is the " +
          "one thing the server cannot verify for you."
      );
    }
    return result;
  }

  return {
    MAX_VIOLATIONS: MAX_VIOLATIONS,
    checkBrick: checkBrick,
    walkLines: walkLines,
  };
});
