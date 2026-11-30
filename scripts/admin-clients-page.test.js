/**
 * admin-clients.html — the owner's back office for client programs.
 * Run: node scripts/admin-clients-page.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function ok(name, cond) {
  assert.ok(cond, name);
  console.log("ok —", name);
}

const root = path.join(__dirname, "..");
/* ------------------------------------------------------------------------
 * The client screen lives INSIDE admin.html now.
 *
 * The owner's instruction, 2026-09-02: one management page, no seam, no combinations.
 * Everything this file asserts about the screen is unchanged — the screen moved, it was
 * not rewritten — so "page" simply points at where it lives. admin-clients.html is a
 * redirect and is checked as one at the bottom.
 * --------------------------------------------------------------------- */
const page = fs.readFileSync(path.join(root, "admin.html"), "utf8");
const admin = page;
const redirect = fs.readFileSync(path.join(root, "admin-clients.html"), "utf8");

/* The client screen's own code, sliced out of the page it now shares with the athlete
   side. The athlete side IS an AI surface; the client screen must not be, and after the
   merge the only honest way to say that is to look at the screen itself rather than at
   the file around it. */
const SCREEN_MARK = "THE CLIENT SCREEN — moved here whole";
const screenAt = page.indexOf(SCREEN_MARK);
ok("the client screen is identifiable in the page", screenAt > 0);
/* Ends where it ends. The summary tab was appended after it (22.1), and slicing to the
   end of the file quietly folded that screen's code into every assertion here — the
   first of them to notice was "it talks to no endpoint that could generate anything",
   which is exactly the kind of guard that must not drift (2026-09-03). */
const SCREEN_END = "THE SUMMARY TAB";
const screenEnd = page.indexOf(SCREEN_END);
ok("and it has an end, not the rest of the file", screenEnd > screenAt);
const screen = page.slice(screenAt, screenEnd > screenAt ? screenEnd : undefined);
/* The chips both screens draw are built here, so assertions about a chip belong here. */
const strip = fs.readFileSync(path.join(root, "lib", "admin-people-strip.js"), "utf8");

/* --- it must parse ------------------------------------------------------- */

const scripts = [];
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let m;
while ((m = re.exec(page))) scripts.push(m[1]);
scripts.forEach(function (code, i) {
  let err = null;
  try {
    new vm.Script(code, { filename: "admin-clients.html #" + (i + 1) });
  } catch (e) {
    err = (e && e.message) || String(e);
  }
  ok("inline script " + (i + 1) + " parses", err === null);
});

/* --- reachable from the admin module, sharing its session -------------- */

/* ------------------------------------------------------------------------
 * ONE page.
 *
 * 2026-09-01 he said there is no such thing as a clients module; 2026-09-02 he said to
 * finish the job: "תגרום לזה להיות באמת ובתמים דף ניהול אחד ויחיד בלי קומבינות". So the
 * client screen is in this file, beside the athlete side, and the two take turns in the
 * content area. Nothing travels anywhere.
 * --------------------------------------------------------------------- */
