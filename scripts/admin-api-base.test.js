/**
 * Admin API base — GitHub Pages must reach Vercel, not github.io/api.
 * Run: node scripts/admin-api-base.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const adminHtml = fs.readFileSync(path.join(root, "admin.html"), "utf8");
const claimHtml = fs.readFileSync(path.join(root, "claim.html"), "utf8");
const fixedJs = fs.readFileSync(path.join(root, "admin-fixed-intake.js"), "utf8");

const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

ok("admin defines getAdminApiBase", /function getAdminApiBase\(\)/.test(adminHtml));
ok("admin defines adminApiUrl", /function adminApiUrl\(path\)/.test(adminHtml));
ok("admin defines pagesAbsoluteUrl", /function pagesAbsoluteUrl\(path\)/.test(adminHtml));
ok(
  "github.io routes to mama-wod.vercel.app",
  /github\.io[\s\S]{0,200}mama-wod\.vercel\.app\/api\/event/.test(adminHtml)
);
ok("no bare fetch /api/ in admin.html", !/fetch\("\/api\//.test(adminHtml));
ok("fixed intake uses adminApiUrl for coach", /fetch\(adminApiUrl\("\/api\/personal-coach"\)/.test(fixedJs));
ok("fixed intake uses adminApiUrl for handoff", /fetch\(adminApiUrl\("\/api\/admin-handoff"\)/.test(fixedJs));
/* The claim page builds its URL before fetching it now — it may carry a code — so what
   matters is that the base comes from adminApiUrl and never from a bare path. */
ok("claim builds its URL with adminApiUrl", /adminApiUrl\("\/api\/admin-handoff/.test(claimHtml));
ok("claim never fetches a bare /api path", !/fetch\("\/api\//.test(claimHtml));
/* 24.1 (owner, 2026-11-29): the public app never talks to the admin. The in-app coach that
   pushed snapshots and pulled admin edits has been off since 21.7; in 24.1 its doors were
   shut and their helpers removed. Inverted rather than deleted, so re-opening a door fails
   the suite and says why. */
ok("the app has no admin snapshot helper", !/function pprogAdminSnapshotUrl/.test(indexHtml));
ok("athlete snapshot push is not relative /api", !/fetch\("\/api\/admin-snapshot"/.test(indexHtml));
ok("the app never fetches the admin snapshot endpoint", !/admin-snapshot"/.test(indexHtml.replace(/\/\*[\s\S]*?\*\//g, "")));
ok(
  "handoff links use pagesAbsoluteUrl",
  /pagesAbsoluteUrl\(d\.path\)/.test(adminHtml) || /pagesAbsoluteUrl\(linkPath\)/.test(fixedJs)
);

console.log("All admin API base checks passed.");
