/**
 * POL-027 — floor/BW baseline + additive equipment + Enhancement Grammar.
 * Run: node scripts/pol027-equipment-baseline.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const policy = require("../lib/coach-policy.js");
const foundation = require("../lib/coach-foundation-brief.js");
const pc = fs.readFileSync(path.join(root, "api/personal-coach.js"), "utf8");
const rules = fs.readFileSync(
  path.join(root, "experiments/personal-coach/coach-policy-rules.md"),
  "utf8"
);
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

ok("POL-027 in rules md", /POL-027/.test(rules));
ok("POL-027 in synced policy js", /POL-027/.test(policy));
ok("enhancement / additive language", /ENHANCEMENT|ADDITIVE|additive/i.test(policy));
ok("baseline burpee/lunge in policy", /burpee/i.test(policy) && /lunge/i.test(policy));
ok("full pool markers", /Cossack|Hollow|Mountain climber|Jumping jack/i.test(policy));
ok("combine / grammar in policy", /Enhancement Grammar|loaded-variation tree/i.test(policy));
ok("DB case-study tree", /goblet\/front-rack|burpee-over-DB/i.test(policy));
ok("never closed whitelist", /never a closed whitelist/i.test(policy));
ok("do not re-ask equipment", /Do \*\*not\*\* re-ask equipment|do not re-ask equipment/i.test(rules));

const grammarMatch = rules.match(
  /4\. \*\*Enhancement Grammar[\s\S]*?(?=\n  5\. \*\*)/
);
ok("grammar block present", !!grammarMatch);
ok(
  "grammar ≤1500 chars (Budget ceiling)",
  grammarMatch && grammarMatch[0].length <= 1500
);
console.log("    grammar_chars:", grammarMatch ? grammarMatch[0].length : 0);

ok("POL-027 in foundation brief", /POL-027/.test(foundation));
ok(
  "foundation is summary not full table",
  /Enhancement Grammar lives in COACH POLICY/i.test(foundation) &&
    !/burpee-over-DB/i.test(foundation)
);
ok(
  "programming core points to grammar",
  /Enhancement Grammar|loaded-variation tree/i.test(pc)
);
ok(
  "programming core does not duplicate full inventory table",
  !/\*\*Odd object\*\*:|\*\*Med\/Slam\*\*:/.test(pc)
);
/* AGREEMENT, NOT A VALUE. A literal pin here is how a version freezes: it passes while
   the number goes stale, and the badge then lies about which brain is serving. Assert
   the app and the API name the SAME coach (owner, after the admin badge sat at 5.1 for
   two releases). */
/* 24.2: the coach left the public app, so the agreement that matters is the admin's badge,
   which is where the coach lives now. */
ok("the admin and the API name the same coach", (function () {
  var admin = fs.readFileSync(path.join(root, "admin.html"), "utf8");
  var a = (admin.match(/LIVE_COACH_VERSION = "([\d.]+)"/) || [])[1];
  var b = (pc.match(/COACH_VERSION = "([\d.]+)"/) || [])[1];
  return !!a && a === b;
})());
ok(
  "lift kg not equipment permission",
  /Lift \/ skill numbers ≠ equipment permission|lift\/skill kg numbers are capability only/i.test(
    rules + policy + pc
  )
);
ok("generic anti pattern-dominance", /single-pattern dominance|pattern coverage \+ anti-spam/i.test(rules + policy) && /repeated identical couplet\/triplet|single-pattern dominance/i.test(rules + policy + pc));
ok("weekly lunge + wall coverage", /lunge-family/i.test(rules) && /wall-sit|wall pattern/i.test(rules));
ok("no movement-specific thruster anti-spam wording", !/do not thruster-spam|avoid thruster-spam|no thruster-spam/i.test(rules + pc));
ok("trainingSetup in programming memory", /trainingSetup: profile\.trainingSetup/.test(pc));
/* 24.2: the athlete payload was built by the in-app coach, deleted from index.html. */
ok("generate_block no barbell DL steer", !/Deadlift then Front Squat/i.test(pc));

/* Chat path must not get the full grammar table via a dedicated chat inject */
ok(
  "no chat-only full grammar dump marker",
  !/CHAT ENHANCEMENT GRAMMAR TABLE/i.test(pc)
);

console.log("All POL-027 equipment-baseline checks passed.");
