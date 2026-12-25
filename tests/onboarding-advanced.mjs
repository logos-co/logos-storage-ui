// The advanced onboarding opens the settings form on the defaults. What the
// user edits there is what the first start writes to config.json. Run with
// `nix run .#ui-tests`.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

const userDir = process.env.BASECAMP_TEST_USER_DIR;

if (!userDir) {
  throw new Error("BASECAMP_TEST_USER_DIR is not set: run this file with `nix run .#ui-tests`");
}

// A HOME and a Qt config of its own: the real ~/.logos_storage and ~/.config stay as they are.
process.env.HOME = join(userDir, "home");
process.env.XDG_CONFIG_HOME = join(process.env.HOME, ".config");
mkdirSync(process.env.HOME, { recursive: true });

// The host gives each module the first folder it finds under
// module_data/<module>: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
const configFile = join(moduleDir, "config.json");
mkdirSync(moduleDir, { recursive: true });
const backendDir = join(userDir, "module_data", "storage_ui_backend", "test");
const settingsFile = join(backendDir, "settings.ini");
mkdirSync(backendDir, { recursive: true });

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

async function until(app, objectName, expression, what, timeout = 60000) {
  await app.waitFor(async () => {
    if (await evalOn(app, objectName, expression) !== true) {
      throw new Error("not yet");
    }
  }, { timeout, interval: 500, description: what });
}

// The onboarding buttons have no objectName. clicked() runs the handler even on
// a disabled button: refuse it, as a click would do nothing.
async function clickText(app, text) {
  const match = ((await app.findByProperty("text", text)).matches ?? [])[0];

  if (!match) {
    throw new Error(`no "${text}" button`);
  }

  const res = await app.inspector.send("evaluate", { objectId: match.id, expression: "enabled && (clicked(), true)" });

  if (res.error) {
    throw new Error(res.error);
  }

  if (res.result !== true) {
    throw new Error(`"${text}" is disabled`);
  }
}

// The app writes its settings to disk after a short delay.
async function untilSettings(app, line, what) {
  await app.waitFor(async () => {
    if (!readFileSync(settingsFile, "utf8").split("\n").includes(line)) {
      throw new Error("not yet");
    }
  }, { timeout: 5000, interval: 500, description: what });
}

test("onboarding advanced: the app opens on the onboarding wizard", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await until(app, "advancedCard", "visible", "the onboarding wizard", 5000);
});

test("onboarding advanced: Continue opens the form on the defaults", async (app) => {
  await evalOn(app, "advancedCard", "cardSelected(), true");
  await clickText(app, "Continue");
  await until(app, "configEditor", "loadedOnce", "the configuration form", 5000);
});

test("onboarding advanced: Validate leads to the folder step", async (app) => {
  await evalOn(app, "natIntervalField", "text = '30s', true");
  // The JSON opens on the edits of the form, and Validate saves it.
  await evalOn(app, "onboardingJsonTab", "viewTabs.currentIndex = 1, true");
  const cfg = JSON.parse(await evalOn(app, "onboardingJsonEditor", "text"));
  const edited = JSON.stringify({ ...cfg, "listen-port": 8600 });
  await evalOn(app, "onboardingJsonEditor", `load(${JSON.stringify(edited)}), true`);
  await clickText(app, "Validate");
  await until(app, "downloadFolderContinue", "visible", "the folder step", 5000);
});

test("onboarding advanced: finishing the onboarding opens the dashboard and starts the node", async (app) => {
  await evalOn(app, "downloadFolderContinue", "clicked(), true");
  await until(app, "settingsButton", "visible", "the dashboard", 5000);
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
});

test("onboarding advanced: the onboarding is saved as completed, with the folder", async (app) => {
  await untilSettings(app, "onboardingCompleted=true", "the onboarding saved");
  await until(app, "storageRoot", "settings.downloadFolderPath.startsWith('file:///')", "the download folder", 5000);
  const folder = await evalOn(app, "storageRoot", "settings.downloadFolderPath");
  await untilSettings(app, `downloadFolderPath=${folder}`, "the download folder saved");
});

test("onboarding advanced: the first start wrote what the form showed", async () => {
  const cfg = JSON.parse(readFileSync(configFile, "utf8"));
  expectEqual(cfg["nat-schedule-interval"], "30s", "nat-schedule-interval");
  expectEqual(cfg["listen-port"], 8600, "listen-port");
  expectEqual(cfg.network, "logos.test", "network");
  expectEqual(cfg["bootstrap-node"], undefined, "bootstrap-node");
  expectEqual(cfg["dht-mix-proxy"], undefined, "dht-mix-proxy");
  expectEqual(cfg["mix-pool-json"], undefined, "mix-pool-json");
  // "auto" carries no key: not every module version accepts it spelled out.
  expectEqual(cfg.nat, undefined, "nat");
});

run();
