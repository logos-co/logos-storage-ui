// Private transfers go over Mix. When the config turns Mix off, the app doesn't
// offer them. Turning Mix on in the settings offers them again after a restart.
// Run with `nix run .#ui-tests`.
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

// At the current config version, so the start keeps this data-dir.
mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify({
  "config-version": 6,
  "data-dir": join(userDir, "data"),
  "log-level": "info",
  "listen-port": 8500,
  "network": "logos.test",
  "mix-enabled": false,
}, null, 2));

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

test("private needs mix: private fetch is not offered without Mix", async (app) => {
  await openDashboard(app);
  await expectOn(app, "fetchPrivateSwitch", "enabled", false);
});

test("private needs mix: the Settings popup shows Mix off", async (app) => {
  await clickOn(app, "objectName", "settingsButton");
  await until(app, "settingsForm", "loadedOnce", "the config in the form", 10000);
  await expectOn(app, "mixEnabledSwitch", "checked", false);
});

test("private needs mix: turning Mix on asks for a restart", async (app) => {
  await evalOn(app, "mixEnabledSwitch", "checked = true, toggled(), true");
  await expectOn(app, "saveButton", "enabled", true);
  await evalOn(app, "saveButton", "clicked(), true");
  await until(app, "restartPendingNotice", "visible", "the restart prompt", 5000);
});

test("private needs mix: private fetch is offered once Mix runs", async (app) => {
  await evalOn(app, "settingsPopup", "close(), true");
  // A popup still open takes the click meant for the button under it.
  await until(app, "settingsPopup", "!visible", "the popup closed", 5000);
  await restartNode(app);
  await until(app, "fetchPrivateSwitch", "enabled", "the Private switch", 30000);
});

test("private needs mix: the saved config turns Mix on", async () => {
  const cfg = JSON.parse(readFileSync(configFile, "utf8"));
  expectEqual(cfg["mix-enabled"], true, "mix-enabled");
});

run();
