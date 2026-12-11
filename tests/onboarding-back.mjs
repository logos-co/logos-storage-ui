// Back leaves an onboarding step for the one before it, and the onboarding
// stays not completed. The advanced form refuses Validate while a value is
// invalid. Run with `nix run .#ui-tests`.
import { mkdirSync } from "node:fs";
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

// The host gives the module the first folder it finds under
// module_data/storage_module: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
mkdirSync(moduleDir, { recursive: true });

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

// The visible button with this text: a step under the current one keeps its
// buttons, hidden.
async function clickText(app, text) {
  const matches = (await app.findByProperty("text", text)).matches ?? [];

  for (const match of matches) {
    const res = await app.inspector.send("evaluate", {
      objectId: match.id,
      expression: "visible && enabled && typeof clicked === 'function' && (clicked(), true)",
    });

    if (res.error) {
      throw new Error(res.error);
    }

    if (res.result === true) {
      return;
    }
  }

  throw new Error(`no visible, enabled "${text}" button`);
}

test("onboarding back: the app opens on the onboarding wizard", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await until(app, "advancedCard", "visible", "the onboarding wizard", 5000);
});

test("onboarding back: Validate is refused while the AutoNAT interval is invalid", async (app) => {
  await evalOn(app, "advancedCard", "cardSelected(), true");
  await clickText(app, "Continue");
  await until(app, "configEditor", "loadedOnce", "the configuration form", 5000);
  await evalOn(app, "natIntervalField", "text = '5x', true");
  await expectOn(app, "configEditor", "valid", false);
  await expectOn(app, "validateButton", "enabled", false);
});

test("onboarding back: Back leaves the advanced form for the choice of setup", async (app) => {
  await clickText(app, "Back");
  await until(app, "storageRoot", "stackView.depth === 1", "the choice of setup", 5000);
  await until(app, "guidedCard", "visible", "the onboarding wizard", 5000);
});

test("onboarding back: Back leaves the folder step for the choice of setup", async (app) => {
  await evalOn(app, "guidedCard", "cardSelected(), true");
  await clickText(app, "Continue");
  await until(app, "downloadFolderContinue", "visible", "the folder step", 5000);
  await clickText(app, "Back");
  await until(app, "storageRoot", "stackView.depth === 1", "the choice of setup", 5000);
  await until(app, "guidedCard", "visible", "the onboarding wizard", 5000);
});

test("onboarding back: going back neither completes the onboarding nor starts the node", async (app) => {
  await expectOn(app, "storageRoot", "settings.onboardingCompleted", false);
  // The backend keeps the status it starts with.
  await expectOn(app, "storageRoot", "d.backend.status === StorageBackend.Destroyed", true);
});

run();
