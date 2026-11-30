/**
 * Smoke test: Done finishFeedback must survive normalize-shaped day rebuilds.
 * Run: node scripts/finish-feedback-persist.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const norm = fs.readFileSync(path.join(__dirname, "..", "lib", "normalize-pprog-block.js"), "utf8");
const display = fs.readFileSync(path.join(__dirname, "..", "lib", "pprog-display.js"), "utf8");

function mustInclude(label, re, src) {
  assert.ok(re.test(src || html), "missing: " + label);
  console.log("ok —", label);
}

mustInclude(
  "normalize preserves finishFeedback from day or prev",
  /pprogNormalizeFinishFeedback\(day && day\.finishFeedback\)\s*\|\|\s*pprogNormalizeFinishFeedback\(prev && prev\.finishFeedback\)/,
  norm
);
/* 24.2: the in-app "how was this workout?" sheet, and the device-side stamps behind it, were
   deleted from index.html with the in-app coach. What survives is shared: the block normalizer
   above keeps a stamp through a rebuild, and the display below shows it. */
assert.ok(!/pprogFinishSubmitting|pprogFinishOverlay|pprogRehydrateFinishStampsFromLearning/.test(html),
  "the public app carries the old finish sheet again");
console.log("ok — the public app no longer carries the old finish sheet");
mustInclude(
  "Reported stamp UI",
  /Reported ✓/,
  display
);

console.log("All finishFeedback persist checks passed.");
