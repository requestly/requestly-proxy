"use strict";

// Runs every scenario in test/scenarios.js against one build of the proxy (by default this
// checkout's dist/; set RQ_PROXY_PKG_DIR to test another build) and checks the intended
// behaviour. Scenarios run one after another: the proxy keeps shared state between requests.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const { startHarness } = require("./harness/context");
const { startProxy } = require("./harness/proxy");
const { SCENARIOS } = require("./scenarios");

const PKG_DIR = process.env.RQ_PROXY_PKG_DIR || path.join(__dirname, "..");

// Every `proxyErrors` list anywhere in a record (some scenarios hold several exchanges).
const proxyErrorsIn = (record) =>
  record && typeof record === "object"
    ? Object.entries(record).flatMap(([key, value]) => (key === "proxyErrors" ? value : proxyErrorsIn(value)))
    : [];

describe(`requestly-proxy (${path.relative(process.cwd(), PKG_DIR) || "."})`, () => {
  let ctx;
  before(async () => {
    ctx = await startHarness({ pkgDir: PKG_DIR });
  });
  after(async () => {
    if (ctx) await ctx.stop();
  });

  for (const scenario of SCENARIOS) {
    for (const scheme of scenario.schemes) {
      test(`${scenario.id} over ${scheme}`, async () => {
        const record = await scenario.run(ctx, scheme);
        try {
          scenario.expect(record, scheme, assert);
          assert.deepEqual(proxyErrorsIn(record), [], "the proxy raised an uncaught error");
        } catch (error) {
          error.message += `\nrecord: ${JSON.stringify(record, null, 2)}`;
          throw error;
        }
      });
    }
  }

  test("CA: a restart on the same folder keeps the CA", async () => {
    const fingerprint = (pem) => crypto.createHash("sha256").update(pem).digest("hex");
    const caBefore = fingerprint(ctx.proxy.caPem);
    const second = await startProxy({ pkgDir: PKG_DIR, originCaPath: ctx.originCaPath, certDir: ctx.proxy.certDir });
    try {
      assert.equal(fingerprint(second.caPem), caBefore);
      assert.ok(fs.existsSync(path.join(ctx.proxy.certDir, "keys", "ca.private.key")));
    } finally {
      await second.stop();
    }
  });
});
