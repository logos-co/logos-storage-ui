// The Settings popup also shows the config as JSON, edited directly. The next
// start writes the JSON that was saved. Run with `nix run .#ui-tests`.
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

mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify({
  "config-version": 6,
  "data-dir": dataDir,
  "log-level": "info",
  "listen-port": 8500,
  "network": "logos.test",
  "mix-enabled": true,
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

async function writeJson(app, text) {
  await evalOn(app, "settingsJsonEditor", `load(${JSON.stringify(text)}), true`);
}

test("settings json: the JSON opens on the config, with the edits of the form", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");

  await clickOn(app, "objectName", "settingsButton");
  await until(app, "settingsForm", "loadedOnce", "the config in the form", 10000);
  await evalOn(app, "listenPortField", "text = '8600', true");
  const height = await evalOn(app, "settingsPopup", "implicitHeight");
  await clickOn(app, "objectName", "settingsJsonTab");
  await until(app, "settingsJsonEditor", "visible", "the JSON", 5000);
  // The popup keeps its height from one tab to the other.
  await until(app, "settingsPopup", `implicitHeight === ${height}`, "the same height", 5000);

  const cfg = JSON.parse(await evalOn(app, "settingsJsonEditor", "text"));
  expectEqual(cfg["data-dir"], dataDir, "data-dir");
  expectEqual(cfg["listen-port"], 8600, "listen-port");
});

test("settings json: a text that is not a JSON object can't be saved", async (app) => {
  const text = await evalOn(app, "settingsJsonEditor", "text");

  for (const refused of ['{ "listen-port": ', "[]", "null", "123"]) {
    await writeJson(app, refused);
    await expectOn(app, "saveButton", "enabled", false);
  }

  await writeJson(app, text);
  await expectOn(app, "saveButton", "enabled", true);
});

test("settings json: leaving edited JSON asks for a confirmation", async (app) => {
  const text = await evalOn(app, "settingsJsonEditor", "text");
  const edited = text.replace("8600", "8700");
  await writeJson(app, edited);

  await clickOn(app, "objectName", "settingsFormTab");
  await until(app, "settingsDiscardPopup", "opened", "the confirmation", 5000);
  await clickOn(app, "objectName", "settingsDiscardPopupCancelButton");
  await until(app, "settingsDiscardPopup", "!visible", "the confirmation closed", 5000);
  await expectOn(app, "settingsJsonEditor", "visible", true);
  await expectOn(app, "settingsJsonEditor", "text", edited);

  await clickOn(app, "objectName", "settingsFormTab");
  await until(app, "settingsDiscardPopup", "opened", "the confirmation", 5000);
  await clickOn(app, "objectName", "settingsDiscardPopupConfirmButton");
  await until(app, "settingsForm", "visible", "the form", 5000);
  await expectOn(app, "listenPortField", "text", "8600");

  await until(app, "settingsDiscardPopup", "!visible", "the confirmation closed", 5000);
  await clickOn(app, "objectName", "settingsJsonTab");
  await until(app, "settingsJsonEditor", "visible", "the JSON", 5000);
  await expectOn(app, "settingsJsonEditor", "text", text);
});

test("settings json: a value of the wrong type can't be saved", async (app) => {
  const text = await evalOn(app, "settingsJsonEditor", "text");
  const cfg = JSON.parse(text);

  for (const wrong of [{ "nat": true }, { "log-level": 3 }, { "listen-port": "8600" }, { "mix-enabled": "true" }]) {
    await writeJson(app, JSON.stringify({ ...cfg, ...wrong }));
    await expectOn(app, "saveButton", "enabled", false);
  }

  await writeJson(app, JSON.stringify({ ...cfg, "nat": "extip:1.2.3.4" }));
  await expectOn(app, "saveButton", "enabled", true);
  await writeJson(app, text);
});

test("settings json: the restart writes the saved JSON", async (app) => {
  const cfg = JSON.parse(await evalOn(app, "settingsJsonEditor", "text"));
  // The form has no field for max-peers.
  await writeJson(app, JSON.stringify({ ...cfg, "max-peers": 100 }, null, 2));
  await evalOn(app, "saveButton", "clicked(), true");
  await until(app, "restartPendingNotice", "visible", "the restart prompt", 5000);

  await evalOn(app, "settingsPopup", "close(), true");
  // A popup still open takes the click meant for the button under it.
  await until(app, "settingsPopup", "!visible", "the popup closed", 5000);
  await clickOn(app, "text", "Stop");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Destroyed", "the node stopped");
  await clickOn(app, "text", "Start");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running again");

  const written = JSON.parse(readFileSync(configFile, "utf8"));
  expectEqual(written["listen-port"], 8600, "listen-port");
  expectEqual(written["max-peers"], 100, "max-peers");
  expectEqual(written["data-dir"], dataDir, "data-dir");
});

run();
