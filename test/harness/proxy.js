"use strict";

// Parent-side control of a proxy child (proxy-child.js): start a build, set its rules,
// collect its network-log entries, stop it.
const { fork } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const PROXY_ENV_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"];

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const startProxy = async ({ pkgDir, originCaPath, certDir, timeoutMs = 60000 }) => {
  const ownsDir = !certDir;
  const dir = certDir || fs.mkdtempSync(path.join(os.tmpdir(), "rq-proxy-harness-"));
  const port = await freePort();

  // Upstream TLS verification stays on: the child trusts the test origin's CA, nothing else
  // extra. Proxy variables are removed so the proxy's own axios calls go direct.
  const env = { ...process.env, NODE_EXTRA_CA_CERTS: originCaPath };
  PROXY_ENV_VARS.forEach((name) => delete env[name]);

  const child = fork(path.join(__dirname, "proxy-child.js"), [], {
    env,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });

  let output = "";
  const keep = (chunk) => {
    output = (output + chunk).slice(-200000);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);

  const logs = [];
  const errors = [];
  const listeners = new Set();
  child.on("message", (message) => {
    if (message.type === "log") logs.push(message.log);
    if (message.type === "uncaught") errors.push(message.message);
    listeners.forEach((listener) => listener(message));
  });

  const waitForMessage = (predicate, what) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        listeners.delete(listener);
        reject(new Error(`proxy child: timed out waiting for ${what}\n${output.slice(-2000)}`));
      }, timeoutMs);
      const listener = (message) => {
        if (message.type === "error") {
          clearTimeout(timer);
          listeners.delete(listener);
          reject(new Error(`proxy child failed: ${message.message}`));
        } else if (predicate(message)) {
          clearTimeout(timer);
          listeners.delete(listener);
          resolve(message);
        }
      };
      listeners.add(listener);
    });

  const stopChild = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        child.once("exit", () => resolve());
        child.kill();
      });
    }
    if (ownsDir) fs.rmSync(dir, { recursive: true, force: true });
  };

  const ready = waitForMessage((m) => m.type === "ready", "ready");
  child.send({ type: "start", pkgDir, port, certDir: dir });
  try {
    await ready;
  } catch (error) {
    // The build didn't start: don't leave the child (and its IPC channel) running.
    await stopChild();
    throw error;
  }

  let seq = 0;
  return {
    port,
    certDir: dir,
    caPath: path.join(dir, "certs", "ca.pem"),
    caPem: fs.readFileSync(path.join(dir, "certs", "ca.pem"), "utf8"),
    logs,
    errors,
    output: () => output,
    setRules: async (rules, groups = []) => {
      const id = ++seq;
      const done = waitForMessage((m) => m.type === "rules-set" && m.id === id, "rules-set");
      child.send({ type: "rules", id, rules, groups });
      await done;
    },
    // Stops the child; removes the cert folder only if this call created it.
    stop: stopChild,
  };
};

module.exports = { startProxy, freePort };
