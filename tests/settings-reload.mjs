// The Settings popup reads config.json when it opens. Started on the config a
// save wrote, it shows every value back the way the form edits it, and nothing
// is left to save. Run with `nix run .#ui-tests`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

const userDir = process.env.BASECAMP_TEST_USER_DIR;

if (!userDir) {
  throw new Error("BASECAMP_TEST_USER_DIR is not set: run this file with `nix run .#ui-tests`");
}

// A HOME of its own, so the module leaves the real ~/.logos_storage alone.
process.env.HOME = join(userDir, "home");
mkdirSync(process.env.HOME, { recursive: true });

// The host gives the module the first folder it finds under
// module_data/storage_module: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
// A URL encodes # and %: the preferences path must show them as they are.
const backendDir = join(userDir, "module_data", "storage_ui_backend", "test#1%");
const configFile = join(moduleDir, "config.json");
const dataDir = join(userDir, "data");
const logFile = join(userDir, "storage.log");

const SPRS = [
  "spr:CiUIAhIhA-VlcoiRm02KyIzrcTP-ljFpzTljfBRRKTIvhMIwqBqWEgIDARpJCicAJQgCEiED5WVyiJGbTYrIjOtxM_6WMWnNOWN8FFEpMi-EwjCoGpYQs8n8wQYaCwoJBHTKubmRAnU6GgsKCQR0yrm5kQJ1OipHMEUCIQDwUNsfReB4ty7JFS5WVQ6n1fcko89qVAOfQEHixa03rgIgan2-uFNDT-r4s9TOkLe9YBkCbsRWYCHGGVJ25rLj0QE",
  "spr:CiUIAhIhAn67-cPFkDpqyeTEjDPbhtN8NUxt9S-niBc5QRLyc2xrEgIDARpJCicAJQgCEiECfrv5w8WQOmrJ5MSMM9uG03w1TG31L6eIFzlBEvJzbGsQ3LWT0gYaCwoJBLKAjM6RAiOCGgsKCQSygIzOkQIjgipHMEUCIQDX2BuLjlWusHeQC-bI50ynRHSXfchFSSFfup2NFHB3dwIgLEUpNwVgcaP7Rj_GkClm3pmQ1KSqB1GeaKDbipsZJ3o",
];

// What settings-save.mjs checks the restart writes.
const saved = {
  "config-version": 6,
  "data-dir": dataDir,
  "log-file": logFile,
  "log-level": "trace",
  "listen-port": 8600,
  "network": "logos.dev",
  "mix-enabled": true,
  "storage-quota": 8 * 1024 ** 3,
  "bootstrap-node": SPRS,
  "nat-schedule-interval": "5m",
  "nat": "extip:203.0.113.7",
};
mkdirSync(backendDir, { recursive: true });
mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify(saved, null, 2));

function readConfig() {
  return JSON.parse(readFileSync(configFile, "utf8"));
}

function expectEqual(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// Evaluated in the context of the object, so the ids of its file resolve.
async function evalOn(app, objectName, expression) {
  const match = ((await app.findByProperty("objectName", objectName)).matches ?? [])[0];

  if (!match) {
    throw new Error(`no ${objectName}`);
  }

  const res = await app.inspector.send("evaluate", { objectId: match.id, expression });

  if (res.error) {
    throw new Error(res.error);
  }

  return res.result;
}

async function expectOn(app, objectName, expression, expected) {
  expectEqual(await evalOn(app, objectName, expression), expected, `${objectName}: ${expression}`);
}

// A real mouse click at the centre of the object, as a user's. Off screen, it
// does nothing.
async function clickOn(app, property, value) {
  const match = ((await app.findByProperty(property, value)).matches ?? [])[0];

  if (!match) {
    throw new Error(`no ${property} ${value}`);
  }

  const res = await app.inspector.send("click", { objectId: match.id });

  if (res.error) {
    throw new Error(res.error);
  }
}

async function until(app, objectName, expression, what, timeout = 60000) {
  await app.waitFor(async () => {
    if (await evalOn(app, objectName, expression) !== true) {
      throw new Error("not yet");
    }
  }, { timeout, interval: 500, description: what });
}

// The onboarding setting is shared by every run of the standalone app. When an
// earlier run left it completed, Main opens the dashboard itself.
async function openDashboard(app) {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
}

test("settings reload: the popup opens on the config file", async (app) => {
  await openDashboard(app);
  await clickOn(app, "objectName", "settingsButton");
  await until(app, "settingsForm", "loadedOnce", "the config in the form", 10000);
  await expectOn(app, "dataDirField", "text", dataDir);
  await expectOn(app, "logFileField", "text", logFile);
  await expectOn(app, "preferencesFileField", "text", join(backendDir, "settings.ini"));
});

test("settings reload: a click on a path shows that it is copied", async (app) => {
  for (const field of ["dataDirField", "logFileField", "preferencesFileField"]) {
    await clickOn(app, "objectName", field);
    await until(app, `${field}CopiedTip`, "visible", `${field}: the Copied tooltip`, 5000);
  }
});

test("settings reload: every value is shown back", async (app) => {
  // The quota is shown back in GiB.
  await expectOn(app, "storageQuotaField", "text", "8");
  await expectOn(app, "listenPortField", "text", "8600");
  await expectOn(app, "settingsForm", "vLogLevel", "TRACE");
  await expectOn(app, "logLevelSelect", "value", "TRACE");
  await expectOn(app, "logLevelSelect", "currentIndex", 0);
  await expectOn(app, "natSelect", "currentIndex", 1);
  await expectOn(app, "networkSelect", "currentIndex", 1);
  await expectOn(app, "natIntervalField", "text", "5m");
  // extip:203.0.113.7 is split back into the mode and the address, so a save
  // that changes nothing writes the same value.
  await expectOn(app, "natExtIpField", "text", "203.0.113.7");
  await expectOn(app, "bootstrapField", "text", JSON.stringify(SPRS, null, 2));
  await expectOn(app, "saveButton", "enabled", false);
});

test("settings reload: bootstrap nodes that are not JSON are refused", async (app) => {
  await evalOn(app, "bootstrapField", "text = '[\"spr:', true");
  await expectOn(app, "settingsForm", "valid", false);
  await expectOn(app, "saveButton", "enabled", false);
  await expectOn(app, "bootstrapJsonError", "visible", true);
});

test("settings reload: opening the popup leaves the file as it was", async () => {
  const cfg = readConfig();

  for (const key of ["log-level", "storage-quota", "nat", "network", "bootstrap-node"]) {
    expectEqual(cfg[key], saved[key], key);
  }
});

run();
