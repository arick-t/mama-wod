/**
 * Admin push-upgrade offer ("עדכון בדחיפה") — remaining brick days only.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Push = require("../lib/coach-push-upgrade");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

const admin = fs.readFileSync(path.join(__dirname, "..", "admin.html"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const snap = fs.readFileSync(
  path.join(__dirname, "..", "scripts/lib/admin/admin-snapshot.js"),
  "utf8"
);
const pc = fs.readFileSync(path.join(__dirname, "..", "api/personal-coach.js"), "utf8");
const caps = fs.readFileSync(path.join(__dirname, "..", "lib/coach-cost-caps.js"), "utf8");

ok("modes soft + remaining_rebuild", Push.normalizeMode("soft") === "soft");
ok(
  "premium maps to remaining_rebuild",
  Push.normalizeMode("premium") === "remaining_rebuild"
);
ok("compare newer", Push.compareCoachVersions("2.3.2", "2.3") > 0);
ok("empty plan is older", Push.isCoachNewerThanPlan("2.3.2", ""));
ok("same plan not newer", !Push.isCoachNewerThanPlan("2.3.2", "2.3.2"));
ok("build soft offer", Push.buildPendingOffer({ mode: "soft", targetCoachVersion: "2.3.2" }));
ok(
  "build full offer",
  Push.buildPendingOffer({ mode: "remaining_rebuild", targetCoachVersion: "2.3.2" }).mode ===
    "remaining_rebuild"
);
ok(
  "prompt remaining-only",
  /remaining days|ONLY remaining/i.test(
    Push.revisePromptForMode("remaining_rebuild", "2.3.2", "2026-08-11")
  )
);
ok(
  "prompt forbids new brick",
  /Do NOT start a new brick/i.test(Push.revisePromptForMode("soft", "2.3.2", "2026-08-11"))
);

ok("admin push button removed", !admin.includes("עדכון בדחיפה") && !admin.includes("btn-push-upgrade"));
ok("admin green synced label", admin.includes("סונכרן") && admin.includes("adminBlockSyncStatus"));
ok("admin push beside block title", admin.includes("ath-block-panel-head"));
ok("admin push head adjacent layout", /ath-block-panel-head\{[^}]*justify-content:\s*flex-start/.test(admin));
/* The number is asserted as AGREEMENT, never as a literal. A pin like "5.4" here is
   how the badge sat on 5.1 for two releases while three shipped past it: the number
   could not move without editing tests, so every release skipped it
   (owner, 2026-09-14; the same trap one level over, 2026-09-16). */
function adminVersionAgrees(src) {
  var badge = (src.match(/var ADMIN_UI_VERSION = "([\d.]+)"/) || [])[1];
  var title = (src.match(/<title>DUCK-WOD Admin . ([\d.]+)</) || [])[1];
  return !!badge && badge === title;
}
ok("the admin label and the badge say the same number", adminVersionAgrees(admin));
/* Both numbers on the badge, and the coach one is whatever the page is wired to. */
ok("admin shows Coach beside Admin", /Admin \d+\.\d+/.test(admin) &&
  (admin.match(/Coach (\d+\.\d+)/) || [])[1] ===
    (admin.match(/var LIVE_COACH_VERSION = "([\d.]+)"/) || [])[1]);
ok("old עדכן button removed", !admin.includes("btn-update-block"));
ok("admin push-upgrade UI gone", !admin.includes("sendPushUpgradeOffer") && !admin.includes("getPushUpgradeGate"));
ok("admin action API", snap.includes('action === "admin_push_upgrade_offer"'));
ok("athlete pull API", snap.includes('action === "athlete_pull_push_offer"'));
ok("athlete resolve API", snap.includes('action === "athlete_resolve_push_offer"'));
ok("preserve pending on snapshot write", snap.includes("pendingPushUpgrade: existing.pendingPushUpgrade"));
/* 24.2: the client half of the push offer lived in the in-app coach, deleted from index.html.
   The public app never talks to the admin (24.1), so it must not come back. */
ok("the public app carries no push-offer client", !/pprogMaybePullPushUpgradeOffer|pprogAcceptPushUpgradeOffer|pprog-push-upgrade-card|pushUpgradeOfferId/.test(index));
ok("personal-coach verifies offer", pc.includes("adminPushOfferVerified"));
ok("personal-coach push prompt", pc.includes("pushUpgradeMode"));
ok("cost caps respect admin push", caps.includes("adminPushOfferVerified"));
ok("no auto on version bump still in API", pc.includes("Never auto-rebuild because COACH_VERSION"));

console.log("All admin push-upgrade checks passed.");
