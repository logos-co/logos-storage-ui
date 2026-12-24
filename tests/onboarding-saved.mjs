// Once the app has its settings.ini, the old Qt settings file is ignored:
// not completed in the first and completed in the second, the wizard opens.
// Run with `nix run .#ui-tests`.
import { mkdirSync, writeFileSync } from "node:fs";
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
mkdirSync(dirname(oldSettingsFile), { recursive: true });
writeFileSync(oldSettingsFile, "[Storage]\nonboardingCompleted=true\n");

// The host gives the module the first folder it finds under
// module_data/storage_ui_backend: creating "test" fixes the path.
const backendDir = join(userDir, "module_data", "storage_ui_backend", "test");
mkdirSync(backendDir, { recursive: true });
const downloadFolder = `file://${join(userDir, "downloads")}`;
writeFileSync(join(backendDir, "settings.ini"), `[Storage]\ndownloadFolderPath=${downloadFolder}\nonboardingCompleted=false\n`);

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

test("onboarding saved: the wizard opens, whatever the old settings say", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await until(app, "guidedCard", "visible", "the onboarding wizard", 5000);
  await until(app, "storageRoot", "settings.onboardingCompleted === false", "the saved onboarding", 5000);
  // Only settings.ini has this folder: the app did read it.
  await until(app, "storageRoot", `settings.downloadFolderPath === '${downloadFolder}'`, "the saved download folder", 5000);
});

run();