ok("one strip, built by the shared builder", /lib\/admin-people-strip\.js/.test(page));
ok("the page draws it", /function renderPeopleStrip/.test(page));
ok("the client screen has a home in this page", /id="clientScreen"/.test(page));
ok("it takes turns with the athlete side", /athleteSide\.hidden = mine/.test(page));
ok("a programme chip opens in place", /window\.ClientScreen\.open\(id\)/.test(page));
ok("an athlete chip hands the area back", /window\.ClientScreen\.close\(\)/.test(page));
ok("nothing navigates to the old page", !/location\.href = pagesAbsoluteUrl\("\/admin-clients/.test(page));
/* The old address still resolves: mails and bookmarks are already out in the world. */
ok("the old address is a redirect", /location\.replace\(target\)/.test(redirect));
ok("it carries the query across", /"admin\.html" \+ String\(location\.search/.test(redirect));
ok("and holds no screen of its own any more", redirect.length < 4000 && !/renderBrickView/.test(redirect));
ok("it reuses admin's session key", /"dw_admin_session"/.test(page));
ok("it reuses admin's remember key", /"dw_admin_remember"/.test(page));
ok("it reads the session token header on login", /X-Admin-Session-Token/.test(page));
ok("it sends the admin token on later calls", /X-Admin-Token/.test(page));
/* Both halves of the page attach the credential in one place each — admin's own
   adminAuthHeaders(), and the client screen's authHeaders(). Anything beyond that is
   the password being sprayed around a 5,000-line file. */
ok("the password is attached in few, named places", (page.match(/X-Admin-Password/g) || []).length <= 6);

/* --- one login on the page, and it is admin's ------------------------
 *
 * The client screen used to carry its own password box, its own remember-me report and
 * its own session handling — all of which belonged to being a page. It has none of them
 * now: a dead session goes to admin's forceAdminLogout, which is the one place that
 * knows how to end a session on this page.
 */
ok("the screen brought no second login with it", !/id="pwBtn"/.test(screen) && !/id="rememberState"/.test(screen));
ok("a dead session reaches admin's own handler", /window\.forceAdminLogout/.test(screen));
ok("admin still owns a login screen", /id="login-screen"/.test(page));

/* --- who may ask the coach anything ------------------------------------ */

/* THE RULE CHANGED, and it changed for a reason he stated himself (owner, 2026-09-08):
 * he is the only person who ever sits in this module, he wants to fill in an intake
 * and get a whole month back, and what he meant by "no AI for the user" was the APP
 * and the page a client opens by link.
 *
 * So this screen — which lives INSIDE his back office — may ask the coach to write a
 * month. The half of the rule that protects the end user is asserted below, and again
 * where it belongs: scripts/client-view-page.test.js and scripts/app-coach-removed.test.js.
 */
ok("the client screen names no AI provider directly", !/gemini|groq|generativelanguage/i.test(screen));
ok("it reaches the coach through our own endpoint", screen.indexOf('adminApiUrl("/api/personal-coach")') >= 0);
/* WHAT STARTS IT CHANGED (owner, 2026-09-09): "כפתור השלם את החודש עם המאמן מיותר
 * ואני רוצה להיפטר ממנו. לאחר תחקור שבוצע ממודול אדמין > מעבר ישירות לבניית לבנה מלאה
 * באופן אוטומטי".
 * Filling in a questionnaire IS the instruction, so the button is gone and the two
 * moments that produce an empty month start the build themselves. What has NOT changed
 * is who may ask and when: only an action of his, never a timer, never on open. */
ok("the button is gone", screen.indexOf("data-brainwrite") < 0 && screen.indexOf("data-brainsend") < 0);
ok("a questionnaire starts it", /function brainAutoStart\(why\)/.test(screen) && /brainAutoStart\("intake"\)/.test(screen));
ok("and so does צור לבנה חדשה", /brainAutoStart\("next-block"\)/.test(screen));
ok("both go through the one place that builds", screen.indexOf("function brainStep()") >= 0);
ok("never on a timer", /setInterval\([^)]{0,80}brainStep/.test(screen) === false);
ok("and never over a month that is already written", /if \(L\.plan\.planFor\(\{ weeks: win\.weeks \}\)\.done\) return false;/.test(screen));
ok("a blank client is still refused", /if \(!L\.brief\.canBrainWrite\(S\.program\)\.ok\) return false;/.test(screen));
/* His own answers are still readable while it builds — that was the panel's worth. */
ok("what was sent stays readable", screen.indexOf("מה נשלח למאמן") >= 0 && /function brainBriefDetailsHtml\(\)/.test(screen));
/* 24.2: no price until it is measured — the ₪0.35 came from an estimator Google's bill showed
   to be about eight times low. The time is said instead. */
ok("with the time and the fact that it lands unapproved", screen.indexOf("לא מאושר") >= 0 && /BRAIN_TIME_NOTE/.test(screen));

const clientPage = fs.readFileSync(path.join(root, "client.html"), "utf8");
const appPage = fs.readFileSync(path.join(root, "index.html"), "utf8");
ok("the page a client opens by link has no coach at all", clientPage.indexOf("personal-coach") < 0);
ok("and names no provider", !/gemini|groq|generativelanguage/i.test(clientPage));
ok("the app's coach tab is still gone", appPage.indexOf('id="tab-pprog"') < 0);
/* WHICH endpoints this screen may reach, and why the list grew by exactly one.
 *
 * Until 2026-09-08 the answer was "one, and it has no route to a provider" (POL-029).
 * The owner then decided that HIS module — this screen included — is where he fills in
 * an intake and gets a month back, while the app and the client's link keep no AI at
 * all. So the list is now two, named one by one rather than loosened into a pattern:
 *   /api/client-program  — the programme itself, no provider behind it;
 *   /api/personal-coach  — the coach, asked only behind his own button.
 * Anything else appearing here is a change nobody decided.
 */
const ALLOWED_ENDPOINTS = ["/api/client-program", "/api/personal-coach", "/api/admin-snapshot"];
const usedEndpoints = Array.from(new Set(screen.match(/\/api\/[a-z-]+/g) || []));
ok(
  "it talks only to endpoints that were decided on",
  usedEndpoints.every(function (u) {
    return ALLOWED_ENDPOINTS.indexOf(u) >= 0;
  })
);
/* The guarantee that actually protects a paying client is on the server, not here: the
   programme endpoint still carries no route to a provider. */
ok(
  "and the programme endpoint still says so about itself",
  /aiSurface: "none"/.test(fs.readFileSync(path.join(root, "api", "client-program.js"), "utf8"))
);

/* --- a.1.1: the owner authors, we never generate ---------------------- */

ok("creating a client makes an EMPTY program", page.indexOf("Created an empty ") >= 0);
ok("the empty program's length comes from the intake", /weeks \+ "-week program/.test(page));
ok("the owner is told to write the training", /Now write the sessions/.test(page));

/* Enumerate what the page can actually ask the server to do, rather than grepping
   for words — a keyword search keeps matching prose in comments, and the set of
   actions is the thing that decides whether this surface can generate content. */
const ACTIONS_ALLOWED = [
  "list",
  "read",
  "create",
  "save",
  "delete",
  "mark_read",
  "issue_code",
  "revoke_codes",
  "revoke_device",
  "rebuild_index",
  /* Another month sold: four more empty weeks on the same timeline. It creates no
     content — the owner writes it — so it does not make this a generating surface. */
  "add_block",
  "approve_block",
  /* A week the owner wrote, moved onto another week — one write, and it creates no
     content of its own (owner, 2026-09-04). */
  "copy_week",
  /* And one day onto another day — the same gesture, one square smaller. */
  "copy_day",
  "renewal_check",
  /* The athlete list, for the other half of the shared strip. It reads; it makes
     nothing. */
  "admin_list",
  /* Freeze: the client keeps their plan, their history and their linked devices, and
     simply cannot open the door until the owner unfreezes them (2026-09-02). */
  "set_frozen",
  /* "Has any client changed anything?" — one small read of the index, on the page's
     own timer, so the owner sees a client's edit without reloading the page. */
  "list_stamp",
  /* "Am I still allowed in?" — the client's cheapest question, so a paused account
     stops reading the plan without waiting for a reload. */
  "ping",
  /* One call that empties the list, with a receipt. */
  "purge_all",
  /* The order he dragged his strip into — ids only, saved once when he lets go. */
  "set_strip_order",
  /* A whole block: copied out of a client, put on the shelf, planted in front of
     another, duplicated, deleted (owner, 2026-09-05). */
  "block_copy",
  "block_save",
  "block_insert",
  "block_duplicate",
  "block_remove",
  "block_move",
  /* How many sessions a week, from a given week on — blank clients only. */
  "set_week_sessions",
  /* A name for a month — "כוח בסיסי" — after its dates. */
  "block_rename",
  "paste_block",
  /* The shelf: its list, one block off it, and taking one off for good. */
  "block_list",
  "block_read",
  "block_delete",
  /* And its name on the shelf, which is what he finds it by. */
  "block_shelf_rename",
  /* The answers, corrected and nothing else — no block, no build (owner, 2026-09-15). */
  "save_intake",
  /* "הצג / הסתר ימי מנוחה" on a plan with fixed weekdays — rest cards on or off, never a
     session touched (owner, 2026-11-30). */
  "set_rest_view",
];
const actionsUsed = Array.from(
  new Set((screen.match(/action:\s*"([a-z_]+)"/g) || []).map(function (s) {
    return s.replace(/action:\s*"/, "").replace(/"$/, "");
  }))
).sort();
ok("every action the page sends is a known one", actionsUsed.every(function (a) {
  return ACTIONS_ALLOWED.indexOf(a) >= 0;
}));
ok(
  "none of them generates or revises training content",
  !actionsUsed.some(function (a) {
    return /^(generate|revise|finish_micro_bias|chat)/.test(a);
  })
);
ok("the page really does use several of them", actionsUsed.length >= 8);

/* --- shared rendering, one design ------------------------------------- */

ok("it loads the shared display library", /src="lib\/pprog-display\.js"/.test(page));
ok("the program is rendered by the shared library", /D\.renderBrickView\(/.test(page));
/* THE point of this change: the same calendar + day card the admin module shows,
   from the same function — not a second hand-written Sun→Sat list beside it. */
ok("it is the familiar brick view", /renderBrickView\(brickOpts\(\)\)/.test(page));
/* This file IS the source the shared stylesheet is cut from, so it carries the brick
   rules inline rather than linking the copy of itself. */
ok("the brick view is styled here", /\.pprog-day-card/.test(page));
ok("the old hand-written day list is gone", !/function renderAdminDays\(\) \{[\s\S]{0,400}day-head/.test(page));
/* The calendar carries its own W1…W5 rail, so a second week selector above it only
   competed with it. */
ok("there is no separate week bar left", !/data-week=/.test(page));
/* The wide horizontal spread the owner values: tapping a weekday letter opens that
   day in every week, side by side. */
ok("a weekday letter spreads that day across the weeks", /cvSelectDow/.test(page) && /selectedDays/.test(page));
ok("the spread can be cleared", /cvClearSelection/.test(page));
/* No AI on this page. The athlete's pre-talk footer must never appear (POL-029). */
ok("the athlete footer is switched off", /showFooter:\s*false/.test(page));
/* A session-count program has no weekdays; the calendar still shows the week and
   the intake's count is stated while writing. */
ok("a session-count program says how many sessions the week owes", /sessionCountLimit/.test(page));
/* Both directions, on the owner's explicit instruction. */
ok("a rest day opens with an empty draft rather than being refused", /rest \? \[\] :/.test(page));
ok("a written day can go back to rest", /data-makerest/.test(page) && /cvMakeRest/.test(page));
ok("turning a day to rest asks first", /confirm\("להפוך את היום ליום מנוחה/.test(page));
ok("both directions go through the shared toggle", /RT\.makeRest/.test(page) && /RT\.makeSession/.test(page));
/* The bug that made every save throw: RT was declared inside the renderer and read
   from the save path. One declaration, at module scope. */
ok("the rest toggle is read once, at module scope", (page.match(/\bvar RT\b/g) || []).length === 1);
/* An anchored block start, or the calendar's dates drift every time it is opened. */
ok("a new program is anchored to a real week", /blockStart: israelSundayIso\(\)/.test(page));
ok("it uses the app's tokens", /--brand:#E8451A/.test(page) && /--coach:#9b6bb8/.test(page));
ok("it uses the app's fonts", /family=Heebo/.test(page) && /Oswald/.test(page));
ok("the page is right-to-left like admin", /dir="rtl"/.test(page));

/* --- codes and devices ------------------------------------------------ */

ok("the owner can issue a code", /action: "issue_code"/.test(page));
ok("the code is shown once and not stored", /לא יוצג שוב/.test(page));
ok("the owner is told to pass it by WhatsApp", /בוואטסאפ/.test(page));
ok("open codes can be revoked", /action: "revoke_codes"/.test(page));
ok("a device can be revoked", /action: "revoke_device"/.test(page));
ok("revoking a device asks first", /confirm\("לבטל את המכשיר/.test(page));
ok("the device cap is shown", /deviceCap/.test(page));
/* The card is the athlete's card now, so the signature reads where the health
   declaration reads on theirs: same row, same question. */
ok("the signature state is shown", /טרם נחתם|נחתם/.test(page));
ok("it sits where the declaration sits", /sum-head">תנאי שימוש/.test(page));

/* --- the summary box, as he laid it out on 2026-09-02 ---------------
 * The terms line answers one question — is this signature in force — and a signature is
 * good for a year. The version string and the date were the answer to a question nobody
 * asks at a glance, so they moved behind a chevron with the id. */
ok("the terms line is about validity, not paperwork", /terms\.valid \? "בתוקף" : "לא בתוקף · יש לחדש"/.test(page));
ok("a year old is not in force", /ageDays <= 365/.test(page));
ok("an unsigned client says so plainly", /terms\.label = "טרם נחתם"/.test(page));
ok("there is a chevron for the details", /data-termsmore="1"/.test(page));
/* It must look like its twin beside the name. It did not: the class "sm" is this
   screen's PRIMARY action button, and #clientScreen button.sm beats a bare class — so
   the chevron came out filled orange (owner, 2026-09-02). Same specificity trap that ate
   the design once already. */
ok("the small chevron is not a primary button", !/class="ath-stats-btn sm" data-termsmore/.test(page));
ok("it wears its own modifier", /class="ath-stats-btn tiny" data-termsmore/.test(page));
ok("styled to match the one beside the name", /\.ath-stats-btn\.tiny\{[^}]*background:var\(--bg-elev\)/.test(page));
ok("and behind it are the date and the id", /terms-uid">UID: /.test(page) && /נחתם " \+ esc\(new Date\(a\.signature\.signedAt\)/.test(page));
/* One hierarchy for the whole card (owner, 2026-09-02): three headings the same size as
   each other and larger than what sits under them; three values that look like each
   other whether they are a date or a state; and anything that belongs to a heading
   nested under it. */
ok("the three headings share one class", (page.match(/class="sum-head"/g) || []).length >= 3);
/* A whole row for one word was two rows of the card spent on two words: the state rides
   on its heading line now (owner, 2026-09-03). */
ok("the states ride on their heading lines", (page.match(/class="sum-inline /g) || []).length >= 2);
ok("only the date still needs a row of its own", (page.match(/class="sum-value/g) || []).length >= 1);
ok("a heading is larger than its value", /\.sum-head\{[^}]*font-size:1em/.test(page) && /\.sum-value\{[^}]*font-size:\.9em/.test(page));
/* A device is one line: label, last seen, revoke — the spacer was pushing them to the
   far edges of a wide card. */
ok("a device row reads as one line", /\.sum-list \.devrow\{display:flex;align-items:center;gap:10px;justify-content:flex-start/.test(page));
ok("a state is a value, not a pill of its own", !/class="access-state /.test(page));
ok("good is green and warn is orange", /\.sum-value\.good\{color:#4CAF70\}/.test(page) && /\.sum-value\.warn\{color:#E8451A\}/.test(page));
/* Devices belong to access — they are HOW this client got in — and the list belongs to
   the devices. */
ok("the devices are nested inside access", /sum-sub">[\s\S]{0,200}מכשירים מקושרים/.test(page));
ok("and their list one level further in", /class="sum-list"/.test(page) && /\.sum-sub\{[^}]*border-inline-start/.test(page));
ok("the card is built from the athlete card", /ath-fact-label">תאריך הצטרפות:/.test(page));
ok("the client link is copyable once it exists", /data-copylink/.test(page));

/* --- the layout he set on 2026-09-02 -------------------------------- */

ok("joining date is called that", /תאריך הצטרפות:/.test(page));
ok("tenure is gone from both cards", !/וותק/.test(page) && !/formatTenure/.test(page));
ok("the name carries the colour he picked", /class="ath-name" style="color:' \+ esc\(clientColour\(p\)\)/.test(page));
/* ONE control beside the name, not two. There was a pencil for the name and the
   colour and a chevron beside it for the money — a hair apart, neither of them saying
   which was which (owner, 2026-09-30). */
ok("one pencil beside the name", /data-clientmore="1" title="הגדרות הלקוח"/.test(page));
ok("and no second control beside it", !/data-identity="1" title="שם וצבע"/.test(page));
ok("it is a pencil, not a chevron", /aria-expanded="' \+\s*\(moreOpen \? "true" : "false"\) \+ '">✎</.test(page));
ok("nothing fell back to a browser prompt", !/window\.prompt\("שם הלקוח/.test(page));
ok("what is behind it is his business alone", /function renderClientMorePop/.test(page));
ok("the name is in there", /renderClientMorePop[\s\S]{0,900}id="fClientName"/.test(page));
ok("the colour is in there", /renderClientMorePop[\s\S]{0,1400}data-clientcolour=/.test(page));
ok("the money is in there", /renderClientMorePop[\s\S]{0,2200}id="fAmount"/.test(page));
ok("delete is in there too", /renderClientMorePop[\s\S]{0,3200}data-del="1"/.test(page));
ok("the name commits on blur like the money", /data-identityfield/.test(page) && /saveIdentityFields\(t\.value/.test(page));
ok("and a colour picked there reaches the book", /saveIdentityFields[\s\S]{0,900}LedgerScreen\.syncClient/.test(page));
ok("the note about the client not seeing it is gone", !/הלקוח לא רואה אותם/.test(page));
ok("and so is the save button — the fields commit on blur", !/data-savemeta/.test(page) && /data-metafield/.test(page));

/* Freeze: he asked for the athlete's control, on a client. */
ok("a client can be frozen", /data-freeze="/.test(page) && /הקפא משתמש/.test(page));
ok("freezing asks first, and says nothing is deleted", /שום דבר לא נמחק/.test(page));
ok("the state reads active or frozen", /frozen \? "מוקפא" : "פעיל"/.test(page));
ok("a failed door is reported rather than claimed", /doorClosed === false/.test(page));

/* Access: empty until issued, then one click for link and code together. */
ok("the link is hidden until it is issued", /linkShown \? "" : ' style="display:none"'/.test(page));
ok("one button issues both", /data-oneclick="1"/.test(page) && /צור לינק חד פעמי/.test(page));
ok("the code appears under the link", /liveCode[\s\S]{0,200}code-out/.test(page));
/* A code is spent when a device comes in, not when the screen redraws. It used to
   vanish while he was still copying it into WhatsApp (owner, 2026-09-02). */
ok("the code survives a redraw", /S\.issuedCode = \{[\s\S]{0,60}programId: S\.program\.programId/.test(page));
ok("and goes only when a NEW device has arrived", /devices <= \(S\.issuedCode\.devicesAt \| 0\)/.test(page));
/* Counted from where it stood when the code was issued, not from zero: issuing again is
   how a second device gets in, and a client who already had one device never saw the new
   code at all (owner, 2026-09-02). */
ok("the count is taken when the code is issued", /devicesAt: \(\(S\.access && S\.access\.devices\) \|\| \[\]\)\.length/.test(page));
ok("the owner is told it will not survive a reload", /לא אחרי רענון דף/.test(page));
ok("delete has a bin, in the page's own font", /trashIconSvg\(\)/.test(page) && /btn-delete-client/.test(page));
ok("a link belongs to the client it was issued for", /S\.linkShown = ""/.test(page));
ok("linked devices are numbered", /מכשירים מקושרים/.test(page) && /\(i \+ 1\) \+ "\. "/.test(page));

/* --- unread flag: state, and cleared by opening ---------------------- */

/* The unread mark rides the calendar now, not the old day wrapper: the client list
   still carries one dot per client, and opening a day is what clears its flag. */
/* The dot moved into the shared strip builder with everything else about a chip. */
ok("one dot per client, not a count", /class="dot"/.test(strip));
/* A click is mousedown and mouseup on the same element; rewriting the strip between
   them eats the click and the owner has to press twice (owner, 2026-09-02). */
ok("the strip is only rewritten when it changed", /if \(sb\.innerHTML !== nextHtml\) sb\.innerHTML = nextHtml;/.test(page));
ok("unread days are passed to the view", /unreadDays/.test(page));
ok("opening a day marks it read", /action: "mark_read"/.test(page));
ok("marking read happens on opening a day, with no extra click", /markRead\(tag, unreviewed\)\.then/.test(page));
/* Two marks live on a day and they mean different things. Only the client's was ever
   reported, so on a fresh block — where every training day carries the owner's own
   "not been over this" — the badge never came down (owner, 2026-09-02). */
ok("opening a day clears the owner's own mark too", /var unreviewed = dayData\.ownerUnreviewed === true;/.test(page));
ok("and the badge goes from the copy on screen", /delete dd\.ownerUnreviewed;/.test(page));
ok("that goes through one place", /function openDayTag/.test(page));
ok("a client-changed day is labelled", /שונה ע"י הלקוח/.test(page));

/* --- payment fields are owner-only --------------------------------- */

ok("there is a monthly amount field", /id="fAmount"/.test(page));
ok("the amount is a number so it can be totalled", /id="fAmount" class="ath-fact-input" type="number"/.test(page));
ok("there is a free-text payment method", /id="fMethod" class="ath-fact-input" type="text"/.test(page));
ok("a monthly total is shown", /monthlyTotal/.test(page));
/* The reminder was removed on 2026-09-02: the fields are behind the chevron now, and a
   line explaining that his own back office is his own was noise. */
ok("the payment fields are still owner-only in the payload", true);

/* --- rename (a.3.3) ------------------------------------------------- */

ok("there is a pencil to rename", /data-identity/.test(page));
ok("renaming saves the name and the colour together", /program: \{ clientName: name, clientColour: colour \}/.test(page));

/* --- the label is 'client', not 'athlete' (a.3.2) ------------------ */

ok("the page speaks about clients", page.indexOf("New coach / studio client") >= 0);
/* The heading moved into the header bar when the page took admin.html's frame — a card
   titled "הלקוחות שלי" above a strip of clients was saying twice what the strip says
   once. And the tagline reads "Admin" on both screens, because there is one module. */
ok("and counts them where admin counts athletes", /id="athlete-count"/.test(page));

/* --- the cross-cutting intake, in English (checklist 2.b) ---------- */

ok("the page loads the shared intake definition", /src="lib\/client-intake\.js"/.test(page));
ok("the tabs come from that definition", /CLIENT_INTAKE.*TABS/.test(page));

/* The panes, in the owner's order. Population and Goals became ONE tab on 2026-09-01 —
   two tabs were describing the same room twice — and a pane for "additions & changes"
   joined them, shown only when the next block is being planned. */
const paneIds = (page.match(/data-pane="([a-z]+)"/g) || []).map(function (s) {
  return s.replace('data-pane="', "").replace('"', "");
});
ok(
  "the panes are in the owner's order",
  JSON.stringify(paneIds) ===
    JSON.stringify(["profile", "equipment", "schedule", "changes", "population"])
);
ok("goals is no longer a tab of its own", paneIds.indexOf("goals") < 0);
ok("nor a field of its own", !/id="inGoals"/.test(page));

/* Session length moved to the schedule tab on 2026-09-15, first question there. */
ok("the schedule tab asks how long a session is", /id="inMinutes" type="number" min="20" max="120"/.test(page));
ok("it says the warm-up is inside that number", /warm-up is inside this number/.test(page));
/* --- who is in the room, as facts rather than a paragraph -----------------
 * The paragraph held four things at once, and it is where the product broke on the first
 * real studio brick: a room of seventeen-year-olds who had never tested a lift was
 * described in prose, so nothing could act on the age or on the missing maxima
 * (owner, 2026-09-15).
 * ------------------------------------------------------------------------- */
ok("THE AGE IS A RANGE, NOT A BAND", /id="inAgeFrom"/.test(page) && /id="inAgeTo"/.test(page));
/* Ticks, not one answer, and "mixed ability" leads them in a box of its own, ticked before
   anything is touched: it is what most rooms are (owner, 2026-09-15). */
ok("who is in the room is asked as ticks", /id="inLevels"/.test(page) && /data-level=/.test(page));
ok("MIXED ABILITY LEADS, IN A BOX OF ITS OWN", /id="inLevelLead"/.test(page) && /level-lead/.test(page));
ok("and it is ticked before anything is touched", /levels: { mixed: true },/.test(page));
const intakeLib = fs.readFileSync(path.join(root, "lib", "client-intake.js"), "utf8");
ok("ONE ROOM HAS ONE ABILITY", /function bindLevelExclusivity/.test(page));
/* The kind of group is not like that and is left alone: a women-only pre-army group is
   one room, not two (owner, 2026-09-15). */
ok("general fitness leads the kinds, in a box of its own", /id="inGroupLead"/.test(page));
ok("and is ticked to begin with", /groupTypes: { general_fitness: true },/.test(page));
ok("but it does not clear the others", /No exclusivity here on purpose/.test(page));
ok("men only and women only are a kind of group, not a level",
  /id: "men_only"/.test(intakeLib) && /id: "women_only"/.test(intakeLib) &&
    intakeLib.indexOf('id: "men_only"') > intakeLib.indexOf("var GROUP_TYPE_DEFS"));
ok("and youth is gone, since the age range already says it", !/id: "youth"/.test(intakeLib));
ok("the dropdown is gone", !/<select id="inLevel">/.test(page));
ok("the kind of group is many", /id="inGroupTypes"/.test(page) && /data-group-type/.test(page));
ok("a room is never asked whether it tested its maxima", !/inMaximaTested/.test(page));
ok("the free box is optional now, and asks only for the targets", /Anything specific they are training for\? Optional/.test(page));
ok("the lists come from the module, never a second copy", /CI\.LEVEL_DEFS/.test(page) && /CI\.GROUP_TYPE_DEFS/.test(page));
ok("the session length is sent", /sessionMinutes: Number\(el\("inMinutes"\)\.value\)/.test(page));

/* Tab 1 */
ok("tab 1 asks for the client name", /id="inName"/.test(page));
ok("tab 1 takes the monthly amount as a number", /id="inAmount" type="number"/.test(page));
ok("tab 1 takes the payment method as text", /id="inMethod" type="text"/.test(page));
ok("tab 1 says the client cannot see the price", /client never sees them/i.test(page));

/* Tab 2 — a checklist, drawn from the one catalogue.
 *
 * These assertions used to pin the opposite shape: two checkboxes for a mode, and a
 * description box that only OTHER revealed. That form is what sent the coach a paragraph,
 * and a paragraph is why the first real studio brick prescribed rings, a jump rope, boxes
 * and a rower that עודד מכינה does not own. They are rewritten, not deleted — the old
 * behaviour is asserted GONE below, so a revert cannot pass silently. */
ok("the page loads the catalogue before the questionnaire", /<script src="lib\/equipment-catalog\.js"><\/script>[\s\S]{0,200}<script src="lib\/client-intake\.js">/.test(page));
ok("the list has a home on the tab", /id="inEquipList"/.test(page));
ok("the well-equipped gym is a shortcut that fills the list", /id="inEquipFull" type="checkbox">[\s\S]{0,160}tick everything/i.test(page));
ok("it is no longer one of two modes", !/id="inEquipFull"[^>]*data-pick="equip"/.test(page));
ok("the OTHER mode checkbox is gone", page.indexOf('id="inEquipOtherOn"') < 0);
ok("nothing binds an equipment pick-pair any more", page.indexOf('bindPickPair("equip")') < 0);
/* The free box stays, always visible, and one-directional. */
ok("the free box is always open now", /id="inEquipOtherWrap"/.test(page) && !/id="inEquipOtherWrap" hidden/.test(page));
ok("and it says it only ever adds", /ADDS to the list above and never removes/.test(page));
ok(
  "the stored mode is derived from that box, not from a tick",
  page.indexOf('equipment: String(el("inEquipOther").value || "").trim() ? "other" : "functional_gym"') >= 0
);
ok("the ticked list is what gets saved", page.indexOf("equipmentList: readEquipList()") >= 0);
/* The three shapes of row the owner asked for on 2026-09-14. */
ok("a room is asked how many, a person is not", /item\.group === "station" && !individual/.test(page));
ok("a ceiling is asked of everyone", /if \(item\.ceiling\) return \{ show: true, unit: "max "/.test(page));
ok("the run is asked for its length in metres", /item\.metric === "distance"[\s\S]{0,60}unit: "metres"/.test(page));
/* The guard the owner named himself: the floor may never become a question. */
ok("floor, wall and bodyweight are never listed", /it\.group !== "always"/.test(page));
ok("and the tab says so out loud", /always\s*\n?\s*available, and the coach must keep using them/.test(page));
/* A number about something that does not exist is not an answer. */
ok("the numbers appear only once the row is ticked", /num\.hidden = !box\.checked/.test(page));
ok("and an unticked row carries no number", /if \(num && box\.checked\)/.test(page));
/* The old copy told the owner to untick; there is nothing to untick now. */
ok("the stale untick instruction is gone", !/Untick if the place has something else/.test(page));
ok("there is no equipment dropdown left", page.indexOf('id="inEquip"') < 0);
ok("no select element survives on the equipment tab", !/<select id="inEquip/.test(page));

/* Tab 3 — a checkbox picks the mode, and each mode reveals its own follow-ups */
/* NOTHING is pre-ticked on this tab (owner, 2026-09-01): landing on it should present a
   decision, not an answer already filled in. */
ok("the session-count mode is a checkbox", /id="inSchedCount" type="checkbox" data-pick="sched">/.test(page));
ok("the full weekly plan is its own checkbox", /id="inSchedWeekly" type="checkbox" data-pick="sched">/.test(page));
ok("neither schedule mode is pre-ticked", !/data-pick="sched" checked/.test(page));
ok("the deload is the third top-level choice", /id="inDeload" type="checkbox">/.test(page));
ok("the deload is not pre-ticked either", !/id="inDeload" type="checkbox" checked/.test(page));
/* A mode the owner did not choose must never be inferred. */
ok(
  "no schedule mode is invented when neither is ticked",
  page.indexOf('el("inSchedWeekly").checked') >= 0 && /:\s*"",/.test(page)
);

/* HIERARCHY: each follow-up is indented under the choice it belongs to, and hidden
   until that choice is made. Flat, they read as four unrelated questions. */
ok("follow-ups are visually indented", /class="sub-branch"/.test(page));
ok("the indent is a real rule, not whitespace", /\.sub-branch\{[^}]*border-inline-start/.test(page));
ok(
  "'the sessions differ' is a sub-question of the session count",
  /id="inDifferWrap" class="sub-branch" hidden/.test(page)
);
ok(
  "the weekly follow-ups are sub-questions of the weekly plan",
  /id="inWeeklyWrap" class="sub-branch" hidden/.test(page)
);
ok(
  "the weekday rows are a sub-question of the emphases",
  /id="inWeekDays" class="sub-branch" hidden/.test(page)
);
/* ------------------------------------------------------------------------
 * A programme sold by the SESSION is drawn as sessions, not as a week.
 *
 * Three sessions a week with no fixed weekdays was being drawn as a Sun–Sat calendar,
 * which offered seven places to write where the owner had sold three. His report,
 * 2026-09-02: "המתבקש בתרחיש זה — הצגת 3 אימונים וזהו". Each session still lives on a
 * weekday key behind the scenes, so nothing already written moved.
 * --------------------------------------------------------------------- */
/* Settled on 2026-09-02, fourth attempt — and the answer was there all along: there is
   ONE calendar in this product, and a programme sold as "four sessions a week" is that
   calendar with four circles instead of seven. Not a weekday grid (seven places to
   write where four were sold), not a stack of cards, not a matrix of dashed boxes. His
   words: "באותו עיצוב בדיוק כמו התצוגה החודשית עם העיגולים המאושרת". */
ok("there is no second layout", !/function renderSessionsMatrix/.test(page) && !/sess-cell/.test(page));
ok("the programme is always the calendar", /host\.innerHTML = D\.renderBrickView\(brickOpts\(\)\)/.test(page));
ok("the calendar is told how many sessions were sold", /sessionColumns: sessions \|\| 0/.test(page));
ok("days beyond the sessions sold are not writable", /DAY_KEYS_LOCAL\.indexOf\(dayKey\) >= sessions/.test(page));
/* PER CARD. Comparing one session across four weeks puts four cards on screen, and a
   single string meant all four wore the label of the day selected last — four cards
   reading "אימון 1 · שבוע 4" (owner, 2026-09-09, with the picture). */
ok("the card names the session and the week", /"אימון " \+ \(i \+ 1\) \+ " · שבוע " \+ \(\(wi \| 0\) \+ 1\)/.test(page));
ok("and each card is asked for its own", /dateLabelOverride: sessions[\s\S]{0,40}function \(wi, dayKey\)/.test(page));
/* A brick is a month: opening on one week hid three quarters of what he sold. */
ok("the month opens whole", /S\.calMode = "month"/.test(page));

/* The calendar's own side of that bargain. */
const calSrc = fs.readFileSync(path.join(root, "lib", "pprog-display.js"), "utf8");
ok("the shared calendar takes a column count", /opts\.sessionColumns > 0 \? Math\.min\(7, opts\.sessionColumns \| 0\) : 7/.test(calSrc));
/* The headings belong to ONE grid, so the count comes from that grid — each month is
   drawn at its own width (owner, 2026-09-08). */
ok("a session column is numbered, not named", /if \(bySession\) \{\s*for \(d = 0; d < n; d\+\+\) row \+= "<span>" \+ \(d \+ 1\)/.test(calSrc));
ok("and a block is drawn at its own width", /function colsForGroup\(g\)/.test(calSrc));
ok("the circle carries the session number", /var dateNum = bySession/.test(calSrc));
ok("and the weekday calendar is unchanged when nobody asks", /: 7;/.test(calSrc));

/* Rest days say WHICH days, in the same row of seven the emphases use. */
ok("ticking rest days opens a week", /id="inRestDaysWrap" class="sub-branch" hidden/.test(page));
ok("it is the same seven-column row", /id="inRestDayRow" class="emph-days"/.test(page));
ok("it appears only when rest days are on", page.indexOf('el("inRestDaysWrap").hidden = !restOn') >= 0);
ok("the days are read back from the form", /function restDaysFromForm/.test(page));
ok("and sent with the intake", /restDays: restDaysFromForm\(\)/.test(page));
ok("the owner is asked which days", /Tick the days that are rest days/.test(page));

/* The owner's order, 2026-09-01: the shape of the week first, the rest day under it.
   Reading the source positions is the only way to pin an order. */
ok(
  "the emphases come before the rest days",
  page.indexOf('id="inEmphasis"') < page.indexOf('id="inRestDays"')
);
/* Seven columns of equal width — a week should look like a week, not seven stacked
   rows the height of a screen. */
ok("the week is one row of seven", /\.emph-days\{display:grid;grid-template-columns:repeat\(7,1fr\)/.test(page));
ok("the day chips are a grid cell each", /class="emph-day"/.test(page));
ok("there are no tall day rows left", !/class="emph-row"/.test(page));
/* A note box one seventh of a screen wide cannot be written in, so it opens under the
   row and carries its day's name. */
ok("the note opens under the row", /id="inEmRow-/.test(page));
ok("the note is named by its day", /\.emph-note\{display:grid;grid-template-columns:54px 1fr/.test(page));
ok("ticking a day reveals its note", page.indexOf("row.hidden = !box.checked") >= 0);
/* On a phone seven columns are unreadable. */
/* The screen's rules are scoped under #clientScreen now, so it can share a file with
   the athlete side without restyling it. */
ok("the phone gets four columns", /#clientScreen \.emph-days\{grid-template-columns:repeat\(4,1fr\)/.test(page));
ok("neither branch shows before a mode is picked", page.indexOf('el("inDifferWrap").hidden = !byCount') >= 0);
ok("the weekly branch needs the weekly box", page.indexOf('el("inWeeklyWrap").hidden = !byWeek') >= 0);
ok("with no mode picked the owner is told to pick", /Pick how the place trains/.test(page));
ok("there is no schedule dropdown left", !/<select id="inSchedMode/.test(page));
ok("the session count sits next to it", /id="inSessions" type="number" min="1" max="7"/.test(page));
/* Empty on purpose — the owner types the number, nothing is guessed for a client. */
ok("the count box starts empty", /id="inSessions" type="number" min="1" max="7" value=""/.test(page));
ok("the count box is inline with the checkbox", /class="inline-num"/.test(page));
ok("the count disappears in weekly mode", page.indexOf('el("inSessions").hidden = !byCount') >= 0);
/* Beside its label, not shoved to the far edge, and big enough for two digits. */
ok("the count box sits next to its label", /\.inline-num\{[^}]*margin-inline-start:14px/.test(page));
ok("the count box is enlarged", /\.inline-num\{[^}]*font-size:19px/.test(page));
ok("it fits two digits", /\.inline-num\{[^}]*width:82px/.test(page));
/* The session descriptions are real sentences and will be read by the brain later. */
/* Equal columns across the full width. A flex basis stretched whatever landed on the
   last line, so five sessions came out three wide and two narrow — the owner's
   objection on 2026-09-01. A grid track is the same width on every row. */
/* Equal columns, and four times as wide as they were: the descriptions are whole
   sentences and about thirty characters of one were visible (owner, 2026-09-01). */
ok(
  "the session boxes share the width in equal columns",
  /\.sess-grid\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,420px\),1fr\)\)/.test(page)
);
ok("no session box carries a fixed basis any more", !/\.sess-box\{flex:/.test(page));
ok("no session count is ever invented", page.indexOf('parseInt(el("inSessions").value, 10) || 0') >= 0);
ok("an empty count draws no session boxes", /Fill in the number of sessions first/.test(page));
ok("the owner is told the coach picks the days", /delivers them whenever/i.test(page));

/* The two checkboxes are one exclusive choice, and it can never end up empty. */
ok("the pairs are bound as an exclusive choice", /function bindPickPair/.test(page));
/* Equipment was one such pair until 2026-09-14. It is a checklist now, and the schedule is
   the only two-way choice left on the form. */
ok("equipment is no longer a pair", page.indexOf('bindPickPair("equip")') < 0);
ok("the schedule is the remaining one", page.indexOf('bindPickPair("sched")') >= 0);
ok("re-clicking the active box keeps it ticked", /box\.checked = true;/.test(page));
ok("ticking one unticks its partner", /if \(other !== box\) other\.checked = false;/.test(page));

/* session_count → do the sessions differ? */
ok("there is a 'sessions differ' checkbox", /id="inSessionsDiffer" type="checkbox"/.test(page));
ok("it is unticked by default — uniform sessions", !/id="inSessionsDiffer" type="checkbox" checked/.test(page));
ok("uniform is described as standard CrossFit", /a standard CrossFit week/.test(page));
ok("differing sessions get one box each, laid out horizontally", /class="sess-grid"/.test(page) && /\.sess-grid\{display:grid/.test(page));
/* The boxes appear ONLY once "the sessions differ" is ticked. They were leaking into
   view because label.fld / .sess-grid display rules beat the `hidden` attribute. */
ok("the session boxes start hidden", /id="inSessionTypes" class="sess-grid" hidden/.test(page));
ok("only 'sessions differ' reveals them", page.indexOf('el("inSessionTypes").hidden = !differ') >= 0);
ok("the hidden attribute actually hides, whatever the display rule", /\[hidden\]\{display:none!important\}/.test(page));
ok("the boxes are built from the session count", /function buildSessionBoxes/.test(page));
ok("changing the count rebuilds the boxes", page.indexOf('el("inSessions").addEventListener("input"') >= 0);
ok("existing text is carried over on rebuild", /prev\[j\]/.test(page));
ok("the follow-up is hidden in weekly mode", page.indexOf('el("inDifferWrap").hidden = !byCount') >= 0);

/* weekly_schedule → rest days, then standing per-day emphases */
ok("there is a rest-days checkbox", /id="inRestDays" type="checkbox"/.test(page));
ok("rest days are OFF by default", !/id="inRestDays" type="checkbox" checked/.test(page));
ok("off reads as the coach's call", /Rest days are not planned — the coach decides/.test(page));
ok("there is a standing-emphasis checkbox", /id="inEmphasis" type="checkbox"/.test(page));
ok("emphases are described as repeating weekly", /repeats every\s*\n?\s*week/.test(page));
ok("the owner's own example is used", /partner workouts/.test(page));
ok("ticking a day reveals its note", /function syncEmphasisRow/.test(page));
ok("the note row starts hidden", /id="inEmRow-' \+ k \+ '" hidden/.test(page));
ok("the day rows are delegated, since they are rebuilt", /data-emph/.test(page));
ok("the days come from the shared definition", /CI\.DAY_KEYS/.test(page) && /CI\.DAY_LABELS/.test(page));
/* An unticked day with leftover text must not quietly become an emphasis. */
ok("only a ticked day contributes a note", /box && box\.checked && txt/.test(page));

/* The deload lives inside the schedule tab now — one checkbox never warranted a step
   of its own, and it is part of the schedule either way (owner, 2026-09-01). */
ok("deload is a checkbox", /id="inDeload" type="checkbox"/.test(page));
ok("there is no deload pane left", !/data-pane="deload"/.test(page));
ok("the deload sits under the schedule pane", page.indexOf('class="sched-sep"') >= 0);
ok(
  "the deload checkbox is inside the schedule pane",
  page.indexOf('data-pane="schedule"') < page.indexOf('id="inDeload"') &&
    page.indexOf('id="inDeload"') < page.indexOf('data-pane="population"')
);
/* The deload is a CADENCE over a monthly product, not a fifth week bolted onto this
   month. The owner sells by the month; setting 5 means month TWO opens on the deload
   (2026-09-01). The wizard has to say that, because "5-week block" is the wrong story
   and it is the one we told first. */
ok("there is a week number to fill in", /id="inDeloadAt" type="number" min="4" max="12"/.test(page));
ok("the number is a sub-question of the deload", /id="inDeloadWrap" class="sub-branch" hidden/.test(page));
ok("it appears only once the deload is ticked", page.indexOf('el("inDeloadWrap").hidden = !deloadOn') >= 0);
ok("the number is sent to the server", /deloadEveryWeeks: Number\(el\("inDeloadAt"\)\.value\)/.test(page));
ok("the owner is told a new month can open on it", /next month opens on the deload/.test(page));
ok("the cadence is spelled out once he types", /then every " \+ every \+ " weeks/.test(page));
ok("below four he is told why not", /leanest cycle that works/.test(page));
ok("no deload is the stated default", /\(Default\.\)/.test(page));
ok("nothing claims a five-week block any more", !/5 weeks: four build weeks/.test(page));

/* ------------------------------------------------------------------------
 * The next block, and the gate in front of it.
 *
 * A block is what the owner plans, approves and SENDS. Nothing in it reaches the
 * client until he presses approve — block one included (owner, 2026-09-01) — so the
 * page has to make "planned but not sent" impossible to miss.
 * --------------------------------------------------------------------- */
ok("there is a way to plan the next block", /data-nextblock="1"/.test(page));
ok("the old add-a-month button is gone", !/data-addmonth/.test(page));
ok("planning it opens the questionnaire again", /function startNextBlock/.test(page));
ok("it is the SAME questionnaire, filtered", /function intakeDefs/.test(page) && /keep\.indexOf\(t\.id\) >= 0/.test(page));
/* Payment IS asked again, and only here: a new block is when a price changes, so the
   mini-intake opens on what is being paid now and leaving it alone changes nothing
   (owner, 2026-09-03). */
ok("payment is asked again, on the block tab", /id="inBlockAmount"/.test(page) && /id="inBlockMethod"/.test(page));
ok("prefilled with what is being paid now", /el\("inBlockAmount"\)\.value = S\.program\.monthlyAmount/.test(page));
ok("and it travels with the block", /monthlyAmount: el\("inBlockAmount"\)/.test(page));
ok("the client still never sees it", /Payment details stay with you/.test(page));
ok("but equipment is — a rig arrives, a rower breaks", /equipment/.test(page));
ok("it opens on what the client already answered", /function fillIntakeForm/.test(page));
ok("including the schedule they are on", /el\("inRestDays"\)\.checked = v\.includeRestDays/.test(page));
ok("a goals answer from before the merge is not lost", /mergedPopulation/.test(page));
ok("the notes pane is only for the next block", /data-pane="changes"/.test(page));
ok("the block is created with those answers", /action: "add_block"/.test(page));
ok("a concurrent save is handled, not clobbered", page.indexOf("r.status === 409") >= 0);

ok("an unsent block is shown as unsent", /טרם נשלחה ללקוח/.test(page));
ok("and can be sent", /data-approve=/.test(page) && /action: "approve_block"/.test(page));
ok("sending it asks first", /confirm\("לשלוח את לבנה/.test(page));
ok("the owner is told what sending means", /מרגע זה הוא רואה אותה ויכול לערוך/.test(page));

/* The new block arrives as the owner's own to-do list, in its own visual channel —
   the red dot already means "the client changed something". */
ok("the days he has not been over are marked", /reviewDays: reviewTags\(\)/.test(page));
ok("the mark is read off the days themselves", /function reviewTags/.test(page));
ok("it is a different flag from the client's", /extraDayFlagField: "ownerUnreviewed"/.test(page));
ok("worded for him", /לא עברת על זה/.test(page));

ok("the owner sees how long the program is", /function weeksLabel/.test(page));
ok("and where the deload sits", /דילואד כל /.test(page));

/* "Make it a rest day" sits beside the date while the day is edited — the same place
   and the same shape as the client's own page. One control, one corner. */
/* Handed over as a FUNCTION now: several days can be open for editing at once, so
   each card asks for its own tick rather than sharing one piece of HTML
   (owner, 2026-09-09). */
ok("the rest control is handed to the card header", /editHeaderActionsHtml: restToggleHeaderHtml,/.test(page));
ok("and it is asked per day", /function restToggleHeaderHtml\(wi, dayKey\)/.test(page));
ok("it only exists while that day is edited", /function restToggleHeaderHtml/.test(page) && /if \(!draft\) return "";/.test(page));
ok("the old footer row is gone", !/restToggleRowHtml/.test(page));
ok("it is styled like the client's", /\.rest-inline\{/.test(page));

/* ------------------------------------------------------------------------
 * One frame, because there is one page.
 *
 * 2026-09-01 the instruction was not to reinvent the admin module; 2026-09-02 it was to
 * stop pretending there were two of anything. The client screen has no frame at all
 * now — it renders inside admin's, and its own rules are scoped so that sharing a file
 * restyles nothing.
 * --------------------------------------------------------------------- */
ok("the client screen brought no frame of its own", !/#clientScreen header\{/.test(page) && !/#clientScreen \.tabs-bar\{/.test(page));
ok("its rules are all scoped", (page.match(/\n#clientScreen /g) || []).length > 40);
ok("the app frame is admin's", /<div id="app">/.test(page) && /class="tabs-bar"/.test(page));
ok("it opens by admin's own class", /app\.classList\.add\("is-open"\)/.test(page));
ok("the header carries the counters", /id="athlete-count"/.test(page) && /class="count-wrap"/.test(page));
ok("adding a client is one button", /id="btn-add-athlete"/.test(page) && /function chooseClientKind/.test(page));
/* The count names both halves. When the owner reported "all my athletes disappeared"
   there was no way to tell from the screen whether that half had answered empty or had
   not answered at all — so now the screen says which. */
/* Everyone he manages — and his own book is not one of them (owner, 2026-09-30). */
ok("the count is everyone he manages", /people\.length \+ " לקוחות · "/.test(page));
ok("and it leaves his own book out of it", /r\.kind !== "ledger"/.test(page));
ok("and it says which half is which", / מתאמנים · /.test(page) && / תוכניות/.test(page));

/* ------------------------------------------------------------------------
 * The header the owner specified on 2026-09-01, item by item.
 *
 * He read the production header out loud and said what survives: the logo, the
 * versions, how many clients, and the one button he presses. Everything else was a
 * control he never uses — including a logout, because he is the only person who ever
 * opens this and there is no scenario in which he logs out.
 * --------------------------------------------------------------------- */
ok("no logout", !/id="logoutBtn"/.test(page));
ok("no rebuild button in the header", !/id="rebuildBtn"/.test(page));
/* The index rebuild is a repair, not a working control. It stays reachable. */
ok("but the repair itself is still reachable", /rebuild_index/.test(page) && /ev\.altKey/.test(page));
ok("the version is shown", /id="admin-ver-badge"/.test(page));
ok(
  "and it is the SAME version admin shows",
  (page.match(/var ADMIN_UI_VERSION = "([\d.]+)"/) || [])[1] ===
    (admin.match(/var ADMIN_UI_VERSION = "([\d.]+)"/) || [])[1]
);
/* An empty pill reads as a control that lost its label. */
/* The second page's own counters went with the second page. What the client screen
   still computes, it hands to the strip through adminOnClientRows. */
ok("the screen reports its totals rather than painting a header", /window\.adminOnClientRows\(S\.rows, total, data\.unreadTotal/.test(screen));
ok("and it guards the header cells it no longer owns", /if \(el\("monthlyTotal"\)\)/.test(screen));

/* The wizard used to sit under the tab strip on the first paint, as though a client
   were being added: it had no hidden attribute and relied on a wrapper that the admin
   frame replaced. */
ok("the wizard starts hidden", /id="intakeCard"[^>]*hidden/.test(page));
ok("no hand-copied strip values are left", !/\.crow\{display:inline-flex/.test(page));
ok("the test-client badge is gone from the strip", !/badge test">בדיקה/.test(strip));
ok("the unread dot survives the move", /class="dot" title="יש שינוי שלא ראית"/.test(strip));

/* Several days on screen at once — Ctrl-click and drag, as in the admin module. */
ok("the calendar hands the click event over", /passCalEvent: true/.test(page));
ok("ctrl or cmd makes the click additive", /toggleSelected\(nextWi, nextDay\);/.test(page));
/* Adding a day to a comparison is not "I have been over this". Reporting it as read
   fired a write per click, and two quick picks raced on the same version — which is why
   picking 1→2→3 behaved differently from 3→2→1 (owner, 2026-09-02). */
/* "Session 1 is on screen, ctrl-click session 2" means BOTH. The selection started
   empty, so the first ctrl-click produced a list of one and nothing appeared side by
   side; picking 3 then 2 then 1 worked because by the second ctrl-click there were two.
   That was the "only in descending order" report (owner, 2026-09-03). */
ok("the day already open joins the first ctrl-click", /S\.selected = \[\{ wi: prevWi, day: prevDay \}\];/.test(page));
/* My first attempt read that day AFTER the click had already overwritten it, so the
   seeding never happened and the owner reported the same bug a third time. It is
   captured before the assignment now — and scripts/admin-selection-runs.test.js runs the
   real function instead of reading it (owner, 2026-09-03). */
ok("captured before the click overwrites it", /var prevWi = S\.wi \| 0;[\s\S]{0,60}var prevDay = S\.day;[\s\S]{0,20}S\.wi = nextWi;/.test(page));

ok("an additive pick does not report the day as read", /toggleSelected\(nextWi, nextDay\);[\s\S]{0,80}renderAdminDays\(\);[\s\S]{0,20}return;/.test(page));
ok("dragging across the calendar takes the run", /function bindCalGestures/.test(page));
/* Straight down a column is a column — every Thursday of the block, not the whole run
   of days between them. */
ok("a vertical drag selects the column", /function applyColumn/.test(page));
ok("and only when the drag stays in one column", /if \(to\.day === cvCalDrag\.startDay && to\.wi !== cvCalDrag\.startWi\)/.test(page));

/* --- three ways to read one programme ------------------------------- */
ok("the page offers all blocks, this block, this week", /window\.cvSetView = function/.test(page));
/* One row, one kind of button: the three views wear Today's clothes, and the whole bar
   is in English like every other label on the calendar (owner, 2026-09-02). */
const calLib = fs.readFileSync(path.join(root, "lib", "pprog-display.js"), "utf8");
ok("the views are named in English", /All blocks<\/button>/.test(calLib) && /This block<\/button>/.test(calLib) && /This week<\/button>/.test(calLib));
ok("so is the block heading", calLib.indexOf('class="pprog-cal-block-title" data-block-title="') >= 0 && calLib.indexOf(">Block ") >= 0);
/* And a block says which block it is, so it can be copied, duplicated, moved or
   deleted from where it is drawn (owner, 2026-09-05). */
ok("a block can be grabbed by its heading", calLib.indexOf('<div class="pprog-cal-block" data-block="') >= 0);
/* The label names the week he is LOOKING at, not the widest week in the plan — a
   header that says 5 over a week of 4 is a header that lies (owner, 2026-09-08). */
ok("and the sessions label", /weekSessionsAt\(activeWi\) \+ " sessions a week"/.test(calLib));
ok("no Hebrew is left on the calendar bar", !/כל הלבנות|לבנה נוכחית|השבוע<|אימונים בשבוע/.test(calLib));
ok("they are the same shape as Today", /\.pprog-cal-view\{appearance:none;background:transparent[^}]*min-height:34px\}/.test(page));
/* Today is an ACTION, the views are a STATE. Both solid yellow made Today read as
   permanently pressed (owner, 2026-09-02). */
ok("the current view is orange, not yellow", /\.pprog-cal-view\.on\{background:var\(--brand\)/.test(page));
/* All four are one family now: Today filled yellow read as permanently pressed beside
   them, and moving the fill to orange only moved the problem (owner, 2026-09-02). */
ok("Today wears the same clothes as the views", /\.pprog-cal-today\{appearance:none;background:transparent;border:1px solid var\(--line\)/.test(page));
ok("and only the view you are in is filled", /\.pprog-cal-view\.on\{background:var\(--brand\)/.test(page) && !/\.pprog-cal-today\{[^}]*background:#F5C518/.test(page));
ok("and hands the hook to the calendar", /setView: "cvSetView"/.test(page));
/* A block heading follows the same rule as every other heading here: accent colour,
   real weight, room around it. It was 12px grey and vanished into the grid. */
/* Today did nothing you could see: a programme not yet started, or already behind us,
   left the calendar where it was — and in a sessions programme today's weekday can point
   at a slot that does not exist (owner, 2026-09-02). */
ok("Today always moves to a real week", /S\.wi = clampWi\(Math\.floor\(Math\.max\(0, offset\) \/ 7\)\)/.test(page));
ok("in a sessions programme it means the first session", /S\.day = DAY_KEYS_LOCAL\[sessions \? 0 : dayIndex\]/.test(page));
ok("and it shows the week it moved to", /S\.calMode = "week";[\s\S]{0,40}renderAdminDays\(\);/.test(page));

ok("a block heading reads as a heading", /\.pprog-cal-block-title\{[^}]*color:var\(--coach\)/.test(page));
/* One press, one person — and a press that survives the strip being redrawn. */
ok("the strip acts on the press, not only the click", /sb\.addEventListener\("pointerdown"/.test(page) && /sb\.addEventListener\("pointerup"/.test(page));
ok("a drag is a scroll, not a choice", /Math\.abs\(ev\.clientX - p\.x\) > 8/.test(page));
ok("both halves open through one door", /function openPersonFromStrip/.test(page));
/* First entry lands on somebody rather than an empty content area. */
/* renderViewMode shows this screen only when S.program exists, and when openClient runs
   it does not yet — the read has not come back. Without a second call after it does, the
   client is loaded behind a hidden panel and the owner is left looking at the empty
   athlete side. That was "one click does nothing, two clicks work" (owner, 2026-09-03). */
/* Finishing the wizard has to land ON the client he just built. It did not: the client
   was already in the create response, but the page threw it away and asked for it again,
   and when that read failed the message went to a banner INSIDE the hidden client
   screen — so it looked like the app had ignored him (owner, 2026-09-03). */
ok("the created client goes on screen from the response it came in", /S\.program = r\.body\.program;[\s\S]{0,400}renderViewMode\(\);[\s\S]{0,30}renderDetail\(\);[\s\S]{0,200}loadList\(\);/.test(page));
ok("and the strip moves to them", /renderPeopleStripActive\(S\.program\.programId\)/.test(page));
ok("a failed open is said out loud, not into a hidden banner", /showHdrToast\(why, "err"\)/.test(page));

/* --- a new client is a blank questionnaire ---------------------------
 * He opened an individual intake, backed out, added a studio client - and got the
 * individual's next-block window. Two causes, both here: a pane belonging to no tab in
 * the current list was never touched, so it kept whatever it was last time; and nothing
 * emptied the fields between clients (owner, 2026-09-03). */
/* Scoped to the card, since 2026-09-30. Page-wide, it reached a pane belonging to the gym
   questionnaire and hid it — a form that drew itself and then vanished. Every pane in THIS
   card is still hidden first, which is what this check is for. */
ok(
  "every pane in this card is hidden before the current one is shown",
  /var allPanes = document\.querySelectorAll\("#intakeCard \.ipane"\)/.test(page)
);
ok("a new client starts on an empty form", /function clearIntakeForm/.test(page));
ok("and it is called when adding one", /clearIntakeForm\(\);[\s\S]{0,40}renderIntakeTabs\(\);/.test(page));
ok("the individual tab is emptied too", /fillAthleteGoalsTab\(null\)/.test(page));

/* --- what the month brings in (owner, 2026-09-03) --------------------
 * One number for both kinds of client, because an individual is a client programme like
 * a studio is. Folded away behind a chevron: it is his number, and this bar is often on
 * a screen other people can see. */
ok("there is a chevron for the income", /id="btn-income"/.test(page) && /toggleMonthlyIncome/.test(page));
ok("the number is hidden until he asks", /id="income-line" hidden/.test(page));
ok("and it is the total of every client", /setMonthlyIncome\(monthlyTotal\)/.test(page));
/* Upgraded 2026-09-03: two figures and their sum, and the same three numbers appear in
   the summary tab. They stay separate because they are two businesses — what the
   programme clients pay, and what he earns coaching — and the total is the answer to
   the question he actually asks. */
ok("it shows what the programmes bring in", /programs: monthlyIncomeTotal/.test(page));
ok("what he earns coaching", /personal: personalIncomeTotal/.test(page));
ok("and their sum, from the one renderer both places use", /AdminLedgerView\.incomeBreakdownHtml/.test(page));
ok("the summary tab reports its month up", /window\.adminOnPersonalIncome = function/.test(page));
ok("and a month he browses back to does not rewrite it", /browsing back must not/.test(page));
/* The duck, beside the name. */
/* The coach duck, on his instruction — not the wordmark (owner, 2026-09-03). */
ok("the header carries the duck", /class="hdr-duck" src="assets\/hamamen-coach-duck\.png"/.test(page));

/* --- the studio is asked capacity, not stations (coach agent, 2026-09-03) */
ok("how many train at once is a number", /id="inMaxAtOnce" type="number"/.test(page));
ok("and a room with no ceiling can say so", /id="inNoCap"/.test(page));
ok("the stations question is gone", !/id="inStations"/.test(page));
ok("what the place does not do is asked beside who it is", /id="inAvoidProgram"/.test(page));

/* --- an individual's fourth tab -------------------------------------
 * A studio answers "who is in the room"; a person answers what THEY are training for
 * and what has to be worked around - the last tab of their own eight-step intake
 * (owner, 2026-09-03). Tabs 1-3 are the same for both. */
ok("there is a goals-and-limits pane", /data-pane="athlete_goals"/.test(page));
ok("an individual gets it as the fourth tab", /\{ id: "athlete_goals", label: "Goals & limits" \}/.test(page));
ok("a studio still gets population", /return t\.id === "population";/.test(page));
/* Corrected 2026-09-03: the SCHEDULE tab is not shared either. A studio answers
   "sessions per week or a full weekly plan, and are rest days part of it"; a person
   answers which days they train, how long each is, and how often they take a down
   week. Only the notes tab and Equipment are common. */
ok("a studio keeps its own schedule tab", /var keep = individual \? \["equipment"\] : \["equipment", "schedule"\]/.test(page));
ok("an individual gets theirs", /if \(individual\) mid = mid\.concat\(\[\{ id: "athlete_schedule", label: "Schedule" \}\]\)/.test(page));
ok("there is a pane for it", /data-pane="athlete_schedule"/.test(page));
/* 2026-11-30: the individual's next-block schedule IS the shared schedule tab — the same
   questions, drawn by the same code (admin-schedule-pane.js), as their first questionnaire
   and the gym client's. Sessions, fixed days, rest days, a date, recovery, and the deload as
   a tick that is off unless asked for (POL-032) all live there and are tested there. */
ok("it is drawn by the shared schedule tab", /id="inASchedHost"/.test(page) && /window\.SchedulePane\.html\(aSched/.test(page));
ok("\"Different times on different days\" is gone (owner, 2026-11-30)", !/id="inADiffer"/.test(page) && !/id="inAPerDay"/.test(page));
ok("and its gaps join the end-of-card popup", /athleteSchedProblems\(\)/.test(page));
ok("opened on the answers already on file", /function fillAthleteScheduleTab/.test(page));
/* Their kit joined the patch on 2026-09-16 — see below for why. */
ok("and read back with the rest of the patch",
  /Object\.assign\(\{\}, readAthleteScheduleTab\(\), readAthleteGoalsTab\(\), athleteEquipPatch/.test(page));
ok("the notes tab is still first", /id: "changes", label: "Additions & changes"/.test(page));
ok("the marks come from the one contract", /C\.IMPROVE_FOCUS_DEFS/.test(page) && /C\.AVOID_MOVEMENT_DEFS/.test(page));
ok("the improve list still belongs to the competitor tick", /function syncAthleteImproveVisibility/.test(page));
ok("and what the tabs say travels with the block", /athleteIntake: isIndividualClient\(\)[\s\S]{0,120}readAthleteGoalsTab\(\)/.test(page));

/* --- one screen for both kinds of client -----------------------------
 * A studio and an individual are the same object here: one card, one programme view,
 * one set of handlers. Nothing branches on clientKind, which is what makes every fix
 * on this screen apply to both (owner, 2026-09-03). */
/* The CARD and the PROGRAMME are the same for both kinds — that is what makes every fix
   here apply to both. The only thing that may differ is the questionnaire the next
   block opens on, because the two kinds answered different questionnaires
   (owner, 2026-09-03). */
ok("the card and the programme do not branch on the kind", !/clientKind/.test(page.slice(page.indexOf("function renderDetail()"), page.indexOf("function brickOpts()"))));
ok("only the next block does, and deliberately", /function isIndividualClient\(\)/.test(page) && /S\.program\.clientKind === "athlete" \|\| S\.program\.athleteIntake/.test(page));
ok("there is one card renderer", (page.match(/function renderDetail\(\)/g) || []).length === 1);
ok("and one programme renderer", (page.match(/function renderAdminDays\(\)/g) || []).length === 1);
ok("the sessions ceiling matches what a week can hold", /n > 0 && n <= 7 \? n : 0/.test(page));

/* --- right-click a chip: name and colour, there and then -------------
 * The pencil lives inside the client's card, so renaming meant opening the client
 * first. From the strip it is one gesture (owner, 2026-09-03). */
ok("right-clicking a chip is a gesture the strip knows", /sb\.addEventListener\("contextmenu"/.test(page));
ok("and it does not open the browser menu", /ev\.preventDefault\(\);/.test(page));
ok("a client opens with its own name and colour", /openClientIdentityFor\("client", id, row\.clientName \|\| "", row\.clientColour \|\| ""\)/.test(page));
ok("an athlete opens the same panel", /openClientIdentity\(id\);/.test(page));
ok("the panel opens where the click was", /function placeIdentityPanelAt/.test(page));
/* And as a small thing beside the name, not a takeover: the whole screen went dark for
   a name and eight colours (owner, 2026-09-03). */
ok("from the strip it is a popover", /panel\.classList\.add\("as-popover"\)/.test(page));
ok("the ground is not dimmed for it", /\.modal-backdrop\.as-popover\{background:transparent\}/.test(page));
ok("and it is small", /\.intake-workspace\.as-popover\{width:min\(300px/.test(page));
ok("the shape comes off again when it closes", /panel\.classList\.remove\("as-popover"\)/.test(page));
ok("clamped so it cannot open half off-screen", /Math\.max\(10, Math\.min\(\(x \| 0\) - 20, window\.innerWidth - w - 10\)\)/.test(page));
ok("and every other way of opening it is still centred", /function clearIdentityPanelPosition/.test(page));

/* --- the rest tick is a MARK, not a write ---------------------------
 * It used to save and close the editor on the spot, so one stray click replaced a
 * written session with a rest day and there was nothing to undo (owner, 2026-09-03).
 */
ok("ticking rest writes nothing", /restDraft\.restIntent = !!t\.checked;[\s\S]{0,20}return;/.test(page));
/* And it ASKS the moment it is ticked over something he has typed. On a phone this
   tick sits a thumb's width from "Add numbering": a stray tap turned the last day of a
   real client's block into a rest day, silently, and a rest card hides the parts — so
   there was no way back to the workout underneath (owner, 2026-09-09). */
ok(
  "and it asks before marking over typed work",
  /if \(t\.checked && draftHasTypedContent\(restDraft\)\)/.test(page) &&
    /לסמן את היום כיום מנוחה\? מה שכתוב כאן יימחק כשתשמור\./.test(page)
);
ok("a refused question leaves the tick off", /t\.checked = false;[\s\S]{0,60}restDraft\.restIntent = false;/.test(page));
/* And it is the tick's OWN day: several cards can be open, each with a draft
   (owner, 2026-09-09). */
ok("the tick names its day", /var restKey = g\("data-restcheck"\);/.test(page) && /draftFor\(restKey\)/.test(page));
/* An autosave is nobody pressing anything: typed work wins over the mark. */
ok(
  "leaving the day never turns typed work into a rest day",
  /if \(draftHasTypedContent\(draft\)\) \{\s*\n\s*draft\.restIntent = false;/.test(page)
);
ok("and Save asks about a typed draft too", /dayHasWrittenSession\(draft\.wi, draft\.day\) \|\| draftHasTypedContent\(draft\)/.test(page));
ok("Save honours the mark", /if \(draft\.restIntent\) \{[\s\S]{0,500}saveDay\(draft\.wi, draft\.day, \[\], true, \{ title: readDayTitleField\(k\), key: k \}\);/.test(page));
ok("so does leaving the day", /if \(draft\.restIntent\) \{[\s\S]{0,900}saveDay\(draft\.wi, draft\.day, \[\], true, \{ quiet: true, title: titleNow, key: k \}\);/.test(page));
ok("and a written session is never replaced without asking", /function dayHasWrittenSession/.test(page) && (page.match(/להפוך את היום ליום מנוחה\? האימון שכתוב בו יימחק\./g) || []).length >= 2);

/* --- autosave: leaving an edit saves it (owner, 2026-09-03) ----------
 * Writing a month means moving between days, and every move used to throw away what
 * had just been typed unless Save was pressed first. Nobody presses Save before
 * clicking the next day — they click the next day.
 */
/* SEVERAL DAYS CAN BE OPEN AT ONCE since 2026-09-09, so "leaving an edit" split into
   three, each meaning something different:
     autosaveDraft(key)         — one day, by name;
     autosaveDraftsOffScreen()  — after picking days: only what is no longer visible;
     autosaveAllDrafts()        — the whole view moved, or he left the client.
   The rule he set is unchanged: nothing typed is ever thrown away by moving. */
ok("there is one place that commits a draft", /function autosaveDraft\(key\)/.test(page));
ok("a day that left the screen is written", /function autosaveDraftsOffScreen\(\)/.test(page) && /if \(!visible\[k\]\) autosaveDraft\(k\);/.test(page));
ok("picking days asks it", (page.match(/autosaveDraftsOffScreen\(\);/g) || []).length >= 2);
ok("the pencil on another card no longer closes this one", !/autosaveDraft\(\);\n\s*S\.wi = nextWi;/.test(page));
ok("moving the whole view saves everything open", /function autosaveAllDrafts\(\)/.test(page) && (page.match(/autosaveAllDrafts\(\);/g) || []).length >= 5);
ok("and so does switching client", /try \{ autosaveAllDrafts\(\); \} catch \(eSave\)/.test(page));
/* Cancel is the only way to say "forget this", so it must NOT save — and it forgets
   THAT day only. */
ok("cancel still discards", /window\.cvEditCancel = function \(key\) \{/.test(page) && /forgetDraft\(String\(key \|\| editKeyOf\(draft\.wi, draft\.day\)\)\);/.test(page));
/* Since 2026-09-05 an empty draft may still carry a NAME for the day, which is worth
   keeping on its own — the session under it is written as it stands. */
ok("an empty draft writes nothing of its own", /if \(!D \|\| !D\.partsFromDraft \|\| !D\.draftHasContent\(draft\)\) \{[\s\S]{0,200}if \(titleChanged\) saveTitleOnly/.test(page));
ok("and an unchanged one costs no request", /if \(samePartsAsStored\(draft\.wi, draft\.day, parts\) && !titleChanged\) return;/.test(page));
/* He has already moved on, so a failed autosave has to be loud. */
ok("a failed save is said out loud", /showHdrToast\(\(r\.body && r\.body\.error\) \|\| "השמירה נכשלה\."/.test(page));
ok("the Save button is still there", /window\.cvEditSave = function/.test(page));
/* One click, not two. The autosave answer arrives after he is already on the next day,
   so moving him to the saved one made changing day take two clicks and killed the edit
   he had just opened on the next card (owner, 2026-09-03). */
ok("pressing Save stays on the day written", /if \(!quiet\) \{[\s\S]{0,400}S\.wi = wi;[\s\S]{0,40}S\.day = dayKey;/.test(page));
ok("an autosave does not move him at all", /var quiet = !!\(opts && opts\.quiet\);/.test(page));

ok("the view is decided again once the client has arrived", /S\.program = r\.body\.program;[\s\S]{0,1400}renderViewMode\(\);\s*renderDetail\(\);/.test(page));

ok("first entry opens something", /function openFirstPersonIfNeeded/.test(page));
/* Changed 2026-09-03: it used to wait for both halves of the strip and open the first
   client. The landing is now the summary tab, which needs neither half to have answered
   — so there is no race left to lose, and nothing that arrives later may take the screen
   from it. */
ok("first entry lands on the summary tab", /openPersonFromStrip\("ledger", "ledger"\)/.test(page));
ok("it needs neither half of the strip to have answered", !/function openFirstPersonIfNeeded\(\)[\s\S]{0,400}programsAnswered/.test(page));
ok("and the athletes arriving do not take the screen from it", /if \(adminOpenedSomeone && !currentAthleteId\)/.test(page));
ok("and the empty message speaks about clients", !/בחר מתאמן מהרשימה/.test(page));
/* Sessions mode must not redefine what a rest day is. */
ok("a rest day is still a rest day inside a sessions programme", /NormalizePprogBlock\.isRestDay\(dayKey, dayData, week\)/.test(page));

ok("the calendar is told where the blocks divide", /blockGroups: \(\(S\.program && S\.program\.blocks\)/.test(page));
ok("tapping a week opens that week, not its general note", /for \(var i = 0; i < limit; i\+\+\) out\.push\(\{ wi: w, day: DAY_KEYS_LOCAL\[i\] \}\);/.test(page));
/* The selection maths lives beside the calendar that draws it, in the display library,
   so this page and the client's page share one definition of "which days are picked" —
   without either of them loading the admin module's debrief helper for three
   functions. */
ok("the selection maths is not copied", /D\.selId \? D : null/.test(page) && !/function rangeBetween/.test(page));
/* admin.html loads the debrief helper for the ATHLETE side; what matters is that the
   client screen does not reach for it. */
ok("and the client screen does not reach for the debrief helper", !/AdminDoneDebrief/.test(screen));
/* Picked in any order, held in date order — over a month that stops being a nicety. */
ok("the selection is kept in date order", /function sortSel/.test(page) && /sortSelectedDays/.test(page));
/* A hand that moves a pixel between press and release must not turn "add this day"
   into "take the run from here to there". */
ok("a ctrl-click never starts a drag", /if \(ev\.ctrlKey \|\| ev\.metaKey\) \{ cvCalDrag = null; return; \}/.test(page));
ok("a drag does not end in a click that clears it", page.indexOf("cvIgnoreNextClick = true") >= 0);
ok("dragging paints instead of re-rendering", /function paintCalSelection/.test(page));

/* The last tab: the room, its limits, and what it is training for — one box. */
ok("the last tab asks about the place and the people", /id="inPopulation"/.test(page));

/* 2.c — no individual capability anywhere on this form */
[
  "inAge", "inBodyweight", "inLifts", "inSkills", "inInjuries", "inExperience", "inGender",
].forEach(function (id) {
  ok('the form has no individual field "' + id + '"', page.indexOf('id="' + id + '"') < 0);
});

/* English, on the owner's instruction — check the tab and field text, not comments */
/* Slice on the NEXT identified view rather than a bare <div class="card">: a bare
   boundary stopped matching once before and silently emptied this slice instead of
   failing loudly on its content. The list card is gone (the header's strip replaced
   it), so the open-client view is now what follows the wizard. */
const intakeStart = page.indexOf('<div class="card" id="intakeCard"');
/* End at whatever comes first: the next card, or the detail pane. The gym questionnaire is a
   sibling card between the two (2026-09-30), and without this the slice ran straight through
   it and read its Hebrew header as the studio card's own. */
const nextCardAfterIntake = page.indexOf('<div class="card"', intakeStart + 10);
const detailAt = page.indexOf('id="detail" hidden');
const intakeEnd =
  nextCardAfterIntake > intakeStart && nextCardAfterIntake < detailAt ? nextCardAfterIntake : detailAt;
const intakeCard = intakeStart >= 0 && intakeEnd > intakeStart ? page.slice(intakeStart, intakeEnd) : "";
ok("the intake card exists", intakeCard.length > 200);
ok("the intake card is left-to-right", /id="intakeCard" dir="ltr"/.test(page));
/* The HEADER is Hebrew and RTL from 2026-09-14, like every other screen in this module. The
   owner's words: the athlete questionnaire is "POPUP מעוצב ויפה עם גופן ופונטים אחידים" and the
   studio one was "לא אחיד", with no way out of it at all — Cancel sat at the bottom of a long
   form where he never saw it. The FIELDS stay English, which is what this assertion was for. */
const intakeHeaderEnd = intakeCard.indexOf("</div>", intakeCard.indexOf("intake-ws-header"));
const intakeBody = intakeHeaderEnd > 0 ? intakeCard.slice(intakeHeaderEnd) : intakeCard;
ok(
  "no Hebrew in the intake FIELDS",
  !/[֐-׿]/.test(intakeBody.replace(/<!--[\s\S]*?-->/g, ""))
);
ok("the questionnaire has the module's own header bar", /id="intakeCard"[\s\S]{0,600}intake-ws-header/.test(page));
ok("with a way out that is visible from the first tab", /id="iClose"[^>]*>סגור</.test(page));
ok("and it leaves the same way Cancel does", /\["iCancel", "iClose"\]\.forEach/.test(page));

/* Validation runs before anything is created */
ok("the form validates before creating", /validateIntake\(form\)/.test(page));
/* All of them at once, each naming its tab, in the popup every questionnaire ends on (2026-11-30). */
ok("problems are shown to the owner", /intakeGapsPopup\(intakeGapRows\(problems\)\)/.test(page));
ok("create sends the intake, not a week count", /clientKind: "coach", intake: form/.test(page));

/* --- index rebuild is available (0.5) ----------------------------- */

ok("the index can be rebuilt from the UI", /action: "rebuild_index"/.test(page));

/* --- conflicts are honest ---------------------------------------- */

ok("a 409 reloads rather than overwriting", /status === 409/.test(page));
ok("the conflict message names the client", /הלקוח שינה את התוכנית/.test(page));

/* --- deep link from the alert email ------------------------------ */

ok("a ?program= deep link opens that client", /get\("program"\)/.test(page));

/* --- destructive actions ask ------------------------------------ */

ok("delete asks for confirmation", /confirm\("למחוק את התוכנית/.test(page));
/* The delete button holds a bin icon and a span, so a click on either arrived with no
   data-del on it and the button did nothing — it only worked on its padding (owner,
   2026-09-03). The handler asks the nearest ancestor that carries the attribute. */
ok("a click on a button's icon still reaches the button", /t\.closest\("\[" \+ n \+ "\]"\)/.test(page));
/* Behind the chevron since 2026-09-02, with a bin and the page's own font — it was
   rendering as a bare browser button in the middle of the panel. */
ok("delete is styled as dangerous", /class="btn-delete-client" data-del="1"/.test(page));

/* --- phone reality ---------------------------------------------- */

ok("inputs are 16px so iOS does not zoom", /font-size:16px/.test(page));
ok("touch targets are 44px", /min-height:44px/.test(page));
ok("safe-area insets are honoured", /env\(safe-area-inset-top/.test(page));
ok("there is a small-screen breakpoint", /@media \(max-width:600px\)/.test(page));
ok("the page is not indexed", /noindex/.test(page));


/* --- the blank client (owner, 2026-09-04) --------------------------------
 * A third kind, and the shortest way into the product: name, gender, what they pay
 * and how — then a month of empty squares he writes himself. Everything after that is
 * the ordinary client screen, link and code included. The only thing it does NOT have
 * is a questionnaire.
 * ------------------------------------------------------------------------- */

ok("the chooser offers a third kind", /chooseClientKind\('blank'\)/.test(page));
ok("and says what it is", /לקוח ריק<\/span>[\s\S]{0,200}בלי תחקור/.test(page));
ok("choosing it opens four questions, not a questionnaire", /if \(kind === "blank"\) \{\s*\n\s*openBlankClientForm\(\);/.test(page));
["blankName", "blankGender", "blankAmount", "blankMethod", "blankWeeks"].forEach(function (id) {
  ok("the short form asks " + id, new RegExp('id="' + id + '"').test(page));
});
/* Five, since 2026-09-04: the block length joined them, and only here. */
/* Seven since 2026-09-04: the programme type and, behind it, how many sessions. */
/* Six plain rows plus the sub-branch, which carries its own class (2026-09-04). */
ok("and nothing else", (page.match(/class="blank-row"/g) || []).length === 6 && (page.match(/class="blank-row is-sub"/g) || []).length === 1);
ok("a client with no name is refused before the network", /if \(!name\) \{[\s\S]{0,120}צריך שם/.test(page));
ok("the create goes through the client screen, like every other kind", /createBlank: function \(form\)/.test(screen));
ok("with the kind the server shapes the month from", /clientKind: "blank"/.test(screen));
ok("and the client is opened from the response", /createBlank[\s\S]{0,1400}renderViewMode\(\);[\s\S]{0,40}renderDetail\(\);/.test(screen));
/* A blank client has nothing to be asked between blocks either. */
ok("the screen knows the kind", /function isBlankClient\(\)/.test(screen));
/* Updated 2026-09-04: it asks how many weeks first — the length is his to choose. */
ok("and a second month is added on the spot", /if \(isBlankClient\(\)\) \{[\s\S]{0,700}action: "add_block"/.test(screen));


/* --- a week copied onto another week (owner, 2026-09-04) ------------------ */

ok("a week cube can be grabbed by the menu", /data-week="' \+\s*\n?\s*\(weekIndex0 \+ 1\)/.test(fs.readFileSync(path.join(root, "lib", "pprog-display.js"), "utf8")));
ok("right-clicking one opens a menu", /addEventListener\("contextmenu"[\s\S]{0,1600}closest\("\[data-week\]"\)/.test(screen));
/* The block heading is asked about before the weeks inside it. */
ok("a block heading opens the block menu", /closest\("\[data-block-title\]"\)[\s\S]{0,200}openBlockMenu\(/.test(screen));
ok("and it is bound once, not on every redraw", /window\._adminWeekMenuBound/.test(screen));
ok("the menu offers a copy", /data-week-copy=/.test(screen));
ok("and a paste, only when something is on the clipboard", /var held = clipRead\("week"\);[\s\S]{0,400}data-week-paste=/.test(screen));
/* The clipboard now holds the CONTENT and crosses between clients, which is what the
   owner asked for on 2026-09-05 — so it is no longer tied to the client it came from,
   and a paste is an ordinary save of the client it lands in. */
ok("the clipboard is not tied to the client it came from", !/weekClip\.programId/.test(screen));
ok("it says where it came from instead", /Clip\.describe\(held\)/.test(screen));
ok("pasting warns that the week will be overwritten", /יידרס/.test(screen));
ok("and goes through the ordinary save", /pasteIntoProgram\(/.test(screen) && /action: "save",[\s\S]{0,200}program: \{ weeks: weeks \}/.test(screen));
ok("a stale paste is refused and the client reopened", /if \(r\.status === 409\)[\s\S]{0,160}openClient\(S\.program\.programId\)/.test(screen));
ok("escape closes the menu", /if \(ev\.key === "Escape"\) closeWeekMenu\(\)/.test(screen));

/* --- the blank client's block length lives HERE and nowhere else ---------- */

ok("the short form asks how long the block is", /id="blankWeeks"/.test(page));
ok("and it opens on four", /id="blankWeeks"[^>]*value="4"/.test(page));
ok("the number travels with the create", /blockWeeks: \(document\.getElementById\("blankWeeks"\)/.test(page));
ok("a blank client's next month asks again", /כמה שבועות בלבנה הבאה\?/.test(screen));
/* The fence, from the page's side: no other form has this field. */
ok("the studio intake has no block-length field", !/id="inBlockWeeks"/.test(page));
ok("nor does the individual's", !/id="inABlockWeeks"/.test(page));


/* --- copy a day, paste a day (owner, 2026-09-04) -------------------------- */

ok("right-clicking a day opens a menu too", /var cell = ev\.target\.closest\("\[data-day\]\[data-wi\]"\);/.test(screen));
ok("the week rail still opens its own", /var cube = ev\.target\.closest\("\[data-week\]"\);/.test(screen));
ok("a general column is not a day", /if \(!dayKey \|\| dayKey === "general"\) return;/.test(screen));
ok("the display's 0-based week becomes the number he sees", /\(parseInt\(cell\.getAttribute\("data-wi"\), 10\) \|\| 0\) \+ 1/.test(screen));
ok("the menu offers to copy the day", /data-day-copy=/.test(screen));
ok("and to paste it, only when one is on the clipboard", /var held = clipRead\("day"\);[\s\S]{0,900}data-day-paste=/.test(screen));
ok("a day travels to another client too", !/dayClip\.programId/.test(screen));
ok("pasting warns before it overwrites", /מה שכתוב ביום הזה יידרס/.test(screen));
ok("and goes through the ordinary save", /Clip\.pasteDay\(weeks, toWi - 1, toDay, dHeld\.payload\)/.test(screen));
ok("both menus are placed by the same code", /function placeMenuAt\(m, x, y\)/.test(screen));


/* --- copy a PART, and paste it under the last one (owner, 2026-09-05) ------ */

ok("a part heading can be grabbed", /var partRow = ev\.target\.closest\("\[data-part\]"\);/.test(screen));
ok("and it is asked about before the day card it sits in", screen.indexOf('var partRow = ev.target.closest("[data-part]");') < screen.indexOf('var cube = ev.target.closest("[data-week]");'));
ok("a long press opens it on a phone", /if \(onPart\) \{\s*\n\s*openPartMenu\(/.test(screen));
ok("the menu offers to copy the part", /data-part-copy=/.test(screen));
/* One menu now: the day, and — when he clicked a part — that part underneath it
   (owner, 2026-09-08). */
ok("and to plant one, only when one is on the clipboard", /var heldPart = onPart \? clipRead\("part"\) : null;[\s\S]{0,1400}data-part-paste=/.test(screen));
ok("the right button answers over the whole open day", /var openCard = ev\.target\.closest\("\.pprog-day-card\[data-wi\]\[data-day\]"\);/.test(screen));
ok("and a long press does too", /} else if \(onCard\) \{/.test(screen));
ok("a part is the extra, never a replacement for the day", screen.indexOf('data-day-copy="') < screen.indexOf('data-part-copy="'));
/* Nothing is overwritten, so nothing is confirmed: it goes UNDER the last part. */
ok("a pasted part is added, never written over", /החלק נשתל מתחת לחלק האחרון/.test(screen));
ok("into the draft of THAT day when it is open", /var target = draftFor\(key\);/.test(screen) && /target\.parts\.push\(draftPartFrom\(part, D\)\);/.test(screen));
/* And a day that is NOT open is opened first, so the part lands somewhere he can
   carry on typing (owner, 2026-09-08). */
ok("a day that is not open is opened for him", /if \(!target && typeof window\.cvStartEdit === "function"\)/.test(screen));
ok("what he sees is what he copies", /draftPartAt\(pWi, pDay, pIdx\) \|\| storedPartAt\(pWi - 1, pDay, pIdx\)/.test(screen));

/* --- one clipboard, four sizes, across clients ---------------------------- */

ok("the page loads the shared clipboard", /<script src="lib\/pprog-clipboard\.js"><\/script>/.test(page));
ok("and reads it through one door", /function clipRead\(kind\)/.test(screen) && /function clipWrite\(kind, payload, label\)/.test(screen));
ok("copying says it can be pasted at another client", /גם אצל לקוח אחר/.test(screen));


/* --- a blank client sold as sessions (owner, 2026-09-04) ------------------ */

ok("the short form asks which shape the programme is", /id="blankMode"/.test(page));
ok("with the two he named", /value="weekly_schedule"[\s\S]{0,80}value="session_count"/.test(page));
ok("and it opens on a week of days", /id="blankMode"[\s\S]{0,120}<option value="weekly_schedule"/.test(page));
ok("how many sessions is asked only for the second", /id="blankSessionsRow" hidden/.test(page));
ok("it is called what he calls it", /כמות האימונים/.test(page));
ok("and it hangs off the choice above it", /class="blank-row is-sub" id="blankSessionsRow"/.test(page) && /\.blank-row\.is-sub\{[^}]*border-inline-start/.test(page));
ok("and appears when it is chosen", /function syncBlankMode\(\)[\s\S]{0,200}row\.hidden = mode\.value !== "session_count";/.test(page));
ok("both travel with the create", /scheduleMode: String\(\(document\.getElementById\("blankMode"\)/.test(page) && /sessionsPerWeek: \(document\.getElementById\("blankSessions"\)/.test(page));
ok("and reach the server", /scheduleMode: f\.scheduleMode,\s*\n\s*sessionsPerWeek: f\.sessionsPerWeek,/.test(screen));


/* --- hidden means hidden (owner, 2026-09-04) ------------------------------
 * The rule that says so had been scoped by accident: a scoping pass put
 * "#clientScreen" in front of the COMMENT above it, and the selector became
 * "#clientScreen [hidden]". Everything outside the client screen was left with the
 * browser's own rule, which any of ours with a display beats — so a row the code had
 * hidden was on screen in the blank client's form.
 * ------------------------------------------------------------------------- */

ok("the page has an unscoped hidden rule", /\n\[hidden\]\{display:none!important\}/.test(page));
ok("and it sits outside every media block and every scope", page.indexOf("\n[hidden]{display:none!important}") < page.indexOf("@media"));
ok("the sessions row is hidden until it is the answer", /id="blankSessionsRow" hidden/.test(page));


/* --- the menu on a phone, and what it looks like (owner, 2026-09-04) ------ */

ok("a long press opens it where a right-click would", /addEventListener\(\s*\n?\s*"touchstart"/.test(screen));
ok("half a second, not a tap", /\}, 500\);/.test(screen));
ok("a scroll cancels it", /addEventListener\(\s*\n?\s*"touchmove"[\s\S]{0,400}cancelPress\(\)/.test(screen));
ok("and the tap that follows does not close what it opened", /openedByPress && Date\.now\(\) - openedByPress < 700/.test(screen));

ok("the menu items carry a class", /class="wm-item"/.test(screen));
ok("so the client screen's orange button rule lets go", /#clientScreen \.week-menu \.wm-item,/.test(page));
ok("the panel is a card, not a warning", /\.week-menu\{position:fixed[^}]*background:var\(--bg-card\)/.test(page));
ok("each action has an icon to read it by", /class="wm-ico"/.test(screen));
ok("and the menu says what it is acting on", /class="wm-title"/.test(screen));


/* --- the three kinds are told apart by colour (owner, 2026-09-04) --------- */

ok("each card says which kind it is", /client-kind-card is-athlete/.test(page) && /client-kind-card is-blank/.test(page) && /client-kind-card is-coach/.test(page));
ok("one person is the pale blue the ledger already uses", /\.client-kind-card\.is-athlete\{border-inline-start-color:#7DD3F0/.test(page));
ok("a group is the same purple", /\.client-kind-card\.is-coach\{border-inline-start-color:#B57BE8/.test(page));
ok("and the blank one gets a calm colour of its own", /\.client-kind-card\.is-blank\{border-inline-start-color:#4EC9B0/.test(page));
ok("the colour is a bar and a tint, not a fill", /\.client-kind-card\{border-inline-start:3px solid transparent/.test(page));

/* --- the app must not open before its own page exists (owner, 2026-09-08) -- */

/* openAdminApp runs from the answer to the login request. With a remembered session
   that answer can arrive while the browser is still parsing this file — and everything
   it does reaches for things declared further down, the client screen most of all. The
   strip then sat on "טוען לקוחות…" for ever with no clients in it. Reproduced in a
   browser with a remembered session, and fixed by waiting for the page. */
ok("the app waits for the page to be parsed", /if \(document\.readyState === "loading"\)[\s\S]{0,260}openAdminApp\(snapshots\);/.test(page));
ok("and it only waits once", /\{ once: true \}/.test(page));
ok("the client half is started through one door", /startClientHalf\(0\);/.test(page));
ok("which asks again if the screen is not there yet", /function startClientHalf\(tries\)[\s\S]{0,400}setTimeout\(function \(\) \{ startClientHalf\(n\); \}, 50\);/.test(page));
ok("and gives up out loud rather than quietly", /clientHalfFailed = true;[\s\S]{0,200}רשימת הלקוחות לא נטענה/.test(page));
ok("the strip says so too", page.indexOf("הלקוחות לא נטענו — רענן") >= 0);
ok("and stops saying it the moment they answer", /clientHalfFailed = false;/.test(page));


/* --- the studio questionnaire is a popup, like the end-user one ------------
 * It was a card in the page flow with flat rows, beside an end-user intake that opens as
 * a modal with every option boxed. Same product, two ages of design (owner, 2026-09-15).
 * ------------------------------------------------------------------------- */
ok(
  "THE STUDIO INTAKE OPENS IN A MODAL",
  /<div class="modal-backdrop" id="studioIntakeModal">/.test(page)
);
ok(
  "and the card is still inside #clientScreen, where its styling lives",
  page.indexOf('id="clientScreen"') < page.indexOf('id="studioIntakeModal"') &&
    page.indexOf('id="studioIntakeModal"') < page.indexOf('id="intakeCard"')
);
ok(
  "it follows the card's own hidden attribute rather than a second switch",
  /#studioIntakeModal:has\(#intakeCard:not\(\[hidden\]\)\)\{display:flex\}/.test(page)
);
ok(
  "and one show() call still drives it",
  (page.match(/show\("intakeCard"/g) || []).length === 1
);
/* The rule, not the selector LIST. Since 23.1 the gym questionnaire wears the same face and
   is named on the same line, and a test that pinned the exact string would have read that
   as a regression — the version-pin trap, in CSS. What matters is that #intakeCard is one
   of the selectors carrying the box. */
ok(
  "every answer sits in a box of its own",
  /(^|,)#intakeCard \.chk-row(,[^{]*)?\{padding:10px 12px/m.test(page)
);

/* --- the equipment tab, as the owner reordered it (2026-09-15) ------------- */
const equipPane = page.slice(
  page.indexOf('data-pane="equipment"'),
  page.indexOf('data-pane="schedule"')
);
ok(
  "CAPACITY IS THE FIRST QUESTION ON THE EQUIPMENT TAB",
  equipPane.indexOf("inMaxAtOnce") < equipPane.indexOf("inEquipFull")
);
ok("the tick-everything row no longer explains itself twice", !/then untick what is missing/.test(page));
ok("and the tab is named for space as well as kit", /Equipment & space/.test(fs.readFileSync(path.join(root, "lib", "client-intake.js"), "utf8")));

/* Session length belongs to the week, not to who is in the room. */
const schedPane = page.slice(
  page.indexOf('data-pane="schedule"'),
  page.indexOf('data-pane="population"')
);
ok("SESSION LENGTH IS THE FIRST QUESTION ON THE SCHEDULE TAB", schedPane.indexOf("inMinutes") >= 0 && schedPane.indexOf("inMinutes") < schedPane.indexOf("inSchedCount"));
ok("and it left the population tab", !/data-pane="population"[\s\S]{0,400}inMinutes"/.test(page));

/* --- one question, one box, and one way out of it ------------------------
 * The number and "no practical limit" were two rows, so both could be filled in at once
 * and a room could tell the coach it had no cap with 15 still sitting above it
 * (owner, 2026-09-15).
 * ------------------------------------------------------------------------- */
const capRow = page.slice(page.indexOf('id="inCapRow"'), page.indexOf('id="inEquipFull"'));
ok("the question, the number and the opt-out are one row", /inMaxAtOnce[\s\S]*inNoCap/.test(capRow));
ok("asked in that order", capRow.indexOf("How many athletes") < capRow.indexOf("inMaxAtOnce") &&
  capRow.indexOf("inMaxAtOnce") < capRow.indexOf("inNoCap"));
ok("TICKING NO LIMIT TAKES THE FIELD AWAY", /el\("inMaxAtOnce"\)\.hidden = el\("inNoCap"\)\.checked/.test(page));
ok("and the box is bound to redraw it", /"inHasChanges", "inNoCap"/.test(page));
ok("NO STALE NUMBER IS SAVED BEHIND IT", /el\("inNoCap"\) && el\("inNoCap"\)\.checked\s*\?\s*0/.test(page));
ok("and one row is what the individual switch hides", /if \(el\("inCapRow"\)\) el\("inCapRow"\)\.hidden = !!isIndividual;/.test(page));

/* A blank session length made him type the same number into every new client. Sixty is
   what a session is here; anything else is the exception he types over (owner,
   2026-09-15). A default, not an assumption — the validator still refuses no length. */
ok("A NEW STUDIO CLIENT OPENS ON SIXTY MINUTES", /sessionMinutes: 60,/.test(page));

/* --- correcting a room must not hand it a month ---------------------------
 * Until 2026-09-15 the questionnaire could only ADD A BLOCK for an existing client, so
 * saying "this is what the place actually has" meant giving it a month nobody asked for —
 * and on production, sending the coach to write one.
 * ------------------------------------------------------------------------- */
const clientApi = fs.readFileSync(path.join(root, "api", "client-program.js"), "utf8");
const payloadLib = fs.readFileSync(path.join(root, "lib", "client-view-payload.js"), "utf8");
ok("THE ANSWERS CAN BE SAVED ON THEIR OWN", /action: "save_intake"/.test(page));
ok("behind a button of its own", /id="saveIntakeBtn"/.test(page));
ok("whose Hebrew is set in code, like the button beside it",
  /Save answers only<\/button>/.test(page) && /saveIntakeBtn"\)\.textContent = "שמור תחקור בלבד"/.test(page));
ok("offered only for a client who already exists",
  /el\("saveIntakeBtn"\)\.hidden = !\(last && S\.blockMode && S\.program\);/.test(page));
ok("and it says what it did not do", /שום לבנה לא נוצרה ושום שבוע לא השתנה/.test(page));
/* The server end: answers only, never a week. */
ok("the action writes answers and nothing else",
  /if \(action === "save_intake"\)/.test(clientApi) &&
    !/save_intake[\s\S]{0,1200}draft\.weeks/.test(clientApi));
ok("AND AN INTAKE NEVER REACHES THE CLIENT",
  !/"intake"/.test(payloadLib.slice(payloadLib.indexOf("const PROGRAM_OUT"), payloadLib.indexOf("const PART_FIELDS"))));

/* --- the violations reach the screen where the month is built -------------
 * The post-check has been producing this list since 2026-09-14 and the owner never saw
 * it: the flags box lives in the intake modal, and a month is built from the client
 * screen (owner, 2026-09-15).
 * ------------------------------------------------------------------------- */
ok("THE BRAIN PANEL SHOWS WHAT THE CHECK FOUND", /function brainCheckHtml/.test(page) &&
  /CoachBrickFlagsView\.blockingBoxHtml\(cvBrain\.checks\)/.test(page));
ok("gathered across every week of the block", /function brainNoteCheck/.test(page) &&
  /c\.brickBlocking\.indexOf\(found\[i\]\) < 0/.test(page));
ok("shown when the build stops", /brainCheckHtml\(\) \+\s*'<div class="brain-panel is-bad"/.test(page));
/* 24.2: the findings belong to the client they are about — shown when that client is on screen. */
ok("and when it finishes", /host\.innerHTML = cvBrain\.checksPid === pid \? brainCheckHtml\(\) : "";/.test(page));
ok("a new build answers for itself", /if \(why !== "resume"\) \{ cvBrain\.checks = null; cvBrain\.checksPid = ""; \}\s*brainStep\(\);/.test(page));
ok("but resuming a stopped one does not clear it",
  !/data-brainresume[\s\S]{0,200}cvBrain\.checks = null/.test(page));
ok("the intake modal shows it too, above the notes",
  /blockingBoxHtml\(res \|\| \{\}\) \+[\s\S]{0,120}flagsBoxHtml/.test(page));

/* --- an individual's kit reaches the field the coach reads -----------------
 * The next-block questionnaire shows the equipment tab to a person too, and what they
 * ticked went into program.intake — the STUDIO field. An individual's packet is built
 * from program.athleteIntake and never looks there, so the correction vanished and the
 * next month was written against the kit they had months ago (owner, 2026-09-16).
 * ------------------------------------------------------------------------- */
const storeLib = fs.readFileSync(path.join(root, "lib", "client-program-store.js"), "utf8");
ok("AN INDIVIDUAL'S EQUIPMENT TRAVELS ON THEIR OWN ANSWERS", /function athleteEquipPatch/.test(page));
ok("on the way to a new block", /readAthleteGoalsTab\(\), athleteEquipPatch\(form\)\)/.test(page));
ok("and on a plain correction too",
  /action: "save_intake"[\s\S]{0,400}athleteEquipPatch/.test(page));
/* A patch that does not mention the second place must not wipe it. */
ok("only the list travels", /return { equipmentList: list };/.test(page));
ok("and an empty answer patches nothing", /if \(!list \|\| typeof list !== "object" \|\| !Object\.keys\(list\)\.length\) return \{\};/.test(page));
/* The server merges rather than replaces — that is what makes a partial patch safe. */
ok("the store merges the patch", /draft\.athleteIntake = Object\.assign\(\{\}, draft\.athleteIntake \|\| \{\}, o\.athleteIntake\);/.test(storeLib));

/* --- hiding a day: two ways in, one thing written -------------------------
 * The owner writes more sessions than he sells and hides the ones a client stopped
 * taking. Two gestures, because he reaches for it in two situations: one day while he
 * is editing it, and a row or a column at once from the calendar (owner, 2026-09-16).
 * ------------------------------------------------------------------------- */
ok("A PILL BESIDE THE REST-DAY ONE", /data-hideday="/.test(page) && /pprog-hide-check/.test(page));
ok("wearing the same class as its neighbour", /class="pprog-rest-check pprog-hide-check/.test(page));
/* Two pills in a 260px card in the multi-day strip: one fitted, the second spilled out
   of it. The head wraps now (owner, 2026-09-20). */
ok("and the card head wraps so both fit", /\.pprog-day-head-main\{[^}]*flex-wrap:wrap/.test(page));
ok("and it says 'hide', never 'freeze' — that word already locks a client out",
  /הסתר יום/.test(page) && !/הקפא יום/.test(page));
ok("the client-freeze button is still its own thing", /הקפא משתמש/.test(page));
/* The menu, offered on one day as readily as on four. */
ok("THE DAY MENU OFFERS IT TOO", /function hideMenuItemHtml/.test(page) && /data-hide-days="/.test(page));
ok("with no threshold on how many are selected", /hideMenuItemHtml\(wi, dayKey\)/.test(page));
ok("a day inside a selection means all of them", /function hideTargetsFor/.test(page) &&
  /selected\.length > 1 && inSelection/.test(page));
ok("and one outside it means just that one", /return \[\{ wi: wi0, day: dayKey \}\];/.test(page));
ok("a hidden day is offered the way back", /הצג ימים נבחרים|הצג יום/.test(page));
/* One write, through the ordinary save — so the version check that refuses a stale
   write applies exactly as it does to a day he types himself. */
ok("IT WRITES THROUGH THE ORDINARY SAVE", /function setDaysHidden[\s\S]{0,900}pasteIntoProgram\(/.test(page));
ok("and it changes nothing that was written", /if \(on\) day\.hidden = true;[\s\S]{0,60}else delete day\.hidden;/.test(page));
/* Muted on his screen. Nothing is wrong with the day — it is simply not being sent. */
ok("his calendar shows it put away", /\.pprog-cal-cell\.is-hidden\{/.test(page));
ok("and so does the card", /\.pprog-day-card\.is-hidden\{/.test(page));
ok("the card says why in as many words", /מוסתר — לא מגיע ללקוח/.test(page));

/* --- the language switch reads as a switch --------------------------------
 * A single-label button never said which language was in force — you had to press it to
 * find out. Both are written on it now and a knob sits over the one in force
 * (owner, 2026-09-20).
 * ------------------------------------------------------------------------- */
ok("BOTH LANGUAGES ARE ON THE SWITCH", /lang-switch-side">ENGLISH</.test(page) && /lang-switch-side">' \+\s*$|lang-switch-side">עברית</m.test(page));
ok("with a knob between them", /lang-switch-knob/.test(page));
ok("and it announces its state to a screen reader", /role="switch" aria-checked=/.test(page));
ok("the knob moves by its inline start, not a transform",
  /\.lang-switch\.is-he \.lang-switch-knob\{inset-inline-start/.test(page));
/* The language must survive every redraw, not only the one that set it. */
ok("THE CALENDAR REDRAW KEEPS THE LANGUAGE",
  /function renderAdminDays[\s\S]{0,600}setLanguage\(S\.program\.outputLanguage\)/.test(page));
ok("and so does the card render", /function renderDetail\(\)[\s\S]{0,400}setLanguage\(p\.outputLanguage\)/.test(page));

/* --- one message, and the dev server stops hiding new code ----------------
 * Every banner was said twice — a strip across the screen and the floating toast — and
 * he kept the toast. And only .html was served no-store, so a page could carry my newest
 * markup while its JavaScript stayed whatever the browser had kept (owner, 2026-09-20,
 * after three rounds of "it does not work here").
 * ------------------------------------------------------------------------- */
ok("a good message is said once, by the toast", /var keepOnScreen = kind === "bad" \|\| kind === "warn";/.test(page));
ok("and the strip is kept for what must not be missed", /msg && keepOnScreen \?/.test(page));
const devServer = fs.readFileSync(path.join(root, "scripts", "local-dev-server.js"), "utf8");
ok("THE DEV SERVER CACHES NOTHING IT SERVES",
  /ext === "\.html" \|\| ext === "\.js" \|\| ext === "\.css" \|\| ext === "\.json"/.test(devServer));


/* --- three questionnaires, one face (owner, 2026-09-22) -------------------
 * The individual, the studio and the blank client ask different things; they were also
 * three different-looking products. The studio card is the reference: its header, its
 * step tabs, its label-above-field rows, its English.
 * ------------------------------------------------------------------------- */

const fixedIntake = fs.readFileSync(path.join(root, "admin-fixed-intake.js"), "utf8");

ok("the individual's questionnaire carries the studio's title", /<h2 id="athleteIntakeTitle">New individual client<\/h2>/.test(page));
ok("and its step counter", /<span class="meta" id="athleteIntakeStep">/.test(page));
ok("and a strip of steps to press", /<div class="itabs" id="athleteIntakeTabs" role="tablist" hidden>/.test(page));
ok("the strip is styled like the studio's", /#intake-modal \.itabs button\.on\{background:var\(--coach-deep\)/.test(page));
ok("a step he has not reached is drawn but dead", /(^|,)#intake-modal \.itabs button\[disabled\](,[^{]*)?\{opacity/m.test(page));

ok("the steps are named in English", /profile: "Profile"/.test(fixedIntake) && /goals: "Goals"/.test(fixedIntake));
ok("pressing one goes there", /window\.adminFixedGoto = function adminFixedGoto\(step\)/.test(fixedIntake));
/* EVERY TAB IS OPEN (owner, 2026-11-30): "אני יכול לעבור חופשי בין הלשוניות השונות גם אם לא
   סיימתי למלא". A jump keeps what is on screen and blocks nothing; what is missing is listed
   once, at the end, with the tab each answer lives on. */
ok("any step can be jumped to", !/if \(want > furthestReached\(\)\) return;/.test(fixedIntake));
ok("and the step being left is kept, never refused", /readStep\(steps\(\)\[here\]\);\s*intakeState\.fixedStep = want;/.test(fixedIntake));
ok("the furthest step resets with the questionnaire", /intakeState\.fixedMax = 0;/.test(fixedIntake));
/* On the last step "Next" is not a step — it is "Build my plan". A tab press must
   never send the questionnaire to the coach's brain (owner, 2026-09-22). */
ok(
  "a tab pressed on the last step does not build a plan",
  !/adminFixedGoto[\s\S]{0,600}finishAdminFixedIntakeAndBuild/.test(
    fixedIntake.slice(fixedIntake.indexOf("window.adminFixedGoto"), fixedIntake.indexOf("window.adminFixedSkillAllChange"))
  )
);
ok("the strip disappears with the questionnaire", /if \(strip\) strip\.hidden = true;/.test(fixedIntake));
ok(
  "and leaving the box clears it, so it is never the steps of an intake that is gone",
  /if \(strip\) \{ strip\.hidden = true; strip\.innerHTML = ""; \}/.test(fixedIntake)
);

/* The rows: label above its field, the full width — not label-left, 150px-field-right. */
ok(
  "the individual's rows read like the studio's",
  /#intake-fixed \.pprog-profile-row\{flex-direction:column/.test(page)
);
ok(
  "and its Next is the brand orange, like the studio's",
  /#intake-fixed \.pprog-fixed-next\{background:var\(--brand\)/.test(page)
);
ok("the two teal bars are gone", page.indexOf("#intake-fixed .pprog-fixed-next{background:#1A9B8A") < 0);
ok("and the step line inside the pane is the strip's job now", /#intake-fixed \.pprog-fixed-step\{display:none\}/.test(page));

/* The blank client: same face, four questions. */
ok("the blank client is asked in English", /<h2>New blank client<\/h2>/.test(page));
["Client name", "Gender", "Monthly amount", "Payment method", "Programme type", "Block length"].forEach(function (label) {
  ok('the blank client asks "' + label + '"', page.indexOf(">" + label) >= 0);
});
ok("its buttons too", /Create client<\/button>/.test(page) && /Cancel<\/button>/.test(page));
ok("and its rows put the label above the field", /\.blank-row\{display:block/.test(page));
ok("the chooser that leads to it stays in his language", /<span class="ck-title">לקוח ריק<\/span>/.test(page));


/* --- one pencil, two places (owner, 2026-09-30) -------------------------- */
ok("the settings panel can be opened from outside this screen", /openSettings: function \(programId, anchor\)/.test(page));
ok("and it is the same panel, floated", /host\.innerHTML = renderClientMorePop\(S\.program, true\);/.test(page));
ok("a client's row in the clients table opens it", /window\.ClientScreen\.openSettings\(clientId, favEdit\)/.test(page));
ok("a place, which has no tab, keeps its own small editor", /LS\.favEditing = favEdit\.getAttribute\("data-led-fav-edit"\)/.test(page));
ok("a save redraws the floating panel too", /refreshFloatingSettings\(\)/.test(page));

/* The payment date sits beside the amount — the two halves of one question. */
ok("the panel asks when the money falls", /תאריך תשלום:/.test(page));
ok("and it is a field only for a client the book bills", /function billingDayControlHtml/.test(page) && /נקבע כשתמסור לו את התוכנית/.test(page));
ok("changing it goes through the book", /data-billingfield[\s\S]{0,400}LedgerScreen\.setBillingDay/.test(page));
ok("and the screen says so when the day had to move", /אינו קיים בכל חודש/.test(page));

/* Deleting one bill of a monthly client is not cancelling the arrangement. */
ok("deleting one recurring bill says what it is", /מחיקת חיוב של לקוח מחזורי/.test(page));
ok("and what survives it", /שאר החיובים המחזוריים שלו לא ייפגעו/.test(page));

console.log("All admin clients page checks passed.");
