"use strict";

// Certificates for the local test origin: a throwaway CA and one server certificate for
// localhost, 127.0.0.1 and ::1. The proxy child trusts the CA through NODE_EXTRA_CA_CERTS,
// so upstream TLS verification stays on, as it is in the desktop app by default.
const crypto = require("crypto");
const forge = require("node-forge");

const pki = forge.pki;

const rsaKeyPair = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    privateKeyPem: privateKey,
    privateKey: pki.privateKeyFromPem(privateKey),
    publicKey: pki.publicKeyFromPem(publicKey),
  };
};

const validFor = (cert) => {
  cert.validity.notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  cert.validity.notAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
};

const makeOriginCerts = () => {
  const caKeys = rsaKeyPair();
  const ca = pki.createCertificate();
  ca.publicKey = caKeys.publicKey;
  ca.serialNumber = "01";
  validFor(ca);
  const caName = [{ name: "commonName", value: "requestly-proxy test origin CA" }];
  ca.setSubject(caName);
  ca.setIssuer(caName);
  ca.setExtensions([
    { name: "basicConstraints", cA: true },
    { name: "keyUsage", keyCertSign: true, cRLSign: true },
  ]);
  ca.sign(caKeys.privateKey, forge.md.sha256.create());

  const serverKeys = rsaKeyPair();
  const server = pki.createCertificate();
  server.publicKey = serverKeys.publicKey;
  server.serialNumber = "02";
  validFor(server);
  server.setSubject([{ name: "commonName", value: "localhost" }]);
  server.setIssuer(caName);
  server.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
    { name: "extKeyUsage", serverAuth: true },
    {
      name: "subjectAltName",
      altNames: [
        { type: 2, value: "localhost" },
        { type: 7, ip: "127.0.0.1" },
        { type: 7, ip: "::1" },
      ],
    },
  ]);
  server.sign(caKeys.privateKey, forge.md.sha256.create());

  return {
    caPem: pki.certificateToPem(ca),
    certPem: pki.certificateToPem(server),
    keyPem: serverKeys.privateKeyPem,
  };
};

module.exports = { makeOriginCerts };
