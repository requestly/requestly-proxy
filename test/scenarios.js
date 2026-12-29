"use strict";

// What the harness checks. Each scenario sends traffic through the proxy and returns a
// RECORD: what came back, what the origin saw, which rules the network log says applied.
// Records are normalised (ports, temp paths) so two builds can be compared field by field
// (test/compare.js), and each scenario's `expect` states the intended product behaviour
// (test/proxy.test.js).
const crypto = require("crypto");
const { request, webSocketSession } = require("./harness/client");
const { BIG_BODY } = require("./harness/origin");
const { FILES_DIR } = require("./harness/fixtures");

const SAFARI_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const CHROME_WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0.0.0 Safari/537.36";
const RESPONSE_HEADERS = ["content-type", "cache-control", "access-control-allow-origin", "x-u0p-res", "x-origin-drop", "x-origin-change"];
const ECHO_HEADERS = ["host", "user-agent", "content-type", "x-u0p-req", "x-u0p-op", "x-u0p-client", "x-drop-me", "x-change-me"];

const sha256 = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

const pick = (object, keys) =>
  Object.fromEntries(keys.filter((k) => object && object[k] !== undefined).map((k) => [k, object[k]]));

// Replace values that differ between runs (ports, temp folders) with fixed tokens.
const normalize = (ctx, value) => {
  let text = JSON.stringify(value);
  const swaps = [
    [`localhost:${ctx.origin.httpsPort}`, "localhost:<https>"],
    [`localhost:${ctx.origin.httpPort}`, "localhost:<http>"],
    [`[::1]:${ctx.origin.httpPort}`, "[::1]:<http>"],
    [`127.0.0.1:${ctx.proxy.port}`, "127.0.0.1:<proxy>"],
    [FILES_DIR, "<files>"],
  ];
  for (const [from, to] of swaps) text = text.split(from).join(to);
  return JSON.parse(text);
};

const timingBand = (ms) => (ms === undefined ? null : ms >= 1400 ? "delayed" : ms < 1000 ? "fast" : "between");

const describeBody = (res) => {
  if (!res.body) return null;
  const text = res.body.toString("utf8");
  if (/json/.test(res.headers["content-type"] || "")) {
    try {
      const json = JSON.parse(text);
      if (json && json.origin && json.method) {
        return { echo: { origin: json.origin, method: json.method, path: json.path, headers: pick(json.headers, ECHO_HEADERS), body: json.body } };
      }
      return { json };
    } catch (error) {
      // not JSON after all; fall through
    }
  }
  if (res.body.length <= 4096) return { text };
  return { length: res.body.length, sha256: sha256(res.body) };
};

