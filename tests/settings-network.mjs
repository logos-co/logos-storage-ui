// Settings shows the bootstrap nodes of the network the node runs on. Picking
// the other network is an edit to save: the next start runs on it and writes
// it to config.json. A config that follows a network keeps no Mix relays of its
// own, so the start drops them. Run with `nix run .#ui-tests`.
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

// An older config with no network and marked Mix values. No data-dir: the
// refresh puts the data in the module's folder. No bootstrap list of its own,
// which would disable the network selector.
mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify({
  "config-version": 3,
  "log-level": "info",
  "mix-enabled": true,
  "dht-mix-proxy": ["spr:marker"],
  "mix-pool-json": "{\"version\":1,\"relays\":[]}",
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

test("settings network: the node runs on the refreshed config", async (app) => {
  await openDashboard(app);
});

test("settings network: the popup shows the default network and its bootstrap nodes", async (app) => {
  await clickOn(app, "objectName", "settingsButton");
  await until(app, "settingsForm", "loadedOnce", "the config in the form", 10000);
  await expectOn(app, "settingsForm", "vNetwork", "logos.test");
  // The node config answers on its own.
  await until(app, "settingsForm", "presetShown", "the bootstrap nodes of the running network", 10000);
  await expectOn(app, "networkSelect", "enabled", true);
});

test("settings network: picking the other network is an edit to save", async (app) => {
  // pickNetwork() is what the selector calls on a real pick.
  await evalOn(app, "settingsForm", "pickNetwork('logos.dev'), true");
  // Its bootstrap nodes come with the next start.
  await expectOn(app, "settingsForm", "presetShown", false);
  await expectOn(app, "unsavedNotice", "visible", true);
});

test("settings network: the restart writes the network and drops the marked relays", async (app) => {
  await evalOn(app, "saveButton", "clicked(), true");
  await evalOn(app, "settingsPopup", "close(), true");
  // A popup still open takes the click meant for the button under it.
  await until(app, "settingsPopup", "!visible", "the popup closed", 5000);
  await restartNode(app);

  const cfg = readConfig();
  expectEqual(cfg.network, "logos.dev", "network");
  expectEqual(cfg["dht-mix-proxy"], undefined, "dht-mix-proxy");
  expectEqual(cfg["mix-pool-json"], undefined, "mix-pool-json");
  expectEqual(cfg["data-dir"], join(moduleDir, "data"), "data-dir");
});

test("settings network: reopened, the popup shows the bootstrap nodes of the new network", async (app) => {
  await clickOn(app, "objectName", "settingsButton");
  // The node config of the restarted node is the one on logos.dev.
  await until(app, "settingsForm", "loadedOnce && presetShown", "the bootstrap nodes of logos.dev", 10000);
  // No bootstrap list of its own was written.
  await expectOn(app, "bootstrapField", "text", "");
});

run();
