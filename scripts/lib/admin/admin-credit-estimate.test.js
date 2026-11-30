/**
 * Admin credit estimate unit tests — 0 network, 0 AI.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  estimateIlsFromUsage,
  pickUsageMeta,
  priceForModel,
  publicCreditView,
  resolveEmptyLedgerSeedIls,
} = require("./admin-credit-estimate");

function assert(cond, label) {
  if (!cond) throw new Error("FAIL " + label);
}

function almost(a, b, eps) {
  return Math.abs(a - b) <= (eps == null ? 0.02 : eps);
}

function run() {
  assert(estimateIlsFromUsage("x", null) === 0, "no usage = 0");
  assert(estimateIlsFromUsage("gemini-2.5-flash", { promptTokens: 0, outputTokens: 0 }) === 0, "zero tokens");

  const flash = priceForModel("gemini-2.5-flash");
  const lite = priceForModel("gemini-2.5-flash-lite");
  assert(lite.inPerM < flash.inPerM || lite.outPerM < flash.outPerM, "lite cheaper");

  /* 1M in + 1M out on 2.5 Flash @ 0.30/2.50 USD * 3.7 ILS * 1.2 safety = 12.43.
     The old table priced output at 0.60 — carried over from the Lite family — and
     THINKING tokens are billed as output on this model, which is most of what a brick
     produces. An estimate built on that could only ever say there was more money left
     than there was (owner, 2026-09-03). */
  const oneM = estimateIlsFromUsage("gemini-2.5-flash", {
    promptTokens: 1_000_000,
    outputTokens: 1_000_000,
  });
  assert(almost(oneM, 12.43, 0.1), "1M flash pricing got " + oneM);
  /* Output costs more than input on a thinking model, and by a lot. */
  const flashPrice = priceForModel("gemini-2.5-flash");
  assert(flashPrice.outPerM >= flashPrice.inPerM * 5, "thinking output is priced as output");

  const liteCost = estimateIlsFromUsage("gemini-2.5-flash-lite", {
    promptTokens: 1_000_000,
    outputTokens: 1_000_000,
  });
  assert(liteCost < oneM, "lite estimate lower");

  const smallChat = estimateIlsFromUsage("gemini-2.5-flash-lite", {
    promptTokens: 8000,
    outputTokens: 400,
  });
  assert(smallChat > 0, "small chat must not round to 0 ILS");

  const view = publicCreditView({
    balanceManual: 57.25,
    balanceUpdatedAt: "2026-08-10T10:00:00.000Z",
    spentSinceUpdateEstimated: 2.25,
  });
  assert(view.estimated === true, "estimated flag");
  assert(view.labelHe === "משוער", "hebrew label");
  assert(view.remainingEstimated === 55, "remaining");
  assert(view.display === "₪55.00", "display " + view.display);
  assert(String(view.disclaimerHe).indexOf("משוער") >= 0, "disclaimer");
  assert("lastFlushAt" in view, "lastFlushAt on public view");

  const thoughts = pickUsageMeta({
    usageMetadata: {
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      thoughtsTokenCount: 5,
      cachedContentTokenCount: 40,
      totalTokenCount: 125,
    },
  });
  assert(thoughts && thoughts.promptTokens === 100, "cached not double-counted on prompt");
  assert(thoughts.outputTokens === 25, "thoughts billed as output got " + thoughts.outputTokens);

  const totalOnly = pickUsageMeta({ usageMetadata: { totalTokenCount: 100 } });
  assert(totalOnly && totalOnly.promptTokens === 70 && totalOnly.outputTokens === 30, "totalTokens fallback split");

  const prevSeed = process.env.ADMIN_CREDIT_SEED_ILS;
  delete process.env.ADMIN_CREDIT_SEED_ILS;
  assert(resolveEmptyLedgerSeedIls() === 57.25, "default morning seed");
  process.env.ADMIN_CREDIT_SEED_ILS = "off";
  assert(resolveEmptyLedgerSeedIls() === null, "seed off");
  process.env.ADMIN_CREDIT_SEED_ILS = "60.5";
  assert(resolveEmptyLedgerSeedIls() === 60.5, "seed override");
  if (prevSeed == null) delete process.env.ADMIN_CREDIT_SEED_ILS;
  else process.env.ADMIN_CREDIT_SEED_ILS = prevSeed;

  const creditSrc = fs.readFileSync(path.join(__dirname, "admin-credit-estimate.js"), "utf8");
  assert(/await flushPendingSpend\(true\)/.test(creditSrc), "flush is awaited");
  assert(!/flushPendingSpend\(false\)\.catch/.test(creditSrc), "no fire-and-forget flush");
  assert(/async function recordCoachUsageSpend/.test(creditSrc), "recordCoachUsageSpend is async");

  const pc = fs.readFileSync(path.join(__dirname, "../../../api/personal-coach.js"), "utf8");
  assert(/async function logCoachUsage/.test(pc), "logCoachUsage is async");
  assert(/await logCoachUsage/.test(pc), "call paths await logCoachUsage");
  assert(/await recordCoachUsageSpend/.test(pc), "coach awaits spend persist");

  /* generate-workout (the retired Groq generator) is gone — personal-coach is the
     only billable path left, and it is asserted above. */
  assert(
    !fs.existsSync(path.join(__dirname, "../../../api/generate-workout.js")),
    "retired generate-workout endpoint stays deleted"
  );

  const adminHtml = fs.readFileSync(path.join(__dirname, "../../../admin.html"), "utf8");
  assert(/נשרף מאז/.test(adminHtml), "admin pill explains spend since update");
  assert(/lastFlushAt/.test(adminHtml), "admin pill shows last flush");

  console.log("admin-credit-estimate test passed");
}

