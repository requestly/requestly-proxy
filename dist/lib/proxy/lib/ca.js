"use strict";
// Sentry
var Sentry = require("@sentry/browser");
// Config
const staticConfig = require("../../../constants/cert").certConfig;
var crypto = require("crypto");
var FS = require("fs");
var path = require("path");
var Forge = require("node-forge");
var pki = Forge.pki;
var mkdirp = require("mkdirp");
var async = require("async");
// Private keys are for the user running the proxy only. These modes have no effect on Windows.
const PRIVATE_FOLDER_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;
var CAattrs = [
    {
        name: "commonName",
        value: staticConfig.CERT_NAME,
    },
    {
        name: "countryName",
        value: "Internet",
    },
    {
        shortName: "ST",
        value: "Internet",
    },
    {
        name: "localityName",
        value: "Internet",
    },
    {
        name: "organizationName",
        value: staticConfig.CERT_NAME,
    },
    {
        shortName: "OU",
        value: "CA",
    },
];
var CAextensions = [
    {
        name: "basicConstraints",
        cA: true,
    },
    {
        name: "keyUsage",
        keyCertSign: true,
        digitalSignature: true,
        nonRepudiation: true,
        keyEncipherment: true,
        dataEncipherment: true,
    },
    {
        name: "extKeyUsage",
        serverAuth: true,
        clientAuth: true,
        codeSigning: true,
        emailProtection: true,
        timeStamping: true,
    },
    {
        name: "nsCertType",
        client: true,
        server: true,
        email: true,
        objsign: true,
        sslCA: true,
        emailCA: true,
        objCA: true,
    },
    {
        name: "subjectKeyIdentifier",
    },
];
var ServerAttrs = [
    {
        name: "countryName",
        value: "Internet",
    },
    {
        shortName: "ST",
        value: "Internet",
    },
    {
        name: "localityName",
        value: "Internet",
    },
    {
        name: "organizationName",
        value: staticConfig.CERT_NAME,
    },
    {
        shortName: "OU",
        value: staticConfig.CERT_NAME,
    },
];
var ServerExtensions = [
    {
        name: "basicConstraints",
        cA: false,
    },
    {
        name: "keyUsage",
        keyCertSign: false,
        digitalSignature: true,
        nonRepudiation: false,
        keyEncipherment: true,
        dataEncipherment: true,
    },
    {
        name: "extKeyUsage",
        serverAuth: true,
        clientAuth: true,
        codeSigning: false,
        emailProtection: false,
        timeStamping: false,
    },
    {
        name: "nsCertType",
        client: true,
        server: true,
        email: false,
        objsign: false,
        sslCA: false,
        emailCA: false,
        objCA: false,
    },
    {
        name: "subjectKeyIdentifier",
    },
];
var CA = function () {
    this.onCARegenerationCallbacks = [];
};
CA.prototype.onCARegenerated = function (callback) {
    this.onCARegenerationCallbacks.push(callback);
};
CA.create = function (caFolder, callback) {
    var ca = new CA();
    ca.baseCAFolder = caFolder;
    ca.certsFolder = path.join(ca.baseCAFolder, "certs");
    ca.keysFolder = path.join(ca.baseCAFolder, "keys");
    async.series([
        mkdirp.bind(null, ca.baseCAFolder),
        mkdirp.bind(null, ca.certsFolder),
        mkdirp.bind(null, ca.keysFolder, PRIVATE_FOLDER_MODE),
        ca.restrictKeysFolder.bind(ca),
        function (callback) {
            FS.exists(path.join(ca.certsFolder, "ca.pem"), function (exists) {
                if (exists) {
                    // ca.loadCA(callback);
                    ca.loadCA(function (err) {
                        if (err) {
                            return callback(err);
                        }
                        if (ca.CAcert.validity.notAfter < new Date()) {
                            // generate the certificate again since it is expired
                            ca.generateCA(callback);
                        }
                        else {
                            return callback();
                        }
                    });
                }
                else {
                    ca.generateCA(callback);
                }
            });
        },
    ], function (err) {
        if (err) {
            return callback(err);
        }
        return callback(null, ca);
    });
    return ca;
};
// Folders created by earlier versions have key files that other users can read.
// A failure is logged and doesn't stop the proxy: the keys still work as they are.
CA.prototype.restrictKeysFolder = function (callback) {
    var self = this;
    var restrict = function (target, mode, done) {
        FS.chmod(target, mode, function (error) {
            if (error)
                console.error("Failed to restrict permissions of " + target, error);
            done();
        });
    };
    restrict(self.keysFolder, PRIVATE_FOLDER_MODE, function () {
        FS.readdir(self.keysFolder, function (error, files) {
            if (error) {
                console.error("Failed to list " + self.keysFolder, error);
                return callback();
            }
            async.eachLimit(files, 20, function (file, done) {
                restrict(path.join(self.keysFolder, file), PRIVATE_FILE_MODE, done);
            }, callback);
        });
    });
};
CA.prototype.randomSerialNumber = function () {
    // 16 random bytes as hex. The first byte is kept between 0x40 and 0x7f, because a
    // serial number must be positive and must not start with a zero byte.
    var bytes = crypto.randomBytes(16);
    bytes[0] = (bytes[0] & 0x3f) | 0x40;
    return bytes.toString("hex");
};
CA.prototype.generateCA = function (callback) {
    var self = this;
    pki.rsa.generateKeyPair({ bits: 2048 }, function (err, keys) {
        if (err) {
            return callback(err);
        }
        var cert = pki.createCertificate();
        cert.publicKey = keys.publicKey;
        cert.serialNumber = self.randomSerialNumber();
        cert.validity.notBefore = new Date();
        cert.validity.notBefore.setDate(cert.validity.notBefore.getDate() -
            staticConfig.CERT_VALIDITY.START_BEFORE);
        cert.validity.notAfter = new Date();
        cert.validity.notAfter.setDate(cert.validity.notBefore.getDate() + staticConfig.CERT_VALIDITY.END_AFTER);
        cert.setSubject(CAattrs);
        cert.setIssuer(CAattrs);
        cert.setExtensions(CAextensions);
        cert.sign(keys.privateKey, Forge.md.sha256.create());
        self.CAcert = cert;
        self.CAkeys = keys;
        // delete all the keys and certs in the folders, first
        // so that previously generated keys and certs are not used
        async.parallel([
            ...FS.readdirSync(self.certsFolder).map((file) => {
                return () => FS.unlinkSync(path.join(self.certsFolder, file));
            }),
            ...FS.readdirSync(self.keysFolder).map((file) => {
                return () => FS.unlinkSync(path.join(self.keysFolder, file));
            }),
        ], (err) => {
            console.debug("Error while deleting existing certs during CA regeneration: ", err);
        });
        async.parallel([
            FS.writeFile.bind(null, path.join(self.certsFolder, "ca.pem"), pki.certificateToPem(cert)),
            FS.writeFile.bind(null, path.join(self.keysFolder, "ca.private.key"), pki.privateKeyToPem(keys.privateKey), { mode: PRIVATE_FILE_MODE }),
            FS.writeFile.bind(null, path.join(self.keysFolder, "ca.public.key"), pki.publicKeyToPem(keys.publicKey)),
        ], callback);
        this.onCARegenerationCallbacks.forEach((callback) => callback(path.join(self.certsFolder, "ca.pem")));
    }.bind(self));
};
CA.prototype.loadCA = function (callback) {
    var self = this;
    async.auto({
        certPEM: function (callback) {
            FS.readFile(path.join(self.certsFolder, "ca.pem"), "utf-8", callback);
        },
        keyPrivatePEM: function (callback) {
            FS.readFile(path.join(self.keysFolder, "ca.private.key"), "utf-8", callback);
        },
        keyPublicPEM: function (callback) {
            FS.readFile(path.join(self.keysFolder, "ca.public.key"), "utf-8", callback);
        },
    }, function (err, results) {
        if (err) {
            return callback(err);
        }
        try {
            self.CAcert = pki.certificateFromPem(results.certPEM);
            self.CAkeys = {
                privateKey: pki.privateKeyFromPem(results.keyPrivatePEM),
                publicKey: pki.publicKeyFromPem(results.keyPublicPEM),
            };
        }
        catch (err) {
            Sentry.captureException(err);
            return callback(err);
        }
        return callback();
    });
};
CA.prototype.generateServerCertificateKeys = function (hosts, cb) {
    var self = this;
    if (typeof hosts === "string")
        hosts = [hosts];
    var mainHost = hosts[0];
    var keysServer = pki.rsa.generateKeyPair(2048);
    var certServer = pki.createCertificate();
    certServer.publicKey = keysServer.publicKey;
    certServer.serialNumber = this.randomSerialNumber();
    certServer.validity.notBefore = new Date();
    certServer.validity.notBefore.setDate(certServer.validity.notBefore.getDate() -
        staticConfig.CERT_VALIDITY.START_BEFORE);
    certServer.validity.notAfter = new Date();
    certServer.validity.notAfter.setDate(certServer.validity.notBefore.getDate() +
        staticConfig.CERT_VALIDITY.END_AFTER);
    var attrsServer = ServerAttrs.slice(0);
    attrsServer.unshift({
        name: "commonName",
        value: mainHost,
    });
    certServer.setSubject(attrsServer);
    certServer.setIssuer(this.CAcert.issuer.attributes);
    certServer.setExtensions(ServerExtensions.concat([
        {
            name: "subjectAltName",
            altNames: hosts.map(function (host) {
                if (host.match(/^[\d\.]+$/)) {
                    return { type: 7, ip: host };
                }
                return { type: 2, value: host };
            }),
        },
    ]));
    certServer.sign(this.CAkeys.privateKey, Forge.md.sha256.create());
    var certPem = pki.certificateToPem(certServer);
    var keyPrivatePem = pki.privateKeyToPem(keysServer.privateKey);
    var keyPublicPem = pki.publicKeyToPem(keysServer.publicKey);
    FS.writeFile(this.certsFolder + "/" + mainHost.replace(/\*/g, "_") + ".pem", certPem, function (error) {
        if (error)
            console.error("Failed to save certificate to disk in " + self.certsFolder, error);
    });
    FS.writeFile(this.keysFolder + "/" + mainHost.replace(/\*/g, "_") + ".key", keyPrivatePem, { mode: PRIVATE_FILE_MODE }, function (error) {
        if (error)
            console.error("Failed to save private key to disk in " + self.keysFolder, error);
    });
    FS.writeFile(this.keysFolder + "/" + mainHost.replace(/\*/g, "_") + ".public.key", keyPublicPem, function (error) {
        if (error)
            console.error("Failed to save public key to disk in " + self.keysFolder, error);
    });
    // returns synchronously even before files get written to disk
    cb(certPem, keyPrivatePem);
};
CA.prototype.getCACertPath = function () {
    return this.certsFolder + "/ca.pem";
};
module.exports = CA;
