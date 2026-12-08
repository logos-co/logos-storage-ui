// A returning user whose config.json is gone gets the module defaults, and the
// first start writes them to disk. Run with `nix run .#ui-tests`.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

const userDir = process.env.BASECAMP_TEST_USER_DIR;
if (!userDir) throw new Error("BASECAMP_TEST_USER_DIR is not set: run this file with `nix run .#ui-tests`");

// The module reads ~/.logos_storage when its own folder has no config, then
// moves the data and removes that file: the app gets a HOME of its own, so the
// real one is left alone.
process.env.HOME = join(userDir, "home");
mkdirSync(process.env.HOME, { recursive: true });

// The host gives the module the first folder it finds under
// module_data/storage_module: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
const configFile = join(moduleDir, "config.json");
mkdirSync(moduleDir, { recursive: true });

function expectEqual(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// Evaluated in the context of the object, so the ids of its file resolve.
async function evalOn(app, objectName, expression) {
  const match = ((await app.findByProperty("objectName", objectName)).matches ?? [])[0];
  if (!match) throw new Error(`no ${objectName}`);
  const res = await app.inspector.send("evaluate", { objectId: match.id, expression });
  if (res.error) throw new Error(res.error);
  return res.result;
}

async function until(app, objectName, expression, what, timeout = 60000) {
  await app.waitFor(async () => {
    if (await evalOn(app, objectName, expression) !== true) throw new Error("not yet");
  }, { timeout, interval: 500, description: what });
}

// The onboarding setting is shared by every run of the standalone app. When an
// earlier run left it completed, Main opens the dashboard itself.
async function openDashboard(app) {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
}

test("config missing: the node runs on the defaults", async (app) => {
  await openDashboard(app);
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
});

test("config missing: the defaults are written", async () => {
  const cfg = JSON.parse(readFileSync(configFile, "utf8"));
  expectEqual(cfg["data-dir"], join(moduleDir, "data"), "data-dir");
  expectEqual(cfg["config-version"], 6, "config-version");
});

run();
