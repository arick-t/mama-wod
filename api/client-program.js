/**
 * Client programs — the delivery surface (POL-029).
 *
 * Two callers, two very different sets of rights, one endpoint:
 *
 *   OWNER  (admin password or session token) — creates a program, writes the
 *          training, issues access codes, sees devices, clears the unread flag.
 *   CLIENT (device token minted by redeeming a code) — reads their own program,
 *          signs the terms once, and edits the training freely.
 *
 * What this file deliberately does NOT have: any path to an AI provider. Not a
 * hidden one, not a disabled one — none. There is no Gemini or Groq call anywhere
 * in this module, so "the client has no AI exposure" is a property of the code
 * rather than a promise about the UI. That matters because the same product
 * already shipped a switched-off UI over a live endpoint once (generate-workout,
 * retired in 21.6) and we are not repeating it.
 *
 * Env: BLOB_READ_WRITE_TOKEN (storage), ADMIN_PASSWORD / ADMIN_SESSION_SECRET (owner),
 *      CLIENT_ACCESS_SECRET (optional; falls back to the admin secrets for hashing).
 */

"use strict";

const { applyCors } = require("../lib/cors-allowlist.js");
const { checkRateLimit, sendRateLimit, clientIp } = require("../lib/rate-limit.js");
const {
  checkAdminAuth,
  adminAuthDenied,
  sessionSecretReady,
  sessionSecretSource,
  MIN_SESSION_SECRET_LEN,
  mintAdminSessionToken,
  adminAuthUsedPassword,
} = require("../scripts/lib/admin/admin-auth.js");
const crypto = require("crypto");
const JsonStore = require("../scripts/lib/admin/admin-json-store.js");
const ProgramStore = require("../lib/client-program-store.js");
/* The one definition of a copied part, day, week and block — the page uses the same
   file, so a copy made by hand and one made here are the same thing. */
const Clipboard = require("../lib/pprog-clipboard.js");
const Access = require("../lib/client-access.js");
const Payload = require("../lib/client-view-payload.js");
const Terms = require("../lib/client-terms.js");
const EndUserTerms = require("../lib/end-user-terms.js");
const Intake = require("../lib/client-intake.js");
const ScheduleDisplay = require("../lib/schedule-display");
/* A gym block is SIX weeks. See lib/gym-layers/base.js for why, and POL-032 for the
   four-week functional brick this deliberately is not. */
const GYM_BLOCK_WEEKS = 6;
const Renewal = require("../lib/client-renewal.js");

/** Today, on the owner's calendar — the blocks are planned in Israel time. */
function israelTodayIso() {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}
const { sendAppMail, hasMailProvider } = require("../lib/send-app-mail.js");
const { resolveAppMailTo } = require("../lib/app-mail.js");

/* One email per changed workout, then quiet on that same workout. State lives on
   the program itself, so this works on serverless with no scheduler (checklist a.2.3). */
const EDIT_MAIL_QUIET_MS = 10 * 60 * 1000;

/* Oldest bundled app build still considered fine. Deliberately behind the current
   release: nothing about 21.7 breaks an older install, so nobody is nagged yet.
   Raise it only when a stale bundle would actually misbehave. */
const MIN_APP_VERSION = String(process.env.MIN_APP_VERSION || "21.0").trim();

const store = ProgramStore.createProgramStore({
  getJson: JsonStore.getJson,
  putJson: JsonStore.putJson,
  putJsonExclusive: JsonStore.putJsonExclusive,
  deleteJson: JsonStore.deleteJson,
  listJson: JsonStore.listJson,
});

function corsFor(req, res) {
  applyCors(req, res, {
    methods: "GET, POST, OPTIONS",
    headers: "Content-Type, X-Admin-Password, X-Admin-Token, X-Client-Token",
  });
}

/** A short fingerprint of the whole client list: same clients, same versions, same stamp. */
function stampForRows(rows) {
  const parts = (Array.isArray(rows) ? rows : [])
    .map(function (r) {
      return String((r && r.programId) || "") + ":" + String((r && r.version) || "") +
        ":" + String((r && r.updatedAt) || "") + ":" + String((r && r.unreadCount) || 0);
    })
    .sort();
  return crypto.createHash("sha1").update(parts.join("|"), "utf8").digest("hex").slice(0, 16);
}

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * How many weeks a BLANK client's block is.
 *
 * Four unless he says otherwise, one to twelve. It exists only on this path: no other
 * kind of client reads it, `lib/client-intake.js` does not know about it, and the
 * coach's contract still says four weeks — which is asserted by a test, because that
 * contract is the thing the owner asked twice not to break (owner, 2026-09-04).
 */
function blankBlockWeeks(raw, fallback) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(12, n));
}

function bad(res, status, code, error, extra) {
  return res.status(status).json(Object.assign({ ok: false, code: code, error: error }, extra || {}));
}

function parseBody(req) {
  const raw = req && req.body;
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw || "{}");
    } catch (e) {
      return null;
    }
  }
  return typeof raw === "object" ? raw : {};
}

function readAccess(programId) {
  return JsonStore.getJson(Access.accessKey(programId));
}

function writeAccess(programId, access) {
  return JsonStore.putJson(Access.accessKey(programId), access);
}

/**
 * "Last seen" is a convenience for the owner's device list. It must never cost a
 * client their access.
 *
 * It used to be written by handing back the access row this request read BEFORE the
 * programme read — and a programme read takes as long as a Blob read takes. Anything
 * written in that window was silently reverted by the older copy: a code the owner had
 * just issued, or a device that had just redeemed one. The client was then told their
 * device was no longer authorised, and only a new code got them back in
 * (owner, 2026-09-15).
 *
 * Blob has no conditional write, so the rule is: re-read, change one field, and most
 * of the time skip the write altogether. Failure here is silent on purpose — a stamp
 * is never a reason to fail a read.
 */
async function touchLastSeen(programId, deviceId) {
  try {
    const fresh = await readAccess(programId);
    if (!fresh) return;
    const touched = Access.touchDevice(fresh, deviceId, { programId: programId });
    if (!touched.changed) return;
    await writeAccess(programId, touched.access);
  } catch (e) {}
}

/** The client's credential — never a URL parameter, so it stays out of logs and history. */
function clientTokenFrom(req, body) {
  const headers = (req && req.headers) || {};
  return String(headers["x-client-token"] || (body && body.clientToken) || "").slice(0, 200);
}

/* ---------------------------------------------------------------------------
 * Owner
 * ------------------------------------------------------------------------- */

/**
 * The weeks of a block, ready to travel, each carrying the number of sessions it was
 * written with.
 *
 * A week that says nothing takes the number the PROGRAMME was sold as, so a block of
 * four a week stays four when it is planted at a client who trains seven — the block is
 * the thing being copied (owner, 2026-09-08).
 */
function blockWeeksForClipboard(program, blockIndex1) {
  const weeks = ProgramStore.weeksOfBlock(program, blockIndex1);
  const intake = blockIntakeOf(program, blockIndex1);
  let sold = 0;
  if (isPlainObject(intake) && intake.scheduleMode === "session_count") {
    const n = parseInt(intake.sessionsPerWeek, 10);
    if (n >= 1 && n <= 7) sold = n;
  }
  const out = Clipboard.blockPayload(weeks).weeks;
  for (let i = 0; i < out.length; i++) {
    const own = parseInt(weeks[i] && weeks[i].sessions, 10);
    if (own >= 1 && own <= 7) out[i].sessions = own;
    else if (sold) out[i].sessions = sold;
  }
  return out;
}

/** The name he gave a block, if he gave it one. */
function blockNameOf(program, blockIndex1) {
  const blocks = Array.isArray(program && program.blocks) ? program.blocks : [];
  const want = parseInt(blockIndex1, 10);
  for (const b of blocks) {
    if ((parseInt(b && b.blockIndex, 10) || 0) === want) return String((b && b.name) || "");
  }
  return "";
}

/** The answers a given block was built from, falling back to the programme's own. */
function blockIntakeOf(program, blockIndex1) {
  const blocks = Array.isArray(program && program.blocks) ? program.blocks : [];
  const want = parseInt(blockIndex1, 10);
  for (const b of blocks) {
    if ((parseInt(b && b.blockIndex, 10) || 0) === want && b && typeof b.intake === "object" && b.intake) {
      return b.intake;
    }
  }
  return (program && program.intake) || {};
}

