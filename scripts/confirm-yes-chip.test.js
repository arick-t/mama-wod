/**
 * Confirm? → one-tap כן chip (client UX).
 * Run: node scripts/confirm-yes-chip.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

/* 24.2: the one-tap "כן" chip belonged to the in-app coach chat, deleted from index.html with
   the rest of the in-app coach. Nothing replaced it in the public app, and nothing should. */
ok("the public app carries no coach chat chip", !/pprogShouldShowConfirmYesChip|sendPprogConfirmYes|pprog-confirm-yes-btn/.test(index));

console.log("All Confirm? כן-chip checks passed.");
