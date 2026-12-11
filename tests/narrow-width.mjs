// At a phone's width every screen and dialog of the app fits the view, and
// nothing on it reaches past the view's right edge; widened again, the
// manifests are a table. Every test file shares one window size, so this
// narrows the view and the overlay its dialogs open in. Run with
// `nix run .#ui-tests`.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

// A phone's width, less nothing: the view is the app's whole area.
const PHONE = 360;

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

// The outermost visible items whose right edge passes the view's, or, for a
// dialog, the overlay's it opens in.
const PAST_THE_EDGE = `(function () {
  var out = [];

  function walk(it, base, inside) {
    if (!it || !it.visible || it.width <= 0 || it.opacity === 0) {
      return;
    }

    var right = it.mapToItem(base, 0, 0).x + it.width;
    var past = right > base.width + 1;

    if (past && inside) {
      out.push((it.objectName ? it.objectName + " " : "") + String(it).replace(/\\(0x.*$/, "")
               + " to " + Math.round(right) + " of " + Math.round(base.width));
      return;
    }

    for (var i = 0; i < it.children.length; i++) {
      walk(it.children[i], base, !past);
    }
  }

  walk(root, root, true);

  for (var i = 0; i < Overlay.overlay.children.length; i++) {
    walk(Overlay.overlay.children[i], Overlay.overlay, true);
  }

  return JSON.stringify(out);
})()`;

// Laid out again after a change, then nothing past the edge.
async function nothingPastTheEdge(app, what) {
  let past = [];

  await app.waitFor(async () => {
    past = JSON.parse(await evalOn(app, "storageRoot", PAST_THE_EDGE));

    if (past.length) {
      throw new Error(past.join(", "));
    }
  }, { timeout: 5000, interval: 250, description: `${what} inside the view` });
}

// The whole onboarding step is inside what its page scrolls, and its buttons
// are in view, at the bottom.
const STEP_FITS = `(function () {
  function find(it, name) {
    if (!it) {
      return null;
    }

    if (it.objectName === name) {
      return it;
    }

    for (var i = 0; i < it.children.length; i++) {
      var found = find(it.children[i], name);

      if (found) {
        return found;
      }
    }

    return null;
  }

  var layout = stackView.currentItem;
  var sv = find(layout, "onboardingScroll"), footer = find(layout, "onboardingFooter");

  if (!sv || !footer) {
    return "no onboardingScroll or onboardingFooter";
  }

  var f = sv.contentItem, step = f.contentItem.children[0].children[0];
  var stepBottom = Math.round(step.mapToItem(f.contentItem, 0, 0).y + step.height);

  if (f.contentHeight < stepBottom) {
    return "scrolls to " + Math.round(f.contentHeight) + " of " + stepBottom;
  }

  var buttonsBottom = Math.round(footer.mapToItem(root, 0, 0).y + footer.height);

  if (buttonsBottom > root.height + 1) {
    return "buttons end at " + buttonsBottom + " of " + Math.round(root.height);
  }

  return "";
})()`;

async function stepFits(app, what) {
  let problem = "";

  await app.waitFor(async () => {
    problem = await evalOn(app, "storageRoot", STEP_FITS);

    if (problem) {
      throw new Error(problem);
    }
  }, { timeout: 5000, interval: 250, description: `${what}: scrolls to its end, buttons in view` });
}

async function until(app, objectName, expression, what, timeout = 60000) {
  await app.waitFor(async () => {
    if (await evalOn(app, objectName, expression) !== true) {
      throw new Error("not yet");
    }
  }, { timeout, interval: 500, description: what });
}

// The window's root item, the view in it and the overlay over both; a width
// of 0 gives them the window's again.
async function setWidth(app, width) {
  const w = width || "root.Window.width";
  await evalOn(app, "storageRoot",
    `root.parent.width = ${w}, root.width = ${w}, Overlay.overlay.width = ${w}, true`);
}

test("narrow width: the app opens, its backend ready", async (app) => {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await setWidth(app, PHONE);
});

