// The debug popup sends a returning user back through the onboarding: the node
// stops, the wizard opens, and the config of the new onboarding applies on the
// next start. The user comes from a version that kept the onboarding in the Qt
// settings file: the app takes it over. Run with `nix run .#ui-tests`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

const userDir = process.env.BASECAMP_TEST_USER_DIR;

if (!userDir) {
  throw new Error("BASECAMP_TEST_USER_DIR is not set: run this file with `nix run .#ui-tests`");
}

// A HOME and a Qt config of its own: the real ~/.logos_storage and ~/.config stay as they are.
process.env.HOME = join(userDir, "home");
process.env.XDG_CONFIG_HOME = join(process.env.HOME, ".config");
const oldSettingsFile = join(process.env.XDG_CONFIG_HOME, "Logos", "LogosBasecampStandalone.conf");

// The host gives each module the first folder it finds under
// module_data/<module>: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
const configFile = join(moduleDir, "config.json");
const backendDir = join(userDir, "module_data", "storage_ui_backend", "test");
const settingsFile = join(backendDir, "settings.ini");

// A returning user: the onboarding is completed, and the config is one an
// advanced onboarding wrote, with an interval of its own.
const downloadFolder = `file://${join(userDir, "downloads")}`;
// Qt puts quotes around the value only when it has a comma, so with two dates or more.
const addedDates = String.raw`entries={\"zDvZRwzmOld\":\"2026-01-02T03:04:05.000Z\"}`;
mkdirSync(dirname(oldSettingsFile), { recursive: true });
writeFileSync(oldSettingsFile, `[ManifestAddedDates]\n${addedDates}\n\n[Storage]\ndownloadFolderPath=${downloadFolder}\nonboardingCompleted=true\n`);
mkdirSync(backendDir, { recursive: true });
mkdirSync(moduleDir, { recursive: true });
writeFileSync(configFile, JSON.stringify({
  "config-version": 6,
  "data-dir": join(userDir, "data"),
  "log-level": "info",
  "listen-port": 8500,
  "network": "logos.test",
  "mix-enabled": true,
  "nat-schedule-interval": "30s",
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

test("onboarding restart: the dashboard opens and the node runs", async (app) => {
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
  await until(app, "settingsButton", "visible", "the dashboard", 5000);
});

test("onboarding restart: the old settings are taken over", async (app) => {
  await untilSettings(app, "onboardingCompleted=true", "the onboarding taken over");
  await untilSettings(app, `downloadFolderPath=${downloadFolder}`, "the download folder taken over");
  await untilSettings(app, addedDates, "the manifest dates taken over");
  expectEqual(await evalOn(app, "storageRoot", "settings.downloadFolderPath"), downloadFolder, "downloadFolderPath");
});

test("onboarding restart: Restart onboarding stops the node and opens the wizard", async (app) => {
  await clickOn(app, "objectName", "debugButton");
  await until(app, "restartOnboardingButton", "visible", "the debug popup", 5000);
  await evalOn(app, "restartOnboardingButton", "clicked(), true");
  await until(app, "guidedCard", "visible", "the onboarding wizard", 30000);
  // Once stopped, the node is destroyed.
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Destroyed", "the node stopped", 5000);
});

test("onboarding restart: the onboarding is saved as not completed", async (app) => {
  await untilSettings(app, "onboardingCompleted=false", "the restart saved");
});

test("onboarding restart: the guided path starts the node again", async (app) => {
  await clickText(app, "Continue");
  await until(app, "downloadFolderContinue", "visible", "the folder step", 5000);
  await evalOn(app, "downloadFolderContinue", "clicked(), true");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running again");
});

test("onboarding restart: the second onboarding is saved as completed", async (app) => {
  await untilSettings(app, "onboardingCompleted=true", "the onboarding saved");
});

test("onboarding restart: the guided config replaced the advanced one", async () => {
  const cfg = JSON.parse(readFileSync(configFile, "utf8"));
  expectEqual(cfg["nat-schedule-interval"], "60s", "nat-schedule-interval");
});

run();