// The network-log entries for a request and the rules they say applied. A forwarded request
// gets a LOADING entry and then a COMPLETE one; a request the proxy answers itself (redirect,
// cancel) gets only LOADING. Wait for COMPLETE, or briefly after a lone LOADING.
const networkLog = async (ctx, logsBefore, path) => {
  const pathOnly = path.split("?")[0];
  const started = Date.now();
  let firstSeen = null;
  while (Date.now() - started < 3000) {
    const entries = ctx.proxy.logs.slice(logsBefore).filter((log) => {
      const url = log?.finalHar?.log?.entries?.[0]?.request?.url || "";
      return url.includes(pathOnly);
    });
    if (entries.length && firstSeen === null) firstSeen = Date.now();
    const complete = entries.some((log) => log.requestState === "COMPLETE");
    if (complete || (firstSeen !== null && Date.now() - firstSeen > 400)) {
      return {
        states: entries.map((log) => log.requestState),
        rules: [...new Set(entries.flatMap((log) => (log.actions || []).map((a) => a.rule_id)).filter(Boolean))].sort(),
      };
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  return { states: [], rules: [] };
};

// Uncaught errors the proxy raised while a scenario ran (first line of each).
const errorsSince = (ctx, errorsBefore) => ctx.proxy.errors.slice(errorsBefore).map((e) => e.split("\n")[0]);

const exchange = async (ctx, scheme, { path, method = "GET", headers = {}, body }) => {
  const base = scheme === "https" ? ctx.urls.https : ctx.urls.http;
  const logsBefore = ctx.proxy.logs.length;
  const errorsBefore = ctx.proxy.errors.length;
  const hitsBefore = ctx.origin.hits.length;
  const res = await request(ctx.proxy, { url: base + path, method, headers, body });
  const log = await networkLog(ctx, logsBefore, path);
  return normalize(ctx, {
    status: res.status ?? null,
    error: res.error ?? null,
    location: res.headers?.location ?? null,
    headers: pick(res.headers, RESPONSE_HEADERS),
    body: res.error ? null : describeBody(res),
    originHits: ctx.origin.hits.slice(hitsBefore).map((h) => `${h.scheme} ${h.method} ${h.path}`),
    rules: log.rules,
    logStates: log.states,
    proxyErrors: errorsSince(ctx, errorsBefore),
    timing: timingBand(res.ms),
  });
};

const BOTH = ["http", "https"];
const echoOf = (record) => record.body && record.body.echo;

const SCENARIOS = [
  // ---- Passthrough: no rule matches ----
  {
    id: "pass/get",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/echo?x=1" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.equal(echoOf(r).method, "GET");
      assert.equal(echoOf(r).path, "/u0p/pass/echo?x=1");
      assert.equal(echoOf(r).origin, s);
      assert.deepEqual(r.rules, []);
    },
  },
  {
    id: "pass/post",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/echo", method: "POST", headers: { "content-type": "application/json" }, body: '{"a":1}' }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.equal(echoOf(r).method, "POST");
      assert.equal(echoOf(r).body, '{"a":1}');
    },
  },
  {
    id: "pass/status",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/status-404" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 404);
      assert.deepEqual(r.body, { text: "status 404" });
    },
  },
  {
    id: "pass/gzip",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/gzip", headers: { "accept-encoding": "gzip" } }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.body, { json: { encoded: "gzip" } });
    },
  },
  {
    id: "pass/brotli",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/br", headers: { "accept-encoding": "br" } }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.body, { json: { encoded: "br" } });
    },
  },
  {
    id: "pass/1mb",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/big" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.body, { length: BIG_BODY.length, sha256: sha256(BIG_BODY) });
    },
  },
  {
    id: "pass/origin-redirect",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/origin-redirect" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 302);
      assert.equal(r.location, "/u0p/pass/echo?from=origin-redirect");
    },
  },
  {
    id: "pass/headers-kept",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/pass/echo", headers: { "x-u0p-client": "kept" } }),
    expect: (r, s, assert) => {
      assert.equal(echoOf(r).headers["x-u0p-client"], "kept");
      assert.equal(r.headers["x-origin-drop"], "origin");
      assert.equal(r.headers["x-origin-change"], "origin");
    },
  },

  // ---- Redirect ----
  {
    id: "redirect/path",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/path/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "http://localhost:<http>/u0p/landing/echo?from=path");
      assert.deepEqual(r.originHits, []);
      assert.deepEqual(r.rules, ["Redirect_u0p01"]);
    },
  },
  {
    id: "redirect/regex-capture",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/re-abc/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "http://localhost:<http>/u0p/landing/echo?cap=abc");
    },
  },
  {
    id: "redirect/wildcard",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/wc-xyz/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "http://localhost:<http>/u0p/landing/echo?wc=xyz");
    },
  },
  {
    // An HTTPS page redirected to an http host that isn't localhost: the proxy fetches the
    // destination itself (axios) and returns its body, so the browser sees no mixed content.
    id: "redirect/https-to-http-host",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/mixed/echo" }),
    expect: (r, s, assert) => {
      if (s === "https") {
        assert.equal(r.status, 200);
        assert.deepEqual(r.originHits, ["http GET /u0p/landing/echo?from=mixed"]);
      } else {
        assert.equal(r.status, 307);
        assert.equal(r.location, "http://[::1]:<http>/u0p/landing/echo?from=mixed");
      }
    },
  },
  {
    id: "redirect/https-to-http-localhost",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/mixed-local/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "http://localhost:<http>/u0p/landing/echo?from=mixed-local");
    },
  },
  {
    // Safari blocks an HTTPS page loading http://localhost, so the proxy fetches it instead.
    id: "redirect/https-to-http-localhost-safari",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/mixed-local/safari", headers: { "user-agent": SAFARI_UA } }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.originHits, ["http GET /u0p/landing/echo?from=mixed-local"]);
    },
  },
  {
    // The page picks the host through a capture group, so the proxy must not fetch it. The
    // browser still gets the redirect and applies its own rules to it.
    id: "redirect/https-to-captured-host",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: `/u0p/redirect/cap-host/echo?h=[::1]:${ctx.origin.httpPort}` }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "http://[::1]:<http>/u0p/landing/echo?from=cap-host");
      assert.deepEqual(r.originHits, []);
    },
  },
  {
    // A Safari user agent must not get around that check.
    id: "redirect/https-to-captured-host-safari",
    schemes: ["https"],
    run: (ctx, s) =>
      exchange(ctx, s, {
        path: `/u0p/redirect/cap-host/safari?h=localhost:${ctx.origin.httpPort}`,
        headers: { "user-agent": SAFARI_UA },
      }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.deepEqual(r.originHits, []);
    },
  },
  {
    // The capture only fills in the path after the host the author typed: still fetched.
    id: "redirect/https-to-typed-host-captured-path",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/cap-tail/echo?t=/u0p/landing/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.originHits, ["http GET /u0p/landing/echo"]);
    },
  },
  {
    // The same rule, but the capture turns the typed host into a username: "http://typed@other".
    id: "redirect/https-capture-swaps-host",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: `/u0p/redirect/cap-tail/echo?t=@127.0.0.2:${ctx.origin.httpPort}/u0p/landing/echo` }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.deepEqual(r.originHits, []);
    },
  },
  {
    // An https destination is never fetched by the proxy, even with "http:" in its query.
    id: "redirect/https-destination-with-http-in-query",
    schemes: ["https"],
    run: (ctx, s) =>
      exchange(ctx, s, { path: "/u0p/redirect/https-query/echo", headers: { "user-agent": SAFARI_UA } }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, "https://localhost:<https>/u0p/landing/echo?next=http://example.com/");
      assert.deepEqual(r.originHits, []);
    },
  },
  {
    // "localhost.invalid" isn't localhost. The proxy fetches it, and the lookup fails.
    id: "redirect/https-to-localhost-lookalike",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/fake-local/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 502);
    },
  },
  {
    id: "redirect/map-local",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/redirect/file/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.body, { json: { u0p: "map local file" } });
      assert.deepEqual(r.originHits, []);
    },
  },

  // ---- Replace, QueryParam, Cancel, Delay ----
  {
    id: "replace",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/replace/replace-from/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, `${s}://localhost:<${s}>/u0p/replace/replace-to/echo`);
    },
  },
  {
    // The author typed the http host in "to", so the proxy fetches it, as it does for Redirect.
    id: "replace/https-to-http-host",
    schemes: ["https"],
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/replace-host/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.deepEqual(r.originHits, ["http GET /u0p/replace-host/echo"]);
    },
  },
  {
    id: "queryparam",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/query/echo?drop=x&keep=y" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 307);
      assert.equal(r.location, `${s}://localhost:<${s}>/u0p/query/echo?keep=y&u0p=1`);
    },
  },
  {
    id: "cancel",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/cancel/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 418);
      assert.deepEqual(r.body, { text: "Access to this URL has been blocked by Requestly" });
      assert.deepEqual(r.originHits, []);
    },
  },
  {
    id: "delay",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/delay/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.equal(r.timing, "delayed");
    },
  },

  // ---- Headers, UserAgent ----
  {
    id: "headers",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/headers/echo", headers: { "x-drop-me": "1", "x-change-me": "original" } }),
    expect: (r, s, assert) => {
      const seen = echoOf(r).headers;
      assert.equal(seen["x-u0p-req"], "added");
      assert.equal(seen["x-drop-me"], undefined);
      assert.equal(seen["x-change-me"], "changed");
      assert.equal(r.headers["x-u0p-res"], "added");
      assert.equal(r.headers["x-origin-drop"], undefined);
      assert.equal(r.headers["x-origin-change"], "changed");
      assert.deepEqual(r.rules, ["Headers_u0p01"]);
    },
  },
  {
    id: "useragent",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/ua/echo", headers: { "user-agent": "harness/1" } }),
    expect: (r, s, assert) => {
      assert.equal(echoOf(r).headers["user-agent"], CHROME_WINDOWS_UA);
    },
  },

  // ---- Request body ----
  {
    id: "request-body/static",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/request/static/echo", method: "POST", headers: { "content-type": "application/json" }, body: '{"a":1}' }),
    expect: (r, s, assert) => {
      assert.equal(echoOf(r).body, '{"u0p":"static"}');
    },
  },
  {
    id: "request-body/code",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/request/code/echo", method: "POST", headers: { "content-type": "application/json" }, body: '{"a":1}' }),
    expect: (r, s, assert) => {
      assert.deepEqual(JSON.parse(echoOf(r).body), { u0p: "code", method: "POST", received: { a: 1 } });
    },
  },

  // ---- Response body ----
  {
    id: "response-body/static-201",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/response/static/echo" }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 201);
      assert.deepEqual(r.body, { json: { u0p: "static" } });
    },
  },
  {
    // Code rule with shared state: two requests in a row, the count goes up by one.
    id: "response-body/code-shared-state",
    run: async (ctx, s) => {
      const first = await exchange(ctx, s, { path: "/u0p/response/code/echo" });
      const second = await exchange(ctx, s, { path: "/u0p/response/code/echo" });
      return { first, second };
    },
    expect: ({ first, second }, s, assert) => {
      assert.equal(first.body.json.u0p, "code");
      assert.equal(first.body.json.originMethod, "GET");
      assert.equal(second.body.json.count, first.body.json.count + 1);
    },
  },
  {
    id: "response-body/local-file",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/response/file/echo" }),
    expect: (r, s, assert) => {
      assert.deepEqual(r.body, { json: { u0p: "response from a local file" } });
    },
  },
  {
    id: "response-body/serve-without-request",
    run: (ctx, s) => exchange(ctx, s, { path: "/u0p/response/no-request/echo" }),
    expect: (r, s, assert) => {
      assert.deepEqual(r.body, { json: { u0p: "served without request" } });
      assert.deepEqual(r.originHits, []);
    },
  },

  // ---- Script rules: not here ----
  // The insert processor parses the page with the browser's DOMParser
  // (helpers/response_helper.js), which the desktop app's Chromium window provides and plain
  // Node doesn't. Script rules are tested in the desktop app instead; the fixture stays in
  // test/fixtures/rules/script.json for that.

  // ---- Rule matching ----
  ...[
    ["equals", "/u0p/match/equals/echo", "equals"],
    ["regex", "/u0p/match/re-42/echo", "regex"],
    ["wildcard", "/u0p/match/wc/echo", "wildcard"],
    ["path-key", "/u0p/match/path-key/echo", "path"],
    ["paused-rule", "/u0p/match/paused/echo", undefined],
    ["rule-in-paused-group", "/u0p/match/group/echo", undefined],
    ["rule-in-active-group", "/u0p/match/active-group/echo", "active-group"],
  ].map(([name, path, expected]) => ({
    id: `match/${name}`,
    run: (ctx, s) => exchange(ctx, s, { path }),
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.equal(echoOf(r).headers["x-u0p-op"], expected);
    },
  })),

  // ---- WebSocket ----
  {
    id: "websocket",
    run: async (ctx, s) => {
      const errorsBefore = ctx.proxy.errors.length;
      const session = await webSocketSession(ctx.proxy, `${s === "https" ? ctx.urls.wss : ctx.urls.ws}/u0p/ws`);
      return normalize(ctx, { ...session, proxyErrors: errorsSince(ctx, errorsBefore) });
    },
    expect: (r, s, assert) => {
      assert.equal(r.error, undefined);
      assert.equal(r.opened, true);
      assert.equal(r.text, "u0p-text");
      assert.deepEqual(r.binary, [0, 1, 2, 255]);
      assert.equal(r.bigLength, 1024 * 1024);
      assert.equal(r.pong, true);
      assert.equal(r.closeCode, 4001);
    },
  },

  // ---- CA download for phones (http://requestly.io/ssl through the proxy) ----
  {
    id: "ca/ssl-download",
    schemes: ["http"],
    run: async (ctx) => {
      const errorsBefore = ctx.proxy.errors.length;
      const res = await request(ctx.proxy, { url: "http://requestly.io/ssl" });
      return {
        status: res.status ?? null,
        error: res.error ?? null,
        isProxyCa: !!res.body && res.body.toString("utf8") === ctx.proxy.caPem,
        proxyErrors: errorsSince(ctx, errorsBefore),
      };
    },
    expect: (r, s, assert) => {
      assert.equal(r.status, 200);
      assert.equal(r.isProxyCa, true);
    },
  },
].map((scenario) => ({ schemes: BOTH, ...scenario }));

module.exports = { SCENARIOS };