test("narrow width: every onboarding step fits a phone", async (app) => {
  await evalOn(app, "storageRoot", "stackView.replace(null, modeSelectorComponent, StackView.Immediate), true");
  await nothingPastTheEdge(app, "the choice of setup");
  await stepFits(app, "the choice of setup");
  await evalOn(app, "storageRoot", "stackView.push(advancedSetupComponent, StackView.Immediate), true");
  await nothingPastTheEdge(app, "the advanced setup");
  await stepFits(app, "the advanced setup");
  await evalOn(app, "storageRoot", "stackView.pop(StackView.Immediate), stackView.push(downloadFolderComponent, StackView.Immediate), true");
  await nothingPastTheEdge(app, "the download folder step");
  await stepFits(app, "the download folder step");
});

test("narrow width: the dashboard fits a phone, its manifests as cards", async (app) => {
  await evalOn(app, "storageRoot",
    "d.backend.updateUserConfig(d.backend.defaultConfigJson), stackView.replace(null, storageComponent, StackView.Immediate), true");
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running", 90000);
  const dir = mkdtempSync(join(tmpdir(), "storage-narrow-"));
  const file = join(dir, "a-file-name-much-too-long-to-fit-on-a-phone-screen.txt");
  writeFileSync(file, "narrow width\n".repeat(100));

  try {
    await evalOn(app, "uploadDialog", `root.backend.uploadFile("file://${file}"), true`);
    await until(app, "deletePopup", "root.manifests.length > 0", "the upload listed", 30000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  await until(app, "deletePopup", "manifestList.showingCards", "the manifests as cards", 5000);
  await nothingPastTheEdge(app, "the dashboard");
  await evalOn(app, "deletePopup", "viewTabs.currentIndex = 1, true");
  await nothingPastTheEdge(app, "the names");
  await evalOn(app, "deletePopup", "viewTabs.currentIndex = 0, true");
});

test("narrow width: a failed fetch's error shows in full on its card", async (app) => {
  const error = "The node could not fetch the dataset: no provider answered within 30 seconds.";
  await evalOn(app, "deletePopup", `root.pending = [{ cid: "zDvZRwzkyuqanB5sug4Ai5dgXX7TFVGTYchDg3gpDCwzbNddg6JR",
                                                    status: "error", error: "${error}" }], true`);

  try {
    await app.waitFor(async () => {
      const shown = await evalOn(app, "deletePopup", `(function () {
        function walk(it) {
          if (!it || !it.visible) {
            return false;
          }

          if (it.text === "${error}" && it.truncated === false && it.width > 0) {
            return true;
          }

          for (var i = 0; i < it.children.length; i++) {
            if (walk(it.children[i])) {
              return true;
            }
          }

          return false;
        }

        return walk(manifestList);
      })()`);

      if (shown !== true) {
        throw new Error("the error is cut short or missing");
      }
    }, { timeout: 5000, interval: 250, description: "the error in full" });
  } finally {
    await evalOn(app, "deletePopup", "root.pending = [], true");
  }
});

test("narrow width: the dialogs fit a phone", async (app) => {
  for (const [objectName, open, close] of [
    ["settingsPopup", "open()", "close()"],
    ["debugPopup", "open()", "close()"],
    ["debugButton", "natDrawer.open()", "natDrawer.close()"],
    ["deletePopup", "deletePopup.cid = root.manifests[0].cid, deletePopup.filename = root.manifests[0].filename,"
                    + " deletePopup.filePath = '/home/someone/Downloads/' + root.manifests[0].filename, deletePopup.open()",
                    "deletePopup.close()"],
    ["deletePopup", "overwritePopup.filename = root.manifests[0].filename, overwritePopup.open()", "overwritePopup.close()"],
    ["nameTargetPopup", "openForNew('')", "close()"],
    ["errorToast", "show('Error', 'The node could not start: its listen port is already in use on this machine.')", "hide()"],
  ]) {
    await evalOn(app, objectName, `${open}, true`);
    await nothingPastTheEdge(app, `${objectName}: ${open}`);
    await evalOn(app, objectName, `${close}, true`);
  }
});

test("narrow width: widened again, the manifests are a table", async (app) => {
  await setWidth(app, 0);
  await until(app, "deletePopup", "!manifestList.showingCards", "the manifests as a table", 5000);
  await nothingPastTheEdge(app, "the dashboard");
});

run();
