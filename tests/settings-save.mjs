// The Settings popup edits the node config field by field. Save keeps the
// edits for the next start and leaves config.json as it was. The next start
// writes every edit to its key, with its type, and the keys the form leaves
// alone survive. Run with `nix run .#ui-tests`.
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
const configFile = join(moduleDir, "config.json");
const dataDir = join(userDir, "data");

const SPRS = [
  "spr:CiUIAhIhA-VlcoiRm02KyIzrcTP-ljFpzTljfBRRKTIvhMIwqBqWEgIDARpJCicAJQgCEiED5WVyiJGbTYrIjOtxM_6WMWnNOWN8FFEpMi-EwjCoGpYQs8n8wQYaCwoJBHTKubmRAnU6GgsKCQR0yrm5kQJ1OipHMEUCIQDwUNsfReB4ty7JFS5WVQ6n1fcko89qVAOfQEHixa03rgIgan2-uFNDT-r4s9TOkLe9YBkCbsRWYCHGGVJ25rLj0QE",
  "spr:CiUIAhIhAn67-cPFkDpqyeTEjDPbhtN8NUxt9S-niBc5QRLyc2xrEgIDARpJCicAJQgCEiECfrv5w8WQOmrJ5MSMM9uG03w1TG31L6eIFzlBEvJzbGsQ3LWT0gYaCwoJBLKAjM6RAiOCGgsKCQSygIzOkQIjgipHMEUCIQDX2BuLjlWusHeQC-bI50ynRHSXfchFSSFfup2NFHB3dwIgLEUpNwVgcaP7Rj_GkClm3pmQ1KSqB1GeaKDbipsZJ3o",
];

// At the current config version, so the start keeps this data-dir.
mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify({
  "config-version": 6,
  "data-dir": dataDir,
  "log-level": "info",
  "listen-port": 8500,
  "network": "logos.test",
  "mix-enabled": true,
}, null, 2));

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
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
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

// Through the Node card's button, as a user does.
async function restartNode(app) {
  await clickOn(app, "text", "Stop");
  // Once stopped, the node is destroyed.
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Destroyed", "the node stopped");
  await clickOn(app, "text", "Start");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running again");
}

test("settings save: the node runs on the starting config", async (app) => {
  await openDashboard(app);
});

test("settings save: the popup opens on the config file", async (app) => {
  await clickOn(app, "objectName", "settingsButton");
  await until(app, "settingsForm", "loadedOnce", "the config in the form", 10000);
  await expectOn(app, "dataDirField", "text", dataDir);
});

test("settings save: every field is edited, an extip with no address is refused", async (app) => {
  await evalOn(app, "settingsForm", "vLogLevel = 'TRACE', true");
  await evalOn(app, "storageQuotaField", "text = '8', true");
  await evalOn(app, "listenPortField", "text = '8600', true");
  await evalOn(app, "settingsForm", "vNatMode = 'extip', true");
  await expectOn(app, "settingsForm", "valid", false);
  await expectOn(app, "saveButton", "enabled", false);

  await evalOn(app, "natExtIpField", "text = '203.0.113.7', true");
  await evalOn(app, "natIntervalField", "text = '5m', true");
  await expectOn(app, "settingsForm", "valid", true);

  await evalOn(app, "settingsForm", "vNetwork = 'logos.dev', true");
  await evalOn(app, "settingsForm", `vBootstrap = ${JSON.stringify(JSON.stringify(SPRS))}, true`);
  // A bootstrap list of its own replaces the network preset.
  await expectOn(app, "networkSelect", "enabled", false);
  await expectOn(app, "unsavedNotice", "visible", true);
});

test("settings save: Save asks for a restart and leaves the file as it was", async (app) => {
  await expectOn(app, "saveButton", "enabled", true);
  await evalOn(app, "saveButton", "clicked(), true");
  await until(app, "restartPendingNotice", "visible", "the restart prompt", 5000);
  await expectOn(app, "unsavedNotice", "visible", false);

  const cfg = readConfig();
  expectEqual(cfg["log-level"], "info", "log-level before the restart");
  expectEqual(cfg["listen-port"], 8500, "listen-port before the restart");
});

test("settings save: the restart writes every setting to its key", async (app) => {
  await evalOn(app, "settingsPopup", "close(), true");
  // A popup still open takes the click meant for the button under it.
  await until(app, "settingsPopup", "!visible", "the popup closed", 5000);
  await restartNode(app);

  const cfg = readConfig();
  expectEqual(cfg["log-level"], "trace", "log-level");
  expectEqual(cfg["listen-port"], 8600, "listen-port");
  expectEqual(cfg.network, "logos.dev", "network");
  // The node reads the quota as a plain byte count.
  expectEqual(cfg["storage-quota"], 8 * 1024 ** 3, "storage-quota");
  expectEqual(cfg["bootstrap-node"], SPRS, "bootstrap-node");
  expectEqual(cfg["nat-schedule-interval"], "5m", "nat-schedule-interval");
  // The NAT mode and the external IP are joined into one value.
  expectEqual(cfg.nat, "extip:203.0.113.7", "nat");

  expectEqual(cfg["data-dir"], dataDir, "data-dir");
  expectEqual(cfg["config-version"], 6, "config-version");
  expectEqual(cfg["mix-enabled"], true, "mix-enabled");
});

run();
