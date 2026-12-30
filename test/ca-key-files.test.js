"use strict";

// The certificate authority's files on disk and its certificates' serial numbers.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");

const PKG_DIR = process.env.RQ_PROXY_PKG_DIR || path.join(__dirname, "..");
const CA = require(path.join(PKG_DIR, "dist/lib/proxy/lib/ca.js"));

// Windows has no owner/group/other permission bits.
const POSIX_ONLY = { skip: process.platform === "win32" };

const openCA = (dir) =>
  new Promise((resolve, reject) => CA.create(dir, (err, ca) => (err ? reject(err) : resolve(ca))));

const issue = (ca, hosts) =>
  new Promise((resolve) => ca.generateServerCertificateKeys(hosts, (cert, key) => resolve({ cert, key })));

const modeOf = (file) => (fs.statSync(file).mode & 0o777).toString(8);

// Host files are written after generateServerCertificateKeys has called back.
const waitForContent = async (file, content) => {
  for (let i = 0; i < 200; i++) {
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) return;
    await sleep(10);
  }
  assert.fail(`${file} was not written`);
};

describe("CA key files", () => {
  let root;
  let oldUmask;
  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "rq-ca-keys-"));
    // The usual default, so a strict umask on the machine can't hide a missing mode.
    oldUmask = process.umask(0o022);
  });
  after(() => {
    process.umask(oldUmask);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("a new CA's private key and keys folder are owner-only", POSIX_ONLY, async () => {
    const dir = path.join(root, "new");
    await openCA(dir);
    assert.equal(modeOf(path.join(dir, "keys")), "700");
    assert.equal(modeOf(path.join(dir, "keys", "ca.private.key")), "600");
  });

  test("the CA certificate stays readable by others", POSIX_ONLY, async () => {
    const dir = path.join(root, "cert");
    await openCA(dir);
    assert.equal(modeOf(path.join(dir, "certs")), "755");
    assert.equal(modeOf(path.join(dir, "certs", "ca.pem")), "644");
  });

  test("a host's private key is owner-only", POSIX_ONLY, async () => {
    const dir = path.join(root, "host");
    const ca = await openCA(dir);
    const { key } = await issue(ca, ["*.example.com", "example.com"]);
    const file = path.join(dir, "keys", "_.example.com.key");
    await waitForContent(file, key);
    assert.equal(modeOf(file), "600");
  });

  test("opening an existing CA restricts its key files and keeps the CA", POSIX_ONLY, async () => {
    const dir = path.join(root, "existing");
    const first = await openCA(dir);
    const { key } = await issue(first, "example.com");
    const hostKey = path.join(dir, "keys", "example.com.key");
    await waitForContent(hostKey, key);
    // The permissions that earlier versions left behind.
    const caKey = path.join(dir, "keys", "ca.private.key");
    fs.chmodSync(path.join(dir, "keys"), 0o755);
    fs.chmodSync(caKey, 0o644);
    fs.chmodSync(hostKey, 0o644);
    const pem = fs.readFileSync(path.join(dir, "certs", "ca.pem"), "utf8");
    const caKeyPem = fs.readFileSync(caKey, "utf8");

    await openCA(dir);

    assert.equal(modeOf(path.join(dir, "keys")), "700");
    assert.equal(modeOf(caKey), "600");
    assert.equal(modeOf(hostKey), "600");
    assert.equal(fs.readFileSync(path.join(dir, "certs", "ca.pem"), "utf8"), pem);
    assert.equal(fs.readFileSync(caKey, "utf8"), caKeyPem);
  });

  test("the CA still opens when permissions can't be changed", POSIX_ONLY, async (t) => {
    const dir = path.join(root, "chmod-fails");
    await openCA(dir);
    const denied = (file, mode, callback) =>
      callback(Object.assign(new Error("not permitted"), { code: "EPERM" }));
    t.mock.method(fs, "chmod", denied);
    t.mock.method(console, "error", () => {});
    const ca = await openCA(dir);
    assert.ok(ca.CAkeys.privateKey);
  });
});

describe("certificate serial numbers", () => {
  test("they don't come from Math.random", (t) => {
    t.mock.method(Math, "random", () => 0.5);
    const ca = new CA();
    assert.notEqual(ca.randomSerialNumber(), ca.randomSerialNumber());
  });

  test("they are 16 bytes and positive", () => {
    const ca = new CA();
    for (let i = 0; i < 2000; i++) {
      // A first byte of 00 isn't valid DER, and 80 or more makes the number negative.
      assert.match(ca.randomSerialNumber(), /^(0[1-9a-f]|[1-7][0-9a-f])[0-9a-f]{30}$/);
    }
  });

  test("a host certificate carries one and is signed by the CA", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rq-ca-serial-"));
    try {
      const ca = await openCA(dir);
      const { cert, key } = await issue(ca, "example.com");
      const file = path.join(dir, "keys", "example.com.key");
      await waitForContent(file, key);
      const x509 = new crypto.X509Certificate(cert);
      const caCert = new crypto.X509Certificate(fs.readFileSync(path.join(dir, "certs", "ca.pem")));
      assert.match(x509.serialNumber, /^[0-7][0-9A-F]{31}$/);
      assert.ok(x509.verify(caCert.publicKey));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