async function ownerHandler(req, res, body) {
  const action = String(body.action || "").toLowerCase();

  if (action === "list") {
    /* Mint a session token on a PASSWORD login, exactly as /api/admin-snapshot does.
     *
     * Without this the owner had to retype the password on every visit to the clients
     * page — and, worse, again after arriving from admin.html — because this endpoint
     * accepted the password and then handed back nothing to remember. Not the missing
     * env var, which is what it looked like: my endpoint simply never minted.
     *
     * Header only, never the JSON body, and only on a password login — never on a
     * token poll, which would refresh a session forever. */
    if (adminAuthUsedPassword(req)) {
      const tok = mintAdminSessionToken(undefined, {
        remember: !!(body.rememberMe || body.remember),
      });
      if (tok) {
        try {
          res.setHeader("X-Admin-Session-Token", tok);
        } catch (eHdr) {}
      }
    }
    const idx = await store.readIndex();
    if (!idx.ok) return bad(res, 503, idx.code, idx.error);
    const rows = idx.index.rows || [];
    /* Free text for the method, a number for the amount, so a total is possible
       (checklist a.3.4 / a.3.5). Owner-only — see lib/client-view-payload.js. */
    const monthlyTotal = rows.reduce(function (sum, r) {
      const n = Number(r && r.monthlyAmount);
      return sum + (Number.isFinite(n) ? n : 0);
    }, 0);
    /* The reminder rides on the page the owner opens anyway. It is bounded — the index
       says who is due, so this costs nothing on a normal load — and it is stamped per
       block, so it cannot repeat. A failure here must never cost him the list, which is
       what he actually came for. */
    let renewal = { checked: 0, mailed: 0 };
    try {
      renewal = await runRenewalCheck(store, israelTodayIso(), 5);
    } catch (e) {
      renewal = { checked: 0, mailed: 0, error: String((e && e.message) || e) };
    }
    /* The order he dragged his strip into rides on the list he is already asking for:
       one small object, no second round trip (owner, 2026-09-05). A failure here must
       never cost him the list — the strip simply falls back to its natural order. */
    let stripOrder = [];
    try {
      const so = await store.readStripOrder();
      if (so.ok) stripOrder = so.ids;
    } catch (eOrder) {
      stripOrder = [];
    }
    return res.status(200).json({
      ok: true,
      rows: rows,
      stripOrder: stripOrder,
      /* What the poll compares against — see action "list_stamp". */
      stamp: stampForRows(rows),
      monthlyTotal: monthlyTotal,
      unreadTotal: rows.reduce(function (s, r) {
        return s + (Number(r && r.unreadCount) || 0);
      }, 0),
      renewal: renewal,
    });
  }

  /* The strip is muscle memory: the owner puts his people in the order HE wants and it
     follows him from the laptop to the phone, which is why it is stored here and not in
     the browser (owner, 2026-09-05). Ids only — it says nothing about anybody. */
  if (action === "set_strip_order") {
    const ids = Array.isArray(body.ids) ? body.ids : null;
    if (!ids) return bad(res, 400, "BAD_ORDER", "ids must be a list");
    if (ids.length > 400) return bad(res, 400, "TOO_MANY", "that is not a strip");
    const saved = await store.writeStripOrder(ids);
    if (!saved.ok) return bad(res, 503, saved.code, saved.error);
    return res.status(200).json({ ok: true, stripOrder: saved.ids });
  }

  /* ══════════════════════════════════════════════════════════════════════
     THE BLOCK WAREHOUSE (owner, 2026-09-05).

     His own shelf: a block he is happy with, saved under a name and planted at any
     client afterwards. The weeks are read from the PROGRAMME on the server rather than
     sent up from the page — the page says which block, never what is in it.
     ══════════════════════════════════════════════════════════════════════ */

  if (action === "block_list") {
    const idx = await store.readWarehouseIndex();
    if (!idx.ok) return bad(res, 503, idx.code, idx.error);
    return res.status(200).json({ ok: true, rows: idx.rows });
  }

  if (action === "block_read") {
    const got = await store.readWarehouseBlock(String(body.id || ""));
    if (!got.ok) return bad(res, 404, got.code, got.error);
    return res.status(200).json({ ok: true, block: got.block });
  }

  if (action === "block_shelf_rename") {
    const renamed = await store.renameWarehouseBlock(String(body.id || ""), body.name);
    if (!renamed.ok) return bad(res, renamed.code === "NOT_FOUND" ? 404 : 400, renamed.code, renamed.error);
    return res.status(200).json({ ok: true, id: renamed.id, name: renamed.name });
  }

  if (action === "block_delete") {
    const gone = await store.deleteWarehouseBlock(String(body.id || ""));
    if (!gone.ok) return bad(res, 503, gone.code, gone.error);
    return res.status(200).json({ ok: true, removed: gone.removed });
  }

  /* Copying a block OUT of a client, for the clipboard. */
  if (action === "renewal_check") {
    const result = await runRenewalCheck(store, String(body.todayIso || israelTodayIso()), 20);
    return res.status(200).json({ ok: true, renewal: result });
  }

  /**
   * Remove every client, in one call — the twin of admin_purge_all.
   *
   * Same reason: one request per client meant failures nobody saw. The access row goes
   * with the program, so no code and no linked device survives it.
   */
  if (action === "purge_all") {
    const idx = await store.readIndex();
    if (!idx.ok) return bad(res, 503, idx.code, idx.error);
    const rows = (idx.index && idx.index.rows) || [];
    const removed = [];
    const failed = [];
    for (const row of rows) {
      const id = String((row && row.programId) || "");
      if (!id) continue;
      try {
        const del = await store.deleteProgram(id);
        if (!del.ok) {
          failed.push({ id: id, why: del.error || del.code });
          continue;
        }
        try {
          await JsonStore.deleteJson(Access.accessKey(id));
        } catch (eAcc) {}
        removed.push({ id: id, name: row.clientName || id });
      } catch (e) {
        failed.push({ id: id, why: String((e && e.message) || e).slice(0, 120) });
      }
    }
    return res.status(200).json({ ok: true, removed: removed, failed: failed });
  }

  /**
   * "Has any client changed anything?" — one small read of the index.
   *
   * The index carries a version and an updatedAt per client, which is exactly enough to
   * answer without touching a single program. Never a list: that is the arithmetic that
   * suspended the Blob store on 2026-09-02.
   */
  if (action === "list_stamp") {
    const idx = await store.readIndex();
    if (!idx.ok) return bad(res, 503, idx.code, idx.error);
    const rows = (idx.index && idx.index.rows) || [];
    return res.status(200).json({ ok: true, stamp: stampForRows(rows), count: rows.length });
  }

  if (action === "rebuild_index") {
    const rebuilt = await store.rebuildIndex();
    if (!rebuilt.ok) return bad(res, 503, rebuilt.code, rebuilt.error);
    return res.status(200).json({ ok: true, count: rebuilt.count });
  }

  if (action === "create") {
    /* A coach/studio client is created FROM the cross-cutting intake, and the intake
     * is what decides the block's shape: a month of four weeks, with the deload laid
     * over the timeline as a cadence (owner, 2026-09-01). An end-athlete client keeps
     * the old path. */
    /* A blank client answers four questions — name, gender, what they pay and how —
       and gets a month of empty squares. No questionnaire to validate, and nothing to
       shape the month with: every day is open, none is a rest day, and there is no
       deload to place (owner, 2026-09-04). */
    const isBlank = body.clientKind === "blank";
    const isGym = body.clientKind === "gym";
    const wantsIntake = body.clientKind !== "athlete" && !isBlank && !isGym;
    let intake = null;
    let weekCount = body.weekCount;
    /* An individual athlete answers a different questionnaire (the eight-step one the
       app uses), but the block is shaped by the same two facts: which weekdays they
       train, and the deload cadence. So their answers are folded into the same shape
       rather than growing a second way to lay out a month. */
    let athleteIntake = null;
    let display = null;
    if (!wantsIntake && isPlainObject(body.athleteIntake)) {
      athleteIntake = body.athleteIntake;
      const trains = isPlainObject(athleteIntake.trainingDaysMap)
        ? athleteIntake.trainingDaysMap
        : {};
      const rest = {};
      for (const k of Intake.DAY_KEYS) rest[k] = trains[k] !== true;
      const trainingCount = Intake.DAY_KEYS.filter((k) => !rest[k]).length;
      /* THE SHARED SCHEDULE TAB (owner, 2026-11-30): sessions, fixed days, fixed days with
         rest days, or pinned to dates. Answers from before it keep the old reading: every
         day they did not tick is a rest day. */
      display = ScheduleDisplay.fromAthlete(athleteIntake);
      const shaped = display ? ScheduleDisplay.intakeSchedule(display) : null;
      intake = Intake.normalizeIntake({
        clientName: body.clientName,
        scheduleMode: shaped ? shaped.scheduleMode : "weekly_schedule",
        /* Every day they did not tick IS a rest day — that is what the eight-step
           intake means by picking training days. */
        includeRestDays: shaped ? shaped.includeRestDays : trainingCount > 0,
        restDays: shaped ? shaped.restDays : rest,
        sessionsPerWeek: shaped ? shaped.sessionsPerWeek : trainingCount,
        sessionMinutes: athleteIntake.sessionMinutes,
        /* His own answer, not ours. Every individual used to get "no deload week falls
           inside this block" because the question did not exist; hard-coding four instead
           would be the same mistake with a nicer number (coach agent + owner,
           2026-09-03). */
        deloadWeek: parseInt(athleteIntake.deloadEveryWeeks, 10) > 0,
        deloadEveryWeeks: parseInt(athleteIntake.deloadEveryWeeks, 10) > 0
          ? parseInt(athleteIntake.deloadEveryWeeks, 10)
          : 0,
        population: "Individual athlete",
        goals: String(athleteIntake.goals || "").slice(0, 600),
      });
      weekCount = Intake.weekCountFor(intake);
    }
    if (isGym) {
      /* A COMMERCIAL GYM CLIENT. Their answers come from lib/gym-intake.js and go to the gym
         brain - neither of which this file touches. What happens HERE is only the container:
         which squares exist and how many weeks of them, and that is deliberately the same
         machinery every other kind uses. One way to lay a month out; two ways to fill it.

         The month is SIX weeks, not four. That is the structural difference between the two
         products: a gym block runs six to ten weeks and progresses by load on the same
         exercises, where a functional brick is four and progresses week to week. */
      const gymAnswers = isPlainObject(body.gymIntake) ? body.gymIntake : {};
      const trains = Array.isArray(gymAnswers.trainingDays) ? gymAnswers.trainingDays : [];
      const rest = {};
      for (const k of Intake.DAY_KEYS) rest[k] = trains.indexOf(k) < 0;
      /* The gym never has rest days or dates (owner, 2026-11-30): sessions, or its own days. */
      display = gymAnswers.fixedDays !== undefined ? ScheduleDisplay.fromGym(gymAnswers) : null;
      const gShaped = display ? ScheduleDisplay.intakeSchedule(display) : null;
      intake = Intake.normalizeIntake({
        clientName: body.clientName || gymAnswers.clientName,
        scheduleMode: gShaped ? gShaped.scheduleMode : "weekly_schedule",
        includeRestDays: gShaped ? gShaped.includeRestDays : trains.length > 0,
        restDays: gShaped ? gShaped.restDays : rest,
        sessionsPerWeek: gShaped ? gShaped.sessionsPerWeek : trains.length,
        sessionMinutes: gymAnswers.sessionMinutes,
        /* Their own answer. A gym cadence is counted in six-week blocks, so a number below
           six is not a cadence at all - lib/gym-intake.js refuses it before it reaches here. */
        deloadWeek: parseInt(gymAnswers.deloadEveryWeeks, 10) > 0,
        deloadEveryWeeks: parseInt(gymAnswers.deloadEveryWeeks, 10) > 0
          ? parseInt(gymAnswers.deloadEveryWeeks, 10)
          : 0,
        population: "Commercial gym",
        monthlyAmount: body.monthlyAmount,
        paymentMethod: body.paymentMethod,
      });
      weekCount = GYM_BLOCK_WEEKS;
    }
    if (isBlank) {
      /* Two shapes of month, and he chooses on the short form: a week of days, or a
         number of sessions with no weekday attached at all (owner, 2026-09-04). The
         second is the mode the product already knows — the same one a studio can be
         sold — so this adds a choice, not a third kind of calendar. */
      const bySessions = String(body.scheduleMode || "") === "session_count";
      const sessions = Math.max(1, Math.min(7, parseInt(body.sessionsPerWeek, 10) || 3));
      intake = Intake.normalizeIntake({
        clientName: body.clientName,
        scheduleMode: bySessions ? "session_count" : "weekly_schedule",
        sessionsPerWeek: bySessions ? sessions : 0,
        /* The point of this kind: NO day is a rest day, so every square is his to
           write on. */
        includeRestDays: false,
        restDays: {},
        deloadWeek: false,
        deloadEveryWeeks: 0,
        population: "לקוח ריק",
        monthlyAmount: body.monthlyAmount,
        paymentMethod: body.paymentMethod,
      });
      weekCount = Intake.weekCountFor(intake);
      /* HIS choice, and only for this kind. The shared intake, the studio and the
         individual paths, and the coach's four-week contract are all untouched — the
         owner was explicit about that, twice (owner, 2026-09-04). */
      weekCount = blankBlockWeeks(body.blockWeeks, weekCount);
    }
    if (wantsIntake && body.intake) {
      const problems = Intake.validateIntake(body.intake);
      if (problems.length) {
        return bad(res, 400, "INTAKE_INCOMPLETE", problems.join(" "), { problems: problems });
      }
      intake = Intake.normalizeIntake(body.intake);
      weekCount = Intake.weekCountFor(intake);
    }
    const created = await store.createProgram({
      clientName: (intake && intake.clientName) || body.clientName,
      clientKind: body.clientKind,
      clientGender: body.clientGender,
      blockStart: body.blockStart,
      weekCount: weekCount,
      intake: intake,
      /* Kept whole for a gym client, so his next block opens on his own answers rather than
         on an empty form. The derived `intake` cannot carry a split or a room. */
      gymIntake: isGym && isPlainObject(body.gymIntake) ? body.gymIntake : null,
      display: display,
    });
    if (!created.ok) return bad(res, 400, created.code, created.error);
    /* The eight-step answers, kept whole. Nothing reads them today — the coach is
       disconnected while the skeleton is built — and they are what makes reconnecting
       him in production one switch rather than a second intake. */
    if (athleteIntake) {
      const withIntake = await store.updateProgram(
        created.program.programId,
        created.program.version,
        function (draft) {
          draft.athleteIntake = athleteIntake;
          /* An individual is a paying client like any other, and the list totals what
             they pay (owner, 2026-09-03). */
          const amount = Number(body.monthlyAmount);
          draft.monthlyAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
          draft.paymentMethod = String(body.paymentMethod || "").slice(0, 200);
          return draft;
        },
        { actor: "owner" }
      );
      if (withIntake.ok) {
        return res.status(200).json({ ok: true, program: withIntake.program });
      }
    }
    /* A blank client pays like anyone else, and the list totals what they pay. Their
       gender was asked on the short form and stays owner-side. */
    if (isBlank) {
      const withBlank = await store.updateProgram(
        created.program.programId,
        created.program.version,
        function (draft) {
          const amount = Number(body.monthlyAmount);
          draft.monthlyAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
          draft.paymentMethod = String(body.paymentMethod || "").slice(0, 200);
          draft.clientGender = String(body.clientGender || "").slice(0, 20);
          return draft;
        },
        { actor: "owner" }
      );
      if (withBlank.ok) return res.status(200).json({ ok: true, program: withBlank.program });
    }
    /* Carry the payment terms onto the program so the list can total them. */
    if (intake) {
      const withPay = await store.updateProgram(
        created.program.programId,
        created.program.version,
        function (draft) {
          draft.monthlyAmount = intake.monthlyAmount;
          draft.paymentMethod = intake.paymentMethod;
          return draft;
        },
        { actor: "owner" }
      );
      if (withPay.ok) {
        return res.status(200).json({ ok: true, program: withPay.program, brief: Intake.briefFor(intake) });
      }
    }
    return res.status(200).json({ ok: true, program: created.program });
  }

  const programId = String(body.programId || "").slice(0, 60);

  /* ── everything below here is about ONE client, so it lives after the id ──
     A programme-scoped action placed above this line reads programId before it
     exists, and all it has to show for it is a storage error (owner, 2026-09-05,
     found on the local server before it could reach him). */

  if (action === "block_save") {
    const name = String(body.name || "").trim();
    if (!name) return bad(res, 400, "NO_NAME", "a saved block needs a name");
    const read = await store.readProgram(programId);
    if (!read.ok) return bad(res, 404, read.code, read.error);
    const weeks = ProgramStore.weeksOfBlock(read.program, body.blockIndex);
    if (!weeks.length) return bad(res, 404, "NO_BLOCK", "that block is not in this programme");
    const saved = await store.saveWarehouseBlock({
      name: name,
      description: body.description,
      /* The answers the block was built from decide how its row reads — weekly, or so
         many sessions a week. */
      intake: blockIntakeOf(read.program, body.blockIndex),
      weeks: blockWeeksForClipboard(read.program, body.blockIndex),
      sourceName: read.program.clientName,
    });
    /* The shelf's name becomes the month's name wherever it is planted. */
    if (!saved.ok) return bad(res, 400, saved.code, saved.error);
    return res.status(200).json({ ok: true, row: saved.row });
  }

  if (action === "block_copy") {
    const read = await store.readProgram(programId);
    if (!read.ok) return bad(res, 404, read.code, read.error);
    const weeks = ProgramStore.weeksOfBlock(read.program, body.blockIndex);
    if (!weeks.length) return bad(res, 404, "NO_BLOCK", "that block is not in this programme");
    return res.status(200).json({
      ok: true,
      block: {
        weeks: blockWeeksForClipboard(read.program, body.blockIndex),
        intake: blockIntakeOf(read.program, body.blockIndex),
        sourceName: read.program.clientName,
        /* The name he gave the month travels with it, at the shelf and across
           clients (owner, 2026-09-08). */
        name: blockNameOf(read.program, body.blockIndex),
      },
    });
  }

  /* Planting one at a client — from the shelf or from another client, same road. It
     arrives UNAPPROVED like every other new block: nothing reaches the client until he
     sends it. */
  if (action === "paste_block") {
    const payload = isPlainObject(body.block) ? body.block : null;
    if (!payload) return bad(res, 400, "NO_BLOCK_BODY", "block is required");
    const done = await store.pasteBlock(programId, Number(body.expectedVersion), payload, {
      notes: body.notes,
    });
    if (!done.ok) {
      const status = done.code === "VERSION_CONFLICT" ? 409 : done.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, done));
    }
    return res.status(200).json({ ok: true, program: done.program, added: done.added, blockIndex: done.blockIndex });
  }

  /* Rearranging the blocks of one client: remove, duplicate, plant in front of, move.
     All four go through the store, which renumbers the weeks and the blocks together —
     and refuses any order that would hand the client a block he was never sent. */
  if (action === "block_remove" || action === "block_duplicate" || action === "block_move" || action === "block_insert") {
    const version = Number(body.expectedVersion);
    const at = parseInt(body.blockIndex, 10);
    let done;
    if (action === "block_remove") done = await store.deleteBlock(programId, version, at);
    else if (action === "block_duplicate") done = await store.duplicateBlock(programId, version, at);
    else if (action === "block_move") done = await store.moveBlock(programId, version, at, body.toIndex);
    else done = await store.insertBlockBefore(programId, version, at, body.block);
    if (!done.ok) {
      /* The one refusal that is a rule rather than a fault, said in his words. */
      if (String(done.error || "").indexOf("UNSENT_BEFORE_SENT") >= 0) {
        return bad(res, 400, "UNSENT_BEFORE_SENT",
          "אי אפשר להעביר לבנה שלא נשלחה אל מעל לבנה שכבר נשלחה ללקוח — הוא היה רואה אותה מיד.");
      }
      const status = done.code === "VERSION_CONFLICT" ? 409 : done.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, done));
    }
    return res.status(200).json({
      ok: true,
      program: done.program,
      added: done.added || 0,
      removedWeeks: done.removedWeeks || 0,
    });
  }

  /* How many sessions a week, from a given week on.
     BLANK CLIENTS ONLY, on the owner's instruction: a studio's and an individual's
     programmes are written by the coach's brain, and adding an empty session to one of
     those is a question for the brain, not for the calendar (owner, 2026-09-05). */
  /* A name for a month: "Block 1 · Sep 6 – Oct 3 2026 · כוח בסיסי". */
  if (action === "block_rename") {
    const done = await store.renameBlock(
      programId,
      Number(body.expectedVersion),
      body.blockIndex,
      body.name
    );
    if (!done.ok) {
      const status = done.code === "VERSION_CONFLICT" ? 409 : done.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, done));
    }
    return res.status(200).json({ ok: true, program: done.program, name: done.name });
  }

  if (action === "set_week_sessions") {
    const read = await store.readProgram(programId);
    if (!read.ok) return bad(res, 404, read.code, read.error);
    if (read.program.clientKind !== "blank") {
      return bad(res, 400, "NOT_BLANK",
        "שינוי מספר האימונים בשבוע קיים כרגע ללקוח ריק בלבד — תוכנית של סטודיו או של מתאמן יחיד נבנית על ידי מוח המאמן.");
    }
    const done = await store.setWeekSessions(
      programId,
      Number(body.expectedVersion),
      body.fromWeek,
      body.sessions
    );
    if (!done.ok) {
      const status = done.code === "VERSION_CONFLICT" ? 409 : done.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, done));
    }
    return res.status(200).json({
      ok: true,
      program: done.program,
      changed: done.changed,
      sessions: done.sessions,
    });
  }

  if (!programId) return bad(res, 400, "NO_PROGRAM", "programId is required");

  if (action === "read") {
    const read = await store.readProgram(programId);
    if (!read.ok) return bad(res, read.code === "NOT_FOUND" ? 404 : 503, read.code, read.error);
    let access = null;
    try {
      access = Access.accessForOwner(await readAccess(programId));
    } catch (e) {}
    /* The owner sees everything on the program — this is their back office. */
    return res.status(200).json({ ok: true, program: read.program, access: access, fromCache: !!read.fromCache });
  }

  /**
   * Freeze or unfreeze a client.
   *
   * Nothing is deleted and no device is unlinked — the client simply cannot open their
   * plan until the owner says otherwise. The flag is written to the program (the truth)
   * and mirrored onto the access row, because the access row is what every client
   * request already reads. Checking the program at the door instead would put a paid
   * read on every single client call.
   */
  if (action === "set_frozen") {
    const frozen = body.frozen === true;
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        draft.frozen = frozen;
        return draft;
      },
      { actor: "owner" }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    /* The mirror. If it fails the program is still frozen, so say so rather than
       reporting a success the door does not know about. */
    let doorClosed = true;
    try {
      const row = await readAccess(programId);
      if (row) await writeAccess(programId, Object.assign({}, row, { frozen: frozen }));
      else doorClosed = false;
    } catch (e) {
      doorClosed = false;
    }
    return res.status(200).json({
      ok: true,
      program: result.program,
      version: result.version,
      frozen: frozen,
      doorClosed: doorClosed,
    });
  }

  if (action === "save") {
    const patch = body.program;
    if (!patch || typeof patch !== "object") return bad(res, 400, "NO_PROGRAM_BODY", "program is required");
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        /* The owner authors freely, but identity and bookkeeping stay server-owned. */
        /* EVERY REST DAY IN THE MONTH LOOKS THE SAME, whichever brain wrote it and whichever
           of the two shapes the contract allows it chose. The intake read here is the SERVER's
           own copy, never the caller's: a page that could declare its own rest days could blank
           a training day by calling it one (owner, 2026-10-06). */
        if (Array.isArray(patch.weeks)) draft.weeks = store.markRestDays(patch.weeks, draft.intake);
        if (patch.clientName !== undefined) draft.clientName = String(patch.clientName).slice(0, 120);
        if (patch.clientColour !== undefined) {
          const col = String(patch.clientColour || "");
          draft.clientColour = /^#[0-9a-f]{6}$/i.test(col) ? col : "";
        }
        if (patch.clientKind !== undefined) {
          /* "gym" belongs on this list as much as the others: a gym client whose kind quietly
             fell back to "coach" would be a client sent to the WRONG BRAIN, which is the one
             thing the two-brain wall exists to prevent (2026-09-30). */
          draft.clientKind =
            ["athlete", "blank", "gym"].indexOf(patch.clientKind) >= 0 ? patch.clientKind : "coach";
        }
        if (patch.blockStart !== undefined) draft.blockStart = String(patch.blockStart).slice(0, 10);
        /* Which language this client's programme is written in. A presentation choice
           the owner makes for them, never something they set (owner, 2026-09-16). */
        if (patch.outputLanguage !== undefined) {
          draft.outputLanguage = patch.outputLanguage === "he" ? "he" : "en";
        }
        if (patch.paymentMethod !== undefined) draft.paymentMethod = String(patch.paymentMethod).slice(0, 200);
        if (patch.monthlyAmount !== undefined) {
          const n = Number(patch.monthlyAmount);
          draft.monthlyAmount = Number.isFinite(n) && n >= 0 ? n : 0;
        }
        return draft;
      },
      {
        actor: "owner",
        clearUnread: Array.isArray(body.clearUnread) ? body.clearUnread : undefined,
        clearReviewed: Array.isArray(body.clearUnread) ? body.clearUnread : undefined,
      }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({ ok: true, program: result.program, version: result.version });
  }

  /**
   * The questionnaire, saved and nothing else.
   *
   * Until 2026-09-15 the only thing the questionnaire could do for an existing client was
   * ADD A BLOCK — so correcting what a room owns meant giving it a month it never asked
   * for, and on production it meant sending the coach to write one. There was no way to
   * say "this is what the place actually has" and stop there (owner, 2026-09-15).
   *
   * It touches the answers and nothing else: no week, no block, no approval, no provider.
   * The client never sees an intake at all — lib/client-view-payload.js hands out the
   * programme's id, name, kind, start, version and its APPROVED weeks, and nothing here
   * is any of those — so a correction is invisible from their side by construction.
   */
  /* THE OWNER'S "הצג / הסתר ימי מנוחה" (2026-11-30). A plan on fixed weekdays only — the
   * sessions shape has no weekday to put a rest day on, and a dated plan always has them. */
  if (action === "set_rest_view") {
    const show = body.show === true;
    let refused = null;
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        const next = ProgramStore.restView(draft, show);
        if (!next) {
          refused = "This plan has no fixed training days to show rest days on.";
          return draft;
        }
        draft.display = next.display;
        draft.intake = next.intake;
        draft.weeks = next.weeks;
        if (isPlainObject(draft.athleteIntake)) draft.athleteIntake.showRestDays = show;
        return draft;
      },
      { actor: "owner" }
    );
    if (refused) return bad(res, 400, "NO_FIXED_DAYS", refused);
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({ ok: true, program: result.program, version: result.version });
  }

  if (action === "save_intake") {
    const studio = isPlainObject(body.intake) ? Intake.normalizeIntake(body.intake) : null;
    const athlete = isPlainObject(body.athleteIntake) ? body.athleteIntake : null;
    if (!studio && !athlete) return bad(res, 400, "NO_INTAKE_BODY", "intake is required");
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        if (studio) draft.intake = studio;
        /* Merged, not replaced: the individual's tab carries a slice of their answers,
           and the ones it does not mention were not being corrected. */
        if (athlete) {
          draft.athleteIntake = Object.assign(
            {},
            isPlainObject(draft.athleteIntake) ? draft.athleteIntake : {},
            athlete
          );
          const corrected = ScheduleDisplay.fromAthlete(draft.athleteIntake);
          if (corrected) draft.display = corrected;
        }
        return draft;
      },
      { actor: "owner" }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({ ok: true, program: result.program, version: result.version });
  }

  /* The next block. Four more weeks on the same timeline, so the deload cadence carries
   * over the boundary instead of restarting (owner, 2026-09-01). It carries the answers
   * the owner just revised in the mini-intake and his notes for it, and it arrives
   * UNAPPROVED — the client sees nothing of it until it is sent.
   * Empty weeks: this endpoint has no route to a provider and creates no content. */
  if (action === "add_block") {
    /* An individual's month is shaped by the days THEY train, and that is on their own
       answers - not on a rest-days checkbox in a form written for studios. Read from the
       programme, so a new block lands on the same weekdays as the first (owner,
       2026-09-03). */
    let blockIntake =
      body.intake && typeof body.intake === "object" ? Intake.normalizeIntake(body.intake) : null;
    if (blockIntake) {
      const read = await store.readProgram(programId);
      /* The days he answered in THIS mini-intake win over the ones on file: he may have
         just changed them, and the block being created is the one they apply to
         (owner, 2026-09-03). */
      const patchDays = isPlainObject(body.athleteIntake) ? body.athleteIntake.trainingDaysMap : null;
      const days = isPlainObject(patchDays)
        ? patchDays
        : read.ok && isPlainObject(read.program.athleteIntake)
        ? read.program.athleteIntake.trainingDaysMap
        : null;
      if (isPlainObject(days)) {
        const rest = {};
        for (const k of Intake.DAY_KEYS) rest[k] = days[k] !== true;
        const trains = Intake.DAY_KEYS.filter((k) => !rest[k]).length;
        if (trains > 0) {
          /* His own cadence, from this mini-intake or from the file - never the studio
             form's default (owner, 2026-09-03). */
          const storedEvery =
            read.ok && isPlainObject(read.program.athleteIntake)
              ? parseInt(read.program.athleteIntake.deloadEveryWeeks, 10)
              : 0;
          const patchEvery = isPlainObject(body.athleteIntake)
            ? parseInt(body.athleteIntake.deloadEveryWeeks, 10)
            : NaN;
          const every = Number.isFinite(patchEvery) ? patchEvery : storedEvery;
          blockIntake = Intake.normalizeIntake(
            Object.assign({}, blockIntake, {
              scheduleMode: "weekly_schedule",
              includeRestDays: true,
              restDays: rest,
              sessionsPerWeek: trains,
              deloadWeek: every > 0,
              deloadEveryWeeks: every > 0 ? every : 0,
              sessionMinutes:
                (isPlainObject(body.athleteIntake) && parseInt(body.athleteIntake.sessionMinutes, 10)) ||
                blockIntake.sessionMinutes,
            })
          );
        }
      }
      /* THE SHARED SCHEDULE TAB (owner, 2026-11-30): when the answers say sessions, fixed
         days, rest days shown or a date, the next block is laid out that way. */
      const mergedAthlete = Object.assign(
        {},
        read.ok && isPlainObject(read.program.athleteIntake) ? read.program.athleteIntake : {},
        isPlainObject(body.athleteIntake) ? body.athleteIntake : {}
      );
      const nextDisplay = read.ok && read.program.clientKind === "athlete"
        ? ScheduleDisplay.fromAthlete(mergedAthlete)
        : null;
      if (nextDisplay) {
        blockIntake = Intake.normalizeIntake(
          Object.assign({}, blockIntake, ScheduleDisplay.intakeSchedule(nextDisplay))
        );
      }
    }
    /* A GYM CLIENT'S NEXT MONTH. Six weeks, shaped by HIS questionnaire — the same answers
       the gym brain was given, never the studio form that cannot describe him. The shape of
       a month stays the server's to decide for every kind; only the filling differs. */
    let gymWeeks;
    let gymAnswersPatch = null;
    if (isPlainObject(body.gymIntake)) {
      const gymRead = await store.readProgram(programId);
      if (gymRead.ok && gymRead.program.clientKind === "gym") {
        const g = body.gymIntake;
        const trains = Array.isArray(g.trainingDays) ? g.trainingDays : [];
        const rest = {};
        for (const k of Intake.DAY_KEYS) rest[k] = trains.indexOf(k) < 0;
        const every = parseInt(g.deloadEveryWeeks, 10) > 0 ? parseInt(g.deloadEveryWeeks, 10) : 0;
        /* No rest days and no dates for a gym client (owner, 2026-11-30). */
        const gDisplay = g.fixedDays !== undefined ? ScheduleDisplay.fromGym(g) : null;
        const gShape = gDisplay ? ScheduleDisplay.intakeSchedule(gDisplay) : null;
        blockIntake = Intake.normalizeIntake({
          clientName: gymRead.program.clientName,
          scheduleMode: gShape ? gShape.scheduleMode : "weekly_schedule",
          includeRestDays: gShape ? gShape.includeRestDays : trains.length > 0,
          restDays: gShape ? gShape.restDays : rest,
          sessionsPerWeek: gShape ? gShape.sessionsPerWeek : trains.length,
          sessionMinutes: g.sessionMinutes,
          deloadWeek: every > 0,
          deloadEveryWeeks: every,
          population: "Commercial gym",
        });
        gymWeeks = GYM_BLOCK_WEEKS;
        /* And the answers he gave THIS time replace the ones on file: he may have just
           moved a training day or lost a machine, and this is the block they apply to. */
        gymAnswersPatch = g;
      }
    }

    /* A blank client's next month may be any length he asks for. Read from the
       PROGRAMME, not from the request: no other kind can reach this, whatever it
       sends (owner, 2026-09-04). */
    let blankWeeks;
    if (body.blockWeeks !== undefined) {
      const kindRead = await store.readProgram(programId);
      if (kindRead.ok && kindRead.program.clientKind === "blank") {
        blankWeeks = blankBlockWeeks(body.blockWeeks, undefined);
      }
    }
    const result = await store.addBlock(programId, Number(body.expectedVersion), {
      intake: blockIntake,
      notes: body.notes,
      weekCount: gymWeeks || blankWeeks,
      /* An individual answers about themselves again for a new block: what they are
         training for, and what has to be worked around. It is a PATCH onto the answers
         already on the programme - a new block must not erase the eight-step packet the
         coach will read (owner, 2026-09-03). */
      athleteIntake: isPlainObject(body.athleteIntake) ? body.athleteIntake : null,
      gymIntake: gymAnswersPatch,
      /* A new block is when a price changes. Undefined means "not asked", which is not
         the same as zero. */
      monthlyAmount: body.monthlyAmount === undefined ? undefined : Number(body.monthlyAmount),
      paymentMethod: body.paymentMethod === undefined ? undefined : String(body.paymentMethod).slice(0, 200),
    });
    if (!result.ok) {
      const status =
        result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({
      ok: true,
      program: result.program,
      version: result.version,
      added: result.added,
      blockIndex: result.blockIndex,
    });
  }

  /* A week the owner wrote, copied onto another week — one write, not seven. */
  if (action === "copy_week") {
    const result = await store.copyWeek(
      programId,
      Number(body.expectedVersion),
      body.fromWeek,
      body.toWeek
    );
    if (!result.ok) {
      const status =
        result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({
      ok: true,
      program: result.program,
      version: result.version,
      copiedDays: result.copiedDays,
      fromWeek: result.fromWeek,
      toWeek: result.toWeek,
    });
  }

  /* One day the owner wrote, copied onto another day — sessions and focus together. */
  if (action === "copy_day") {
    const result = await store.copyDay(
      programId,
      Number(body.expectedVersion),
      { week: body.fromWeek, day: body.fromDay },
      { week: body.toWeek, day: body.toDay }
    );
    if (!result.ok) {
      const status =
        result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({
      ok: true,
      program: result.program,
      version: result.version,
      copiedParts: result.copiedParts,
    });
  }

  /* Send a block to the client. Block ONE goes through this too: creating a client
   * hands them nothing until the owner presses it. */
  if (action === "approve_block") {
    const result = await store.approveBlock(
      programId,
      Number(body.expectedVersion),
      body.blockIndex
    );
    if (!result.ok) {
      const status =
        result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({
      ok: true,
      program: result.program,
      version: result.version,
      approvedBlock: result.approvedBlock,
    });
  }

  /* Opening a changed day is what clears its flag — no extra click (a.2.2). */
  if (action === "mark_read") {
    const tags = Array.isArray(body.days) ? body.days : [];
    if (!tags.length) return bad(res, 400, "NO_DAYS", "days is required");
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        return draft;
      },
      /* Opening a day is reviewing it: the client's flag and the owner's own
         "not been over this yet" mark come down in the same write. */
      { actor: "owner", clearUnread: tags, clearReviewed: tags }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({ ok: true, unreadDays: result.program.unreadDays, version: result.version });
  }

  if (action === "issue_code") {
    const current = await readAccess(programId);
    const issued = Access.issueCode(current, { programId: programId, label: body.label });
    if (!issued.ok) return bad(res, 400, issued.code, issued.error);
    try {
      await writeAccess(programId, issued.access);
    } catch (e) {
      return bad(res, 503, "WRITE_FAILED", String((e && e.message) || e));
    }
    /* Returned once and never stored in the clear. Lose it and issue another. */
    return res.status(200).json({ ok: true, code: issued.code, expiresAt: issued.expiresAt });
  }

  if (action === "revoke_codes") {
    const current = await readAccess(programId);
    const pulled = Access.revokeOpenCodes(current, { programId: programId });
    try {
      await writeAccess(programId, pulled.access);
    } catch (e) {
      return bad(res, 503, "WRITE_FAILED", String((e && e.message) || e));
    }
    return res.status(200).json({ ok: true, revoked: pulled.revoked });
  }

  if (action === "revoke_device") {
    const current = await readAccess(programId);
    const revoked = Access.revokeDevice(current, body.deviceId, { programId: programId });
    if (!revoked.ok) return bad(res, 404, revoked.code, revoked.error);
    try {
      await writeAccess(programId, revoked.access);
    } catch (e) {
      return bad(res, 503, "WRITE_FAILED", String((e && e.message) || e));
    }
    return res.status(200).json({ ok: true, access: Access.accessForOwner(revoked.access) });
  }

  if (action === "delete") {
    const del = await store.deleteProgram(programId);
    if (!del.ok) return bad(res, 503, del.code, del.error);
    try {
      await JsonStore.deleteJson(Access.accessKey(programId));
    } catch (e) {}
    return res.status(200).json({ ok: true });
  }

  return bad(res, 400, "UNKNOWN_ACTION", "unknown owner action");
}

/* ---------------------------------------------------------------------------
 * Client
 * ------------------------------------------------------------------------- */

/**
 * A client signed the B2B terms — the owner is told, exactly as he is told when an
 * athlete finishes intake ("<name> has joined the DUCK'S !", api/coach-feedback.js).
 * The owner asked for one rule across both products (2026-09-01): a signature is the
 * moment somebody actually joined, and it must not pass silently.
 *
 * No client email or phone exists to report — by design (POL-029). What the owner gets
 * is who, which program, which terms, and a link straight into the back office.
 */
/**
 * The reminder the owner asked for: a week before a client's block ends, one mail that
 * says who and points straight at their page. One per block — the stamp lives on the
 * block itself, so opening the clients page ten times sends nothing extra.
 *
 * The scan is driven off the index (which carries each client's block end date), so a
 * page load costs one small read plus a full read only for the clients actually due.
 */
async function runRenewalCheck(store, todayIso, limit) {
  const out = { checked: 0, mailed: 0, failures: [] };
  if (!hasMailProvider()) return Object.assign(out, { skipped: "no_mail_provider" });
  const to = resolveAppMailTo();
  if (!to) return Object.assign(out, { skipped: "no_recipient" });

  const idx = await store.readIndex();
  const rows = (idx && idx.ok && idx.index && idx.index.rows) || [];
  const candidates = rows.filter(function (r) {
    if (!r || r.renewalMailed || !r.blockEndIso) return false;
    const days = Math.round((Date.parse(r.blockEndIso + "T00:00:00Z") - Date.parse(todayIso + "T00:00:00Z")) / 86400000);
    return Number.isFinite(days) && days <= Renewal.NOTICE_DAYS;
  });

  for (const row of candidates.slice(0, limit || 5)) {
    out.checked++;
    const read = await store.readProgram(row.programId);
    if (!read.ok) { out.failures.push(row.programId); continue; }
    const verdict = Renewal.renewalDue(read.program, todayIso);
    if (!verdict.due) continue;
    const mail = Renewal.renewalMail(
      read.program,
      verdict,
      "https://arick-t.github.io/mama-wod/admin.html?program=" +
        encodeURIComponent(read.program.programId)
    );
    try {
      await sendAppMail({ to: to, subject: mail.subject, text: mail.text });
    } catch (e) {
      out.failures.push(row.programId);
      continue;
    }
    /* Stamped only after the mail actually left: a failed send must be retried
       tomorrow, not swallowed. */
    await store.stampRenewalMailed(row.programId, read.program.version, verdict.block.blockIndex);
    out.mailed++;
  }
  return out;
}

async function notifyOwnerOfSignature(program, signature, clientName) {
  if (!hasMailProvider()) return { sent: false, reason: "no_mail_provider" };
  const to = resolveAppMailTo();
  if (!to) return { sent: false, reason: "no_recipient" };
  const who = clientName || "A client";
  const subject = who + " has joined the DUCK'S !";
  const lines = [
    "Type: client_signed",
    "Status: B2B terms signed — the program is now open to them",
    "Client: " + who,
    "Program: " + program.programId,
    "Terms: " + (signature.termsVersion || ""),
    signature.signerName ? "Signed by: " + signature.signerName : null,
    "Signed at: " + (signature.signedAt || ""),
    "",
    "Open it in admin:",
    "https://arick-t.github.io/mama-wod/admin.html?program=" +
      encodeURIComponent(program.programId),
  ].filter(function (x) {
    return x !== null;
  });
  try {
    await sendAppMail({ to: to, subject: subject, text: lines.join("\n") });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: String((e && e.message) || e) };
  }
}

async function notifyOwnerOfEdit(program, touchedDays, clientName) {
  if (!hasMailProvider()) return { sent: false, reason: "no_mail_provider" };
  const to = resolveAppMailTo();
  if (!to) return { sent: false, reason: "no_recipient" };
  const day = touchedDays[0] || "";
  const subject =
    "DUCK-WOD — " + (clientName || "client") + " changed a workout (" + day + ")";
  const lines = [
    (clientName || "A client") + " edited their program.",
    "",
    "Program: " + program.programId,
    "Changed: " + touchedDays.join(", "),
    "At: " + program.updatedAt,
    "",
    "Open it in admin:",
    /* Deep link straight to this client, so the mail is one tap from the change (a.2.4). */
    "https://arick-t.github.io/mama-wod/admin.html?program=" +
      encodeURIComponent(program.programId) +
      "&day=" +
      encodeURIComponent(day),
  ];
  try {
    await sendAppMail({ to: to, subject: subject, text: lines.join("\n") });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: String((e && e.message) || e) };
  }
}

