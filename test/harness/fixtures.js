"use strict";

// Loads test/fixtures/rules/*.json and fills in the placeholders (see test/fixtures/README.md).
const fs = require("fs");
const path = require("path");

const FIXTURES_DIR = path.join(__dirname, "..", "fixtures");
const FILES_DIR = path.join(FIXTURES_DIR, "files");

const loadFixtures = ({ httpPort, httpsPort }) => {
  const values = {
    HTTP: `localhost:${httpPort}`,
    HTTPS: `localhost:${httpsPort}`,
    HTTP_V6: `[::1]:${httpPort}`,
    FILES: FILES_DIR,
  };
  const rulesDir = path.join(FIXTURES_DIR, "rules");
  const objects = fs
    .readdirSync(rulesDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .flatMap((name) => {
      const text = fs.readFileSync(path.join(rulesDir, name), "utf8");
      const filled = text.replace(/\{\{(\w+)\}\}/g, (match, key) => {
        if (!(key in values)) throw new Error(`${name}: unknown placeholder ${match}`);
        // The values sit inside JSON strings; escape them as JSON string content.
        return JSON.stringify(values[key]).slice(1, -1);
      });
      return Object.values(JSON.parse(filled));
    });
  return {
    rules: objects.filter((o) => o.objectType === "rule"),
    groups: objects.filter((o) => o.objectType === "group"),
  };
};

module.exports = { loadFixtures, FILES_DIR };
