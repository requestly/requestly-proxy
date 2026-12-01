"use strict";

// Starts everything one run needs: the local origin, one proxy build in a child process,
// and the rule fixtures pointed at the origin.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeOriginCerts } = require("./certs");
const { startOrigin } = require("./origin");
const { startProxy } = require("./proxy");
const { loadFixtures } = require("./fixtures");

const startHarness = async ({ pkgDir, certDir } = {}) => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "rq-proxy-origin-"));
  const certs = makeOriginCerts();
  const originCaPath = path.join(workDir, "origin-ca.pem");
  fs.writeFileSync(originCaPath, certs.caPem);

  let origin;
  try {
    origin = await startOrigin(certs);
  } catch (error) {
    fs.rmSync(workDir, { recursive: true, force: true });
    throw error;
  }
  let proxy;
  try {
    proxy = await startProxy({ pkgDir, originCaPath, certDir });
    const fixtures = loadFixtures(origin);
    await proxy.setRules(fixtures.rules, fixtures.groups);
    return {
      pkgDir,
      origin,
      proxy,
      originCaPath,
      fixtures,
      urls: {
        http: `http://localhost:${origin.httpPort}`,
        https: `https://localhost:${origin.httpsPort}`,
        httpV6: `http://[::1]:${origin.httpPort}`,
        ws: `ws://localhost:${origin.httpPort}`,
        wss: `wss://localhost:${origin.httpsPort}`,
      },
      stop: async () => {
        await proxy.stop();
        await origin.close();
        fs.rmSync(workDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    if (proxy) await proxy.stop();
    await origin.close();
    fs.rmSync(workDir, { recursive: true, force: true });
    throw error;
  }
};

module.exports = { startHarness };