function reloadCreditModule() {
  [
    require.resolve("./admin-paths"),
    require.resolve("./admin-json-store"),
    require.resolve("./admin-credit-estimate"),
  ].forEach(function (p) {
    delete require.cache[p];
  });
  return require("./admin-credit-estimate");
}

async function runPersistence() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "credit-est-"));
  const prev = {
    ADMIN_DATA_ROOT: process.env.ADMIN_DATA_ROOT,
    BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN,
    VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN,
    BLOB_STORE_ID: process.env.BLOB_STORE_ID,
    VERCEL: process.env.VERCEL,
    ADMIN_CREDIT_SEED_ILS: process.env.ADMIN_CREDIT_SEED_ILS,
    ADMIN_CREDIT_BALANCE_ILS: process.env.ADMIN_CREDIT_BALANCE_ILS,
  };
  process.env.ADMIN_DATA_ROOT = dir;
  process.env.ADMIN_CREDIT_SEED_ILS = "off";
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.VERCEL_OIDC_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.VERCEL;
  delete process.env.ADMIN_CREDIT_BALANCE_ILS;

  try {
    const mod1 = reloadCreditModule();
    await mod1.setManualBalance(57.23, "test baseline");
    const ils = await mod1.recordCoachUsageSpend(
      "gemini-2.5-flash",
      { promptTokens: 100000, outputTokens: 20000 },
      "generateContent"
    );
    assert(ils > 0.05, "recorded spend " + ils);

    /* New isolate: module memory is gone; only the durable file remains. */
    const mod2 = reloadCreditModule();
    const view = await mod2.getCreditEstimate();
    assert(view.balanceManual === 57.23, "manual baseline survived reload");
    assert(view.spentSinceUpdateEstimated > 0, "spent persisted across isolate, got " + view.spentSinceUpdateEstimated);
    assert(view.remainingEstimated < 57.23, "remaining dropped after persist, got " + view.remainingEstimated);
    assert(view.lastFlushAt, "lastFlushAt set after flush");
    console.log("admin-credit-estimate persistence test passed");
  } finally {
    Object.keys(prev).forEach(function (k) {
      if (prev[k] == null) delete process.env[k];
      else process.env[k] = prev[k];
    });
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {}
    reloadCreditModule();
  }
}

run();
/* Chained, not parallel: these share ADMIN_DATA_ROOT and the module cache, and running
   them at once had one test's store answering the other's questions. */
runPersistence()
  .then(calibrationTest)
  .catch(function (e) {
  console.error(e);
  process.exit(1);
});

/* --- it learns from every correction ---------------------------------
 * There is no Google endpoint that gives a balance, so the only honest calibration is
 * the one the owner hands us each time he reads the real number: what actually went,
 * against what we predicted. Every failed write and every price we guessed lives inside
 * that ratio (owner, 2026-09-03: "it fakes it - see if you can make it better").
 */
async function calibrationTest() {
  process.env.ADMIN_DATA_ROOT = require("os").tmpdir() + "/dw-credit-cal-" + Date.now();
  const M = requireFresh();
  await M.setManualBalance(100, "start");
  await M.recordCoachUsageSpend("gemini-2.5-flash", { promptTokens: 40000, outputTokens: 12000 }, "generate_block");
  await M.flushPendingSpend(true);
  const before = await M.getCreditEstimate();
  assert(before.spentSinceUpdateEstimated > 0, "a brick costs something");
  assert(before.calibrationSamples === 0, "nothing learned yet");

  /* He reads Google: the balance really fell by 20, not by our estimate. */
  const corrected = await M.setManualBalance(80, "from Google");
  assert(corrected.calibrationSamples === 1, "one correction recorded");
  assert(corrected.calibrationFactor > 1, "and it learned we were under-counting");

  await M.recordCoachUsageSpend("gemini-2.5-flash", { promptTokens: 40000, outputTokens: 12000 }, "generate_block");
  await M.flushPendingSpend(true);
  const after = await M.getCreditEstimate();
  /* It learns — but one reading can move it at most twice either way (2026-11-30): spend the
     ledger never saw, from test runs on the owner's computer, taught it "eight times" once. */
  assert(
    after.spentSinceUpdateEstimated > before.spentSinceUpdateEstimated * 1.4,
    "the same brick now costs more, as it really does"
  );
  assert(corrected.calibrationFactor <= 1.5, "but one reading never rewrites the estimate");

  /* And the owner can forget what it learned (2026-11-30): back to the price list. */
  const reset = await M.resetCalibration();
  assert(reset.calibrationFactor === 1 && reset.calibrationSamples === 0, "a reset goes back to the price list");
  assert(reset.balanceManual === 80, "and leaves his balance exactly as he entered it");

  /* A top-up teaches nothing about burn. */
  const toppedUp = await M.setManualBalance(500, "bought credit");
  assert(toppedUp.calibrationSamples === 0 && toppedUp.calibrationFactor === 1, "a top-up is not a lesson");

  /* And the screen is told how old the anchor is, so it never looks live. */
  const fresh = await M.getCreditEstimate();
  assert(fresh.balanceAgeDays === 0, "anchored today");
  assert(fresh.stale === false, "and not stale");
  assert(/עודכן היום/.test(fresh.staleHe), "and says so");
  console.log("admin-credit-estimate calibration test passed");
}

function requireFresh() {
  const p = require.resolve("./admin-credit-estimate.js");
  delete require.cache[p];
  return require(p);
}


