"use strict";

// Child process that runs ONE build of the proxy, the way the desktop app does:
// RQProxyProvider.createInstance(config, rulesDataSource, loggerService).
// The proxy keeps singleton state, so each build gets its own process.
// Messages from the parent: start, rules. Messages to the parent: ready, rules-set, log, error.
require("./env");

const fs = require("fs");
const path = require("path");

let rules = [];
let groups = [];

const send = (message) => {
  if (process.connected) process.send(message);
};

const toPlain = (value) => {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (error) {
    return { unserializable: String(error && error.message) };
  }
};

const waitFor = async (predicate, timeoutMs, what) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};

// In the desktop app an uncaught error in the background window is logged and the proxy keeps
// running. Do the same here, and tell the parent so a scenario can record it.
const reportUncaught = (error) => send({ type: "uncaught", message: String((error && error.stack) || error) });
process.on("uncaughtException", reportUncaught);
process.on("unhandledRejection", reportUncaught);

process.on("message", async (message) => {
  try {
    if (message.type === "start") {
      const { RQProxyProvider } = require(path.join(message.pkgDir, "dist", "index.js"));
      const rootCertPath = path.join(message.certDir, "certs", "ca.pem");
      RQProxyProvider.createInstance(
        { port: message.port, certPath: message.certDir, rootCertPath },
        { getRules: async () => rules, getGroups: async () => groups },
        { addLog: (log) => send({ type: "log", log: toPlain(log) }) }
      );
      // Ready once the CA is on disk and the middleware (rules, logging) is attached.
      await waitFor(
        () => fs.existsSync(rootCertPath) && RQProxyProvider.getInstance()?.proxyMiddlewareManager,
        30000,
        "the proxy to start"
      );
      send({ type: "ready", httpPort: RQProxyProvider.getInstance().proxy.httpPort });
    } else if (message.type === "rules") {
      rules = message.rules;
      groups = message.groups;
      send({ type: "rules-set", id: message.id });
    }
  } catch (error) {
    send({ type: "error", message: String(error && error.stack) });
  }
});