/** True when this day already triggered a mail inside the quiet window. */
function withinQuietWindow(program, tag, atMs) {
  const map = program && program.editMailAt;
  if (!map || typeof map !== "object") return false;
  const last = Date.parse(map[tag] || "");
  if (!Number.isFinite(last)) return false;
  return atMs - last < EDIT_MAIL_QUIET_MS;
}

async function clientHandler(req, res, body) {
  const action = String(body.action || "").toLowerCase();
  const programId = String(body.programId || "").slice(0, 60);
  if (!programId) return bad(res, 400, "NO_PROGRAM", "programId is required");

  /* Redeeming a code is the only unauthenticated action, so it is throttled hard —
     six digits is 10^6 and a slow drip is the only realistic attack. */
  if (action === "claim") {
    const rl = checkRateLimit(req, { name: "client-claim", limit: 8, windowMs: 10 * 60 * 1000, uid: programId });
    if (!rl.ok) return sendRateLimit(res, rl);
    const current = await readAccess(programId);
    if (!current) return bad(res, 404, "NO_ACCESS", "this link is not active");
    const redeemed = Access.redeemCode(current, body.code, {
      programId: programId,
      deviceLabel: String(body.deviceLabel || "").slice(0, 80),
    });
    if (!redeemed.ok) return bad(res, 401, redeemed.code, redeemed.error);
    /* Which declaration this client owes, before the first screen is drawn for him. */
    const claimRead = await store.readProgram(programId);
    const claimPlan = termsPlanFor(claimRead.ok ? claimRead.program.clientKind : "");
    try {
      await writeAccess(programId, redeemed.access);
    } catch (e) {
      return bad(res, 503, "WRITE_FAILED", String((e && e.message) || e));
    }
    return res.status(200).json({
      ok: true,
      clientToken: redeemed.token,
      deviceId: redeemed.device.id,
      /* Signature is per ACCOUNT — a second device walks straight in (b.3) — and it is
         measured against the document THIS client owes. A gym client who claims a code is
         shown the end-user declaration on his very first screen, not the B2B one he would
         then have to be moved off (2026-10-04). */
      signed: Access.isSignedForCurrentTerms(redeemed.access, claimPlan.version),
      termsKind: claimPlan.kind,
      termsVersion: claimPlan.version,
    });
  }

  const token = clientTokenFrom(req, body);
  /* Refuse a tokenless caller BEFORE touching storage, so an unauthenticated
     request cannot be used to discover which programIds exist. */
  if (!token) return bad(res, 401, "NO_TOKEN", "missing device token");

  const accessRow = await readAccess(programId);
  /* Past this point the caller holds a token, so telling them the program is gone
     is useful rather than leaky — they already knew it existed. */
  if (!accessRow) return bad(res, 404, "NO_ACCESS", "this link is not active");
  const verified = Access.verifyDeviceToken(accessRow, token, { programId: programId });
  if (!verified.ok) return bad(res, 401, verified.code, verified.error);

  /* Frozen closes the door for every action, signing included — a frozen client being
     asked to sign terms would be a worse experience than being told plainly. The
     device stays linked, so unfreezing needs no new code. */
  if (accessRow.frozen === true) {
    return res.status(403).json({
      ok: false,
      code: "FROZEN",
      error: "your access is paused — please talk to your coach",
    });
  }

  /* WHICH DOCUMENT THIS CLIENT OWES US. One read, on a path that happens once in a client's
     life — before they are through the door — and it decides both what the page is shown and
     what the signature is measured against. */
  const kindRead = await store.readProgram(programId);
  const plan = termsPlanFor(kindRead.ok ? kindRead.program.clientKind : "");
  const signedHere = Access.isSignedForCurrentTerms(accessRow, plan.version);

  if (action === "sign") {
    /* Onto the freshest row we can get, for the same reason as touchLastSeen: this
       write replaces the whole row, so it must not carry a copy old enough to undo
       a code issued a moment ago. */
    const rowToSign = (await readAccess(programId)) || verified.access;
    /* Read before writing: recordSignature overwrites, and "is this new?" is the only
       thing standing between one join mail and one per device. */
    const previousSignature = rowToSign && rowToSign.signature ? rowToSign.signature : null;
    /* THE END-USER DECLARATION ASKS THREE THINGS, AND ALL THREE ARE THE SIGNATURE.
       "I read it" is not the same claim as "I am over eighteen", so two of three is not an
       acceptance and is refused here rather than stored as a partial one. */
    if (plan.needsFlags && !EndUserTerms.allAccepted(body.flags)) {
      return bad(
        res,
        400,
        "FLAGS_REQUIRED",
        "every confirmation on the declaration must be ticked",
        { missing: EndUserTerms.flagIds().filter(function (id) {
          return !(body.flags && body.flags[id] === true);
        }) }
      );
    }
    const signed = Access.recordSignature(rowToSign, {
      programId: programId,
      accepted: body.accepted === true,
      deviceId: verified.device.id,
      /* The device AND the name (owner, 2026-11-29): "the signature must be tied to the
         device + the name — fields we have filled anyway". The name is the one the
         owner gave this client, read by the server a moment ago — never typed by the page,
         which would let anyone sign under any name. The page's value is only a fallback
         for a programme that has no name at all. */
      signerName:
        (kindRead.ok && kindRead.program && kindRead.program.clientName) || body.signerName,
      signedAtClient: body.signedAtClient,
      ip: clientIp(req),
      ua: String((req.headers && req.headers["user-agent"]) || "").slice(0, 300),
      /* Stamped by the SERVER from the client's kind, never from what the page sent: a page
         could otherwise sign the cheaper document on the harder client's behalf. */
      termsVersion: plan.version,
      termsKind: plan.kind,
      flags: plan.needsFlags ? body.flags : undefined,
    });
    if (!signed.ok) return bad(res, 400, signed.code, signed.error);
    try {
      await writeAccess(programId, signed.access);
    } catch (e) {
      return bad(res, 503, "WRITE_FAILED", String((e && e.message) || e));
    }
    /* Mail only when this is genuinely new: a first signature, or a re-signature after
       the terms text changed. Signing is per account, so without this a second device
       would send a second "has joined". Failure to mail never fails the signing — the
       client is already through the door. */
    const wasSigned = !!(previousSignature && previousSignature.accepted);
    const sameTerms =
      wasSigned && previousSignature.termsVersion === signed.signature.termsVersion;
    let joinMail = { sent: false, reason: "already_signed" };
    if (!sameTerms) {
      let name = "";
      try {
        const readForMail = await store.readProgram(programId);
        if (readForMail.ok) name = readForMail.program.clientName || "";
        if (readForMail.ok) {
          joinMail = await notifyOwnerOfSignature(readForMail.program, signed.signature, name);
        }
      } catch (e) {
        joinMail = { sent: false, reason: String((e && e.message) || e) };
      }
    }
    return res.status(200).json({
      ok: true,
      signature: { signedAt: signed.signature.signedAt, termsVersion: signed.signature.termsVersion },
      ownerNotified: joinMail.sent === true,
    });
  }

  /* Everything past here needs a signature on the document THIS client owes — measured
     against that document's version, not against the B2B one for everybody. */
  if (!signedHere) {
    return res.status(403).json({
      ok: false,
      code: "TERMS_REQUIRED",
      error:
        plan.kind === "end_user"
          ? "the terms of service and liability waiver must be accepted first"
          : "the B2B terms must be accepted first",
      termsKind: plan.kind,
      termsVersion: plan.version,
    });
  }

  /**
   * "Am I still allowed in?" — the cheapest question a client can ask.
   *
   * Everything above this line has already answered it: the token was verified against
   * the access row, and a frozen account was refused there with 403 FROZEN. So this
   * costs the one small read the gate makes anyway, and never touches the programme.
   *
   * It exists because a paused client with the tab open kept reading their month until
   * they happened to reload (owner, 2026-09-02).
   */
  if (action === "ping") {
    return res.status(200).json({ ok: true });
  }

  if (action === "read") {
    const read = await store.readProgram(programId);
    if (!read.ok) return bad(res, read.code === "NOT_FOUND" ? 404 : 503, read.code, read.error);
    /* One field, onto a row read after the programme — never the copy this request
       started with. See touchLastSeen. */
    await touchLastSeen(programId, verified.device.id);
    return res.status(200).json({
      ok: true,
      program: Payload.programForClient(read.program),
      /* For the watermark and the print view (b.9 / b.10). */
      watermark: {
        clientName: read.program.clientName || "",
        preparedAt: read.program.updatedAt || "",
      },
      fromCache: !!read.fromCache,
    });
  }

  /* Opening a day the COACH changed is what takes its flag down — the mirror of the
   * owner's mark_read, and the same rule: no extra click (owner, 2026-09-01). */
  if (action === "mark_read") {
    const tags = Array.isArray(body.days) ? body.days : [];
    if (!tags.length) return bad(res, 400, "NO_DAYS", "days is required");
    const result = await store.updateProgram(
      programId,
      Number(body.expectedVersion),
      function (draft) {
        return draft;
      },
      { actor: "client", clearClientUnread: tags }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : 400;
      return res.status(status).json(Object.assign({ ok: false }, result));
    }
    return res.status(200).json({
      ok: true,
      program: Payload.programForClient(result.program),
      version: result.version,
    });
  }

  if (action === "save") {
    const parsed = Payload.parseClientEdit(body);
    if (!parsed.ok) return bad(res, 400, "BAD_EDIT", parsed.error);
    let touched = [];
    const result = await store.updateProgram(
      programId,
      parsed.expectedVersion,
      function (draft) {
        touched = Payload.applyClientEdit(draft, parsed);
        if (!touched.length) return draft;
        if (!draft.editMailAt || typeof draft.editMailAt !== "object") draft.editMailAt = {};
        return draft;
      },
      { actor: "client", touchedDays: [] }
    );
    if (!result.ok) {
      const status = result.code === "VERSION_CONFLICT" ? 409 : result.code === "NOT_FOUND" ? 404 : 400;
      /* A conflict hands back the live program so the client can see what changed
         rather than losing their typing. */
      const payload = Object.assign({ ok: false }, result);
      if (payload.program) payload.program = Payload.programForClient(payload.program);
      return res.status(status).json(payload);
    }
    if (!touched.length) return bad(res, 400, "NOTHING_CHANGED", "no day matched the edit");

    /* Raise the owner's flag and decide on mail in one further pass, so the flag
       and the quiet-window stamp are stored together. */
    const atMs = Date.now();
    const toMail = touched.filter(function (t) {
      return !withinQuietWindow(result.program, t, atMs);
    });
    const flagged = await store.updateProgram(
      programId,
      result.version,
      function (draft) {
        if (!draft.editMailAt || typeof draft.editMailAt !== "object") draft.editMailAt = {};
        for (const t of toMail) draft.editMailAt[t] = new Date(atMs).toISOString();
        return draft;
      },
      { actor: "client", touchedDays: touched }
    );
    const finalProgram = flagged.ok ? flagged.program : result.program;

    let mail = { sent: false, reason: "quiet_window" };
    if (toMail.length) {
      mail = await notifyOwnerOfEdit(finalProgram, toMail, finalProgram.clientName);
    }

    return res.status(200).json({
      ok: true,
      program: Payload.programForClient(finalProgram),
      version: finalProgram.version,
      changed: touched,
      ownerNotified: mail.sent === true,
    });
  }

  return bad(res, 400, "UNKNOWN_ACTION", "unknown client action");
}

