"use strict";

// Which local files a rule may read: the one the author typed, or one inside the typed folder.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
require("./harness/env");

const PKG_DIR = process.env.RQ_PROXY_PKG_DIR || path.join(__dirname, "..");
const { get_readable_file_path } = require(
  path.join(PKG_DIR, "dist/components/proxy-middleware/helpers/local_file_path.js")
);

const redirect = (typed, final) => [{ ruleType: "Redirect", pairs: [{ destination: "https://other.example/" }, { destination: typed }] }, { url: final }];
const replace = (to, final) => [{ ruleType: "Replace", pairs: [{ from: "https://page.example", to }] }, { url: final }];
const response = (typed, final) => [{ ruleType: "Response", pairs: [{ response: { value: typed } }] }, { response: final }];

const CASES = [
  // [name, [rule, action], the file it may read]
  ["Redirect: a typed path", redirect("file:///m/a.json", "file:///m/a.json"), "/m/a.json"],
  ["Redirect: a typed path with ..", redirect("file:///m/../n/a.json", "file:///m/../n/a.json"), "/m/../n/a.json"],
  ["Redirect: a file in the typed folder", redirect("file:///m/$1", "file:///m/a.json"), "/m/a.json"],
  ["Redirect: a file in a subfolder", redirect("file:///m/$1", "file:///m/b/a.json"), "/m/b/a.json"],
  ["Redirect: a captured part of the name", redirect("file:///m/user-$1.json", "file:///m/user-7.json"), "/m/user-7.json"],
  ["Redirect: .. that stays inside", redirect("file:///m/$1", "file:///m/b/../a.json"), "/m/a.json"],
  ["Redirect: a name that starts with ..", redirect("file:///m/$1", "file:///m/..a.json"), "/m/..a.json"],
  ["Redirect: .. out of the folder", redirect("file:///m/$1", "file:///m/../secret"), null],
  ["Redirect: .. through a name", redirect("file:///m/user-$1", "file:///m/user-/../../secret"), null],
  ["Redirect: a folder that only starts the same", redirect("file:///m/$1", "file:///m/../m2/a"), null],
  ["Redirect: the folder itself", redirect("file:///m/$1", "file:///m/"), null],
  ["Redirect: no typed folder", redirect("file://$1", "file:///etc/hosts"), null],
  ["Redirect: only the disk root", redirect("file:///$1", "file:///etc/hosts"), null],
  ["Redirect: a fully captured URL", redirect("$1", "file:///etc/hosts"), null],
  ["Redirect: a capture of the placeholder's own text", redirect("file://$1", "file://$1"), null],
  ["Redirect: a file in the folder named like a placeholder", redirect("file:///m/$1", "file:///m/$1"), "/m/$1"],
  ["Response: a typed path", response("/m/a.json", "/m/a.json"), "/m/a.json"],
  ["Response: a file in the typed folder", response("/m/$1", "/m/a.json"), "/m/a.json"],
  ["Response: .. out of the folder", response("/m/$1", "/m/../secret"), null],
  ["Response: a fully captured path", response("$1", "/etc/hosts"), null],
  ["Response: a capture of the placeholder's own text", response("$1", "$1"), null],
  ["Response: no file", response(undefined, undefined), null],
  ["Replace: a file in the typed folder", replace("file:///m", "file:///m/b/a.json"), "/m/b/a.json"],
  ["Replace: .. out of the folder", replace("file:///m", "file:///m/../secret"), null],
  ["Replace: a folder that only starts the same", replace("file:///m", "file:///m.evil/a"), null],
  ["Replace: only the disk root", replace("file://", "file:///etc/hosts"), null],
  ["another rule type", [{ ruleType: "QueryParam", pairs: [{}] }, { url: "file:///m/a.json" }], null],
];

// Resolved paths have a drive letter on Windows, so compare them resolved.
const norm = (value) => (value === null ? null : path.resolve(value));

for (const [name, [rule, action], expected] of CASES) {
  test(`${expected ? "reads" : "doesn't read"}: ${name}`, () => {
    assert.equal(norm(get_readable_file_path(rule, action)), norm(expected));
  });
}
