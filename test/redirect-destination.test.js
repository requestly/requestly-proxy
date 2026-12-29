"use strict";

// Which http destinations the proxy may fetch itself: only a host the rule author typed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
require("./harness/env");

const PKG_DIR = process.env.RQ_PROXY_PKG_DIR || path.join(__dirname, "..");
const { is_destination_set_by_author } = require(
  path.join(PKG_DIR, "dist/components/proxy-middleware/helpers/redirect_destination.js")
);

const redirect = (...destinations) => ({ ruleType: "Redirect", pairs: destinations.map((destination) => ({ destination })) });
const replace = (from, to) => ({ ruleType: "Replace", pairs: [{ from, to }] });
const PAGE = "https://page.example/x";

const CASES = [
  // [name, rule, request URL, final destination, may the proxy fetch it?]
  ["a fixed destination", redirect("http://dev.example/a"), PAGE, "http://dev.example/a", true],
  ["a private host the author typed", redirect("http://192.168.1.10:3000/a"), PAGE, "http://192.168.1.10:3000/a", true],
  ["a capture in the path", redirect("http://dev.example/$1"), PAGE, "http://dev.example/b", true],
  ["a capture right after the host", redirect("http://dev.example$1"), PAGE, "http://dev.example/b?c=d", true],
  ["any pair of the rule", redirect("http://one.example/", "http://two.example/$1"), PAGE, "http://two.example/b", true],
  ["the default port written out", redirect("http://dev.example:80/"), PAGE, "http://dev.example/", true],

  ["a captured host", redirect("http://$1/a"), PAGE, "http://169.254.169.254/a", false],
  ["a captured subdomain", redirect("http://$1.example/a"), PAGE, "http://other.example/a", false],
  ["a capture that extends the host", redirect("http://dev.example$1"), PAGE, "http://dev.example.evil.test/", false],
  ["a capture that makes the host a username", redirect("http://dev.example$1"), PAGE, "http://dev.example@169.254.169.254/", false],
  ["a captured port", redirect("http://dev.example:$1/"), PAGE, "http://dev.example:22/", false],
  ["a capture that extends the port", redirect("http://dev.example:80$1"), PAGE, "http://dev.example:8080/", false],
  ["a captured scheme", redirect("$1://dev.example/"), PAGE, "http://dev.example/", false],
  ["a fully captured URL", redirect("$1"), PAGE, "http://169.254.169.254/", false],
  ["a scheme that differs from the typed one", redirect("https://dev.example/"), PAGE, "http://dev.example/", false],
  ["a Redirect to the page's own host through a capture", redirect("http://$1/"), PAGE, "http://page.example/", false],

  ["Replace with a typed host", replace("https://page.example", "http://dev.example"), PAGE, "http://dev.example/x", true],
  ["Replace of the scheme only", replace("https:", "http:"), PAGE, "http://page.example/x", true],
  ["Replace of the scheme on port 80", replace("https:", "http:"), "https://page.example:80/x", "http://page.example:80/x", true],
  ["Replace of the scheme on port 443", replace("https:", "http:"), "https://page.example:443/x", "http://page.example:443/x", true],
  ["Replace of the scheme on a dev port", replace("https:", "http:"), "https://page.example:3000/x", "http://page.example:3000/x", true],
  ["Replace that lands on another port of the same host", replace("/^https:(.*):3000/", "http:$1:22"), "https://page.example:3000/x", "http://page.example:22/x", false],
  ["Replace that leaves the page part of the host", replace("https://page", "http://dev"), PAGE, "http://dev.example/x", false],
  ["Replace with a captured host", replace("/^https:.*h=(.*)$/", "http://$1/"), PAGE, "http://169.254.169.254/", false],

  ["a rule type that sets no host", { ruleType: "QueryParam", pairs: [{ modifications: [] }] }, PAGE, "http://page.example/x", false],
  ["a destination that isn't a URL", redirect("not a url"), PAGE, "not a url", false],
  ["a rule without pairs", { ruleType: "Redirect" }, PAGE, "http://dev.example/", false],
];

for (const [name, rule, requestUrl, destination, expected] of CASES) {
  test(`${expected ? "fetches" : "doesn't fetch"}: ${name}`, () => {
    assert.equal(is_destination_set_by_author(rule, requestUrl, destination), expected);
  });
}