/* ---------------------------------------------------------------------------
 * Entry
 * ------------------------------------------------------------------------- */

async function handler(req, res) {
  corsFor(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();

  if (req.method === "GET" || req.method === "HEAD") {
    return res.status(200).json({
      ok: true,
      service: "client-program",
      /* Stated in the health payload so it is checkable from outside, not just claimed. */
      aiSurface: "none",
      /* An installed mobile build carries its own bundled copy of index.html and can
         be arbitrarily old. Raise this only when an old bundle would genuinely
         misbehave — it puts an "update the app" bar on every older install. */
      minAppVersion: MIN_APP_VERSION,
      /* Reports WHETHER remember-me can work, never the secret itself. Without this
         a missing or too-short ADMIN_SESSION_SECRET is invisible: the server simply
         mints no session token and every page asks for the password again. */
      rememberMeReady: sessionSecretReady(),
      /* "configured" = a proper ADMIN_SESSION_SECRET is set; "derived" = none was, so
       * the key is derived from an existing strong secret; "none" = no key is possible
       * and every page will ask for the password again. Naming the source is what ends
       * the guessing — twice I sent the owner to change an env var that was not it. */
      sessionSecretSource: sessionSecretSource(),
      sessionSecretMinLength: MIN_SESSION_SECRET_LEN,
      /* WHICH secret salts the client codes — never the secret. "client_secret" is the
         only answer that survives an admin-password change: the other two tie every code
         and every linked device to a value that exists for another purpose. It belongs
         HERE, beside the other configuration facts, and nowhere else: it first shipped by
         mistake on the claim response, which is a client's reply (2026-09-03). */
      clientCodeSalt: Access.saltSource(),
      termsVersion: Terms.TERMS_VERSION,
      deviceCap: Access.MAX_DEVICES,
      storage: JsonStore.storageInfo ? JsonStore.storageInfo() : null,
      hint: "POST with an owner credential, or a client device token from a redeemed code.",
    });
  }
  if (req.method !== "POST") return bad(res, 405, "METHOD", "Method not allowed");

  const body = parseBody(req);
  if (body === null) return bad(res, 400, "BAD_JSON", "Invalid JSON body");

  const rl = checkRateLimit(req, { name: "client-program", limit: 60, windowMs: 60 * 1000 });
  if (!rl.ok) return sendRateLimit(res, rl);

  const isOwner = checkAdminAuth(req);
  const asClient = body.as === "client" || !!clientTokenFrom(req, body) || String(body.action || "") === "claim";

  if (isOwner && !asClient) return ownerHandler(req, res, body);
  if (asClient) return clientHandler(req, res, body);
  return adminAuthDenied(res);
}

/** Any unexpected throw must still reach the caller as JSON, never a raw 500. */
/**
 * WHICH DECLARATION THIS CLIENT SIGNS.
 *
 * A commercial-gym trainee is an END USER: one person training on a programme. The B2B
 * document names its signer "the Coach, Academy, Studio, Gym… as the active operator", which
 * that person is not, and the owner said so the moment he saw one being asked to sign it
 * (2026-10-04). Everyone else on this screen IS an operator of some kind and keeps the
 * document they have always signed.
 *
 * One function, because "which terms?" must have exactly one answer, or the gate and the
 * signature can disagree about what was accepted.
 */
function termsPlanFor(clientKind) {
  if (String(clientKind || "") === "gym") {
    return { kind: "end_user", version: EndUserTerms.TERMS_VERSION, needsFlags: true };
  }
  return { kind: "b2b", version: Terms.TERMS_VERSION, needsFlags: false };
}

module.exports = async function (req, res) {
  try {
    return await handler(req, res);
  } catch (e) {
    const detail = String((e && e.message) || e).slice(0, 400);
    try {
      console.error("[client-program] unhandled:", detail);
    } catch (eLog) {}
    if (res && res.headersSent) return undefined;
    try {
      return res.status(503).json({
        ok: false,
        code: "UNAVAILABLE",
        error: "Storage is temporarily unavailable — please try again in a moment.",
        detail: detail,
      });
    } catch (eRes) {
      return undefined;
    }
  }
};

module.exports.ownerHandler = ownerHandler;
module.exports.clientHandler = clientHandler;
module.exports.EDIT_MAIL_QUIET_MS = EDIT_MAIL_QUIET_MS;
