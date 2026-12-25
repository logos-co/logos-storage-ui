// The debug popup shows a summary of the node's debug info, or all of it as JSON.
// Run with `nix run .#ui-tests`.
import { mkdirSync, writeFileSync } from "node:fs";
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

mkdirSync(moduleDir, { recursive: true });
writeFileSync(join(moduleDir, "config.json"), JSON.stringify({
  "config-version": 6,
  "data-dir": join(userDir, "data"),
  "listen-port": 8500,
  "network": "logos.test",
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

test("debug json: the popup opens on the summary", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");

  await evalOn(app, "debugPopup", "open(), true");
  await until(app, "debugJsonTab", "enabled", "the debug info", 10000);
  await expectOn(app, "debugJsonArea", "visible", false);
});

test("debug json: the JSON holds the whole debug info", async (app) => {
  await clickOn(app, "objectName", "debugJsonTab");
  await until(app, "debugJsonArea", "visible", "the JSON", 5000);
  await expectOn(app, "debugJsonArea", "readOnly", true);

  const text = await evalOn(app, "debugJsonArea", "text");
  const info = JSON.parse(text);
  expectEqual(text, JSON.stringify(info, null, 2), "the indented JSON");
  expectEqual(typeof info.id, "string", "the type of id");
  // The summary only shows how many nodes the table has.
  expectEqual(Array.isArray(info.table.nodes), true, "table.nodes is a list");
  await expectOn(app, "debugJsonCopyButton", "value", text);
});

test("debug json: the first tab shows the summary again", async (app) => {
  await clickOn(app, "objectName", "debugSummaryTab");
  await until(app, "debugJsonArea", "!visible", "the summary", 5000);
  await expectOn(app, "debugJsonCopyButton", "visible", false);
});

run();
