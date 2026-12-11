// The manifests table on a single node. A column header sorts the rows. A
// fetch that fails shows its error on a row, and the user dismisses it. Cancel
// closes the name popup that New name opens, and nothing is published. Run
// with `nix run .#ui-tests`.
import { mkdirSync, writeFileSync } from "node:fs";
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

// Uploaded in this order: the newest first is "b", the first by name is "a".
const files = [join(userDir, "a-first.txt"), join(userDir, "b-second.txt")];
writeFileSync(files[0], "the first file\n");
writeFileSync(files[1], "the second file\n");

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

// A real mouse click at the centre of the visible object, as a user's. Every
// row has a dismissButton, hidden but on the error rows: a click on a hidden
// one lands on what the row shows there. Off screen, a click does nothing.
async function clickOn(app, property, value) {
  const matches = (await app.findByProperty(property, value)).matches ?? [];

  for (const match of matches) {
    const shown = await app.inspector.send("evaluate", { objectId: match.id, expression: "visible" });

    if (shown.error) {
      throw new Error(shown.error);
    }

    if (shown.result !== true) {
      continue;
    }

    const res = await app.inspector.send("click", { objectId: match.id });

    if (res.error) {
      throw new Error(res.error);
    }

    return;
  }

  throw new Error(`no visible ${property} ${value}`);
}

// The visible button with this text: a closed popup keeps its buttons, hidden.
async function clickText(app, text) {
  const matches = (await app.findByProperty("text", text)).matches ?? [];

  for (const match of matches) {
    const res = await app.inspector.send("evaluate", {
      objectId: match.id,
      expression: "visible && enabled && typeof clicked === 'function' ? (clicked(), true) : false",
    });

    if (res.error) {
      throw new Error(res.error);
    }

    if (res.result === true) {
      return;
    }
  }

  throw new Error(`no visible "${text}" button`);
}

// The onboarding setting starts not completed: the test opens the dashboard.
async function openDashboard(app) {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
}

test("manifests actions: two uploaded files are listed, the newest first", async (app) => {
  await openDashboard(app);

  // uploadDialog sits in the upload widget: root.backend resolves there.
  // deletePopup sits in the manifests table: its root is the table.
  for (let i = 0; i < files.length; i++) {
    await evalOn(app, "uploadDialog", `root.backend.uploadFile("file://${files[i]}"), true`);
    await until(app, "deletePopup", `root.manifests.length === ${i + 1}`, `upload ${i + 1} listed`, 30000);
  }

  await until(app, "deletePopup", "root.rows[0].filename === 'b-second.txt'", "the newest first", 5000);
});

test("manifests actions: the Manifest header sorts the rows by name", async (app) => {
  await clickOn(app, "text", "Manifest");
  await until(app, "deletePopup", "root.sortRole === 'filename'", "the sort by name", 5000);
  // A first click on a column sorts it in ascending order.
  await expectOn(app, "deletePopup", "root.sortOrder === Qt.AscendingOrder", true);
  await expectOn(app, "deletePopup", "root.rows[0].filename", "a-first.txt");
});

test("manifests actions: a fetch that fails shows the error on its row", async (app) => {
  await evalOn(app, "fetchField", "text = 'not-a-cid', true");
  await clickText(app, "Fetch");
  await until(app, "errorToast", "shown && title === 'Error'", "the error toast", 30000);
  await until(app, "deletePopup", "root.pending.length === 1 && root.pending[0].status === 'error'",
    "the error row", 30000);
});

test("manifests actions: Dismiss removes the error row", async (app) => {
  await clickOn(app, "objectName", "dismissButton");
  await until(app, "deletePopup", "root.pending.length === 0", "the error row gone", 5000);
  await expectOn(app, "deletePopup", "root.manifests.length", 2);
});

test("manifests actions: New name opens the name popup", async (app) => {
  await clickOn(app, "objectName", "namesTab");
  await until(app, "newNameButton", "visible && enabled", "the New name button", 5000);
  await clickOn(app, "objectName", "newNameButton");
  await until(app, "nameTargetPopup", "visible", "the name popup", 5000);
});

test("manifests actions: Cancel closes the popup without publishing", async (app) => {
  await evalOn(app, "nameLabelInput", "text = 'cancelled', true");
  await evalOn(app, "nameTargetPopup", "selectedCid = manifests[0].cid, true");
  await clickText(app, "Cancel");
  await until(app, "nameTargetPopup", "!visible", "the popup closed", 5000);

  // A publish would show up as a label publishing, then a published name.
  await new Promise((r) => setTimeout(r, 2000));
  await expectOn(app, "deletePopup", "Object.keys(root.publishingLabels).length", 0);
  await expectOn(app, "deletePopup", "Object.keys(root.publishedNames).length", 0);
});

run();
