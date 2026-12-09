// Started on a config from an older build, the Storage Module refreshes it:
// the legacy bootstrap list gives way to the default network, Mix is enabled,
// the retired keys are dropped and the config is stamped with the current
// version. The config and the data move from ~/.logos_storage to the module's
// folder. Restarting the node leaves the refreshed config as it was. Run with
// `nix run .#ui-tests`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

const userDir = process.env.BASECAMP_TEST_USER_DIR;

if (!userDir) {
  throw new Error("BASECAMP_TEST_USER_DIR is not set: run this file with `nix run .#ui-tests`");
}

// A HOME of its own, so the module leaves the real ~/.logos_storage alone.
process.env.HOME = join(userDir, "home");
const legacyDir = join(process.env.HOME, ".logos_storage");
const legacyConfig = join(legacyDir, "config.json");
const legacyData = join(legacyDir, "data");

// The host gives the module the first folder it finds under
// module_data/storage_module: creating "test" fixes the path.
const moduleDir = join(userDir, "module_data", "storage_module", "test");
const configFile = join(moduleDir, "config.json");
mkdirSync(moduleDir, { recursive: true });

// The marker shows the data were moved, not created again.
const MARKER = "storage-ui-config-marker";
mkdirSync(legacyData, { recursive: true });
writeFileSync(join(legacyData, MARKER), "moved by the module\n");

// No "network", a legacy "bootstrap-node".
writeFileSync(legacyConfig, JSON.stringify({
  "data-dir": legacyData,
  "log-level": "DEBUG",
  "listen-port": 8500,
  "disc-port": 8090,
  "nat": "none",
  "bootstrap-node": [
    "spr:CiUIAhIhA-VlcoiRm02KyIzrcTP-ljFpzTljfBRRKTIvhMIwqBqWEgIDARpJCicAJQgCEiED5WVyiJGbTYrIjOtxM_6WMWnNOWN8FFEpMi-EwjCoGpYQs8n8wQYaCwoJBHTKubmRAnU6GgsKCQR0yrm5kQJ1OipHMEUCIQDwUNsfReB4ty7JFS5WVQ6n1fcko89qVAOfQEHixa03rgIgan2-uFNDT-r4s9TOkLe9YBkCbsRWYCHGGVJ25rLj0QE",
    "spr:CiUIAhIhApIj9p6zJDRbw2NoCo-tj98Y760YbppRiEpGIE1yGaMzEgIDARpJCicAJQgCEiECkiP2nrMkNFvDY2gKj62P3xjvrRhumlGISkYgTXIZozMQvcz8wQYaCwoJBAWhF3WRAnVEGgsKCQQFoRd1kQJ1RCpGMEQCIFZB84O_nzPNuViqEGRL1vJTjHBJ-i5ZDgFL5XZxm4HAAiB8rbLHkUdFfWdiOmlencYVn0noSMRHzn4lJYoShuVzlw",
    "spr:CiUIAhIhApqRgeWRPSXocTS9RFkQmwTZRG-Cdt7UR2N7POoz606ZEgIDARpJCicAJQgCEiECmpGB5ZE9JehxNL1EWRCbBNlEb4J23tRHY3s86jPrTpkQj8_8wQYaCwoJBAXfEfiRAnVOGgsKCQQF3xH4kQJ1TipGMEQCIGWJMsF57N1iIEQgTH7IrVOgEgv0J2P2v3jvQr5Cjy-RAiAy4aiZ8QtyDvCfl_K_w6SyZ9csFGkRNTpirq_M_QNgKw",
  ],
}, null, 2));

function readConfig() {
  return JSON.parse(readFileSync(configFile, "utf8"));
}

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

// The onboarding setting is shared by every run of the standalone app. When an
// earlier run left it completed, Main opens the dashboard itself.
async function openDashboard(app) {
  await until(app, "storageRoot", "!!d.backend && !!d.backend.defaultConfigJson", "the backend");
  await evalOn(app, "storageRoot",
    "settings.onboardingCompleted || stackView.replace(null, storageComponent, StackView.Immediate), true");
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

test("config refresh: the node runs on the refreshed config", async (app) => {
  await openDashboard(app);
  await until(app, "storageRoot", "d.backend.status === StorageBackend.Running", "the node running");
});

test("config refresh: the default network replaces the legacy bootstrap nodes, the config is versioned", async () => {
  const cfg = readConfig();
  expectEqual(cfg["bootstrap-node"], undefined, "bootstrap-node");
  expectEqual(cfg.network, "logos.test", "network");
  expectEqual(cfg["config-version"], 6, "config-version");
});

test("config refresh: the AutoNAT interval is filled in, the obsolete keys are dropped", async () => {
  const cfg = readConfig();
  expectEqual(cfg["nat-schedule-interval"], "60s", "nat-schedule-interval");
  // The node only accepts "auto" or "extip:<IP>": it runs on its own default.
  expectEqual(cfg.nat, undefined, "nat");
  // Discovery moved to the libp2p DHT: there is no UDP port left.
  expectEqual(cfg["disc-port"], undefined, "disc-port");
});

test("config refresh: Mix is enabled, with no relay in the file", async () => {
  const cfg = readConfig();
  expectEqual(cfg["mix-enabled"], true, "mix-enabled");
  expectEqual(cfg["dht-mix-proxy"], undefined, "dht-mix-proxy");
  expectEqual(cfg["mix-pool-json"], undefined, "mix-pool-json");
});

test("config refresh: the values come from the file", async () => {
  // It differs from the default.
  expectEqual(readConfig()["log-level"], "DEBUG", "log-level");
});

test("config refresh: the config, the data and the log move to the module's folder", async () => {
  const cfg = readConfig();
  expectEqual(existsSync(legacyConfig), false, "the old config is still there");
  expectEqual(cfg["data-dir"], join(moduleDir, "data"), "data-dir");
  expectEqual(existsSync(join(moduleDir, "data", MARKER)), true, "the marker reached the new data-dir");
  expectEqual(existsSync(legacyData), false, "the old data-dir is still there");
  expectEqual(cfg["log-file"], join(moduleDir, "storage.log"), "log-file");
  expectEqual(cfg["log-format"], "none", "log-format");
});

test("config refresh: restarting the node leaves the refreshed config as it was", async (app) => {
  const before = readFileSync(configFile, "utf8");
  await restartNode(app);
  expectEqual(readFileSync(configFile, "utf8"), before, "config.json after the restart");
});

run();
