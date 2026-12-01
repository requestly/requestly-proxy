#!/usr/bin/env node
"use strict";

// Runs every scenario against two builds of the proxy and lists every field that differs.
//
//   node test/compare.js <build A> <build B> [--json <file>]
//
// A build is a directory holding the package (dist/ plus resolvable dependencies, e.g. a
// checkout after `npm ci && npm run build`) or an `npm pack` tarball, which is installed into
// a temporary folder first so npm resolves its dependencies the way a consumer's install would.
// Exit code: 0 when the builds behave the same, 1 when anything differs, 2 on usage errors.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { startHarness } = require("./harness/context");
const { SCENARIOS } = require("./scenarios");

const usage = () => {
  console.error("usage: node test/compare.js <build A> <build B> [--json <file>]");
  process.exit(2);
};

const installDirs = [];

const resolveBuild = (input) => {
  const full = path.resolve(input);
  if (!fs.existsSync(full)) throw new Error(`no such build: ${input}`);
  if (fs.statSync(full).isDirectory()) return full;
  if (!full.endsWith(".tgz")) throw new Error(`a build is a directory or a .tgz: ${input}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rq-proxy-compare-"));
  installDirs.push(dir);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "rq-proxy-compare", private: true }));
  execFileSync("npm", ["install", "--no-save", "--no-package-lock", "--ignore-scripts", "--no-audit", "--no-fund", full], {
    cwd: dir,
    stdio: ["ignore", "ignore", "inherit"],
  });
  return path.join(dir, "node_modules", "@requestly", "requestly-proxy");
};

const runAll = async (label, pkgDir) => {
  const ctx = await startHarness({ pkgDir });
  const results = {};
  try {
    for (const scenario of SCENARIOS) {
      for (const scheme of scenario.schemes) {
        const key = `${scenario.id} over ${scheme}`;
        const record = await scenario.run(ctx, scheme);
        let verdict = "pass";
        try {
          scenario.expect(record, scheme, assert);
        } catch (error) {
          verdict = `FAIL: ${error.message.split("\n")[0]}`;
        }
        results[key] = { record, verdict };
      }
    }
  } finally {
    await ctx.stop();
  }
  console.log(`${label}: ${Object.keys(results).length} scenario runs on ${pkgDir}`);
  return results;
};

// JSON with object keys sorted (arrays keep their order), so two records that differ only in
// key order compare equal.
const canonical = (value) =>
  JSON.stringify(value, (key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v
  );

const short = (value) => {
  const text = JSON.stringify(value);
  return text === undefined ? "undefined" : text.length > 160 ? `${text.slice(0, 157)}...` : text;
};

const main = async () => {
  const args = process.argv.slice(2);
  const jsonAt = args.indexOf("--json");
  const jsonFile = jsonAt === -1 ? null : args[jsonAt + 1];
  const builds = jsonAt === -1 ? args : args.filter((a, i) => i !== jsonAt && i !== jsonAt + 1);
  if (builds.length !== 2 || (jsonAt !== -1 && !jsonFile)) usage();

  const [dirA, dirB] = builds.map(resolveBuild);
  const a = await runAll("A", dirA);
  const b = await runAll("B", dirB);

  const differences = [];
  for (const key of Object.keys(a)) {
    const recordA = a[key].record;
    const recordB = b[key] && b[key].record;
    const fields = [...new Set([...Object.keys(recordA || {}), ...Object.keys(recordB || {})])];
    for (const field of fields) {
      if (canonical(recordA?.[field]) !== canonical(recordB?.[field])) {
        differences.push({ scenario: key, field, a: recordA?.[field], b: recordB?.[field] });
      }
    }
    if (a[key].verdict !== b[key]?.verdict) {
      differences.push({ scenario: key, field: "(expected behaviour)", a: a[key].verdict, b: b[key]?.verdict });
    }
  }

  const failing = (results) => Object.entries(results).filter(([, r]) => r.verdict !== "pass").map(([k, r]) => `${k}: ${r.verdict}`);
  console.log(`\nA fails ${failing(a).length}, B fails ${failing(b).length} of ${Object.keys(a).length} expected behaviours.`);
  failing(a).forEach((f) => console.log(`  A ${f}`));
  failing(b).forEach((f) => console.log(`  B ${f}`));

  if (differences.length === 0) {
    console.log("\nNo differences: every scenario produced the same record on both builds.");
  } else {
    console.log(`\n${differences.length} difference(s):`);
    for (const d of differences) console.log(`- ${d.scenario} / ${d.field}\n    A: ${short(d.a)}\n    B: ${short(d.b)}`);
  }
  if (jsonFile) fs.writeFileSync(jsonFile, JSON.stringify({ a: dirA, b: dirB, results: { a, b }, differences }, null, 2));
  process.exitCode = differences.length === 0 ? 0 : 1;
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 2;
  })
  .finally(() => installDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
