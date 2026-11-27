const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const currentName = "kazuasobi-v4";
const oldName = "kazuasobi-v3";
const otherName = "kakikata-v1";

function loadWorker() {
  const origin = "https://apps.test";
  const appUrl = origin + "/this/index.html";
  const otherUrl = origin + "/other/index.html";
  const storage = new Map([
    [otherName, new Map([[otherUrl, "other shell"], [appUrl, "foreign cached response"]])],
    [oldName, new Map([[appUrl, "old shell"]])],
  ]);
  const handlers = new Map();
  const caches = {
    keys: async () => [...storage.keys()],
    delete: async (name) => storage.delete(name),
    open: async (name) => {
      if (!storage.has(name)) storage.set(name, new Map());
      return { addAll: async () => storage.get(name).set(appUrl, "current shell") };
    },
    match: async (request, { cacheName } = {}) => {
      const url = typeof request === "string" ? new URL(request, appUrl).href : request.url;
      const names = cacheName ? [cacheName] : [...storage.keys()];
      return names.map((name) => storage.get(name)?.get(url)).find((value) => value !== undefined);
    },
  };
  const self = {
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (type, handler) => { handlers.set(type, handler); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8"), {
    self, caches, console, fetch: async () => { throw new Error("offline"); },
  });
  function dispatch(type, details = {}) {
    let complete;
    handlers.get(type)({ ...details, waitUntil: (p) => { complete = p; }, respondWith: (p) => { complete = p; } });
    return complete;
  }
  return { caches, dispatch, appUrl, otherUrl };
}

test("R4-05: updating the worker preserves another app's offline shell", async () => {
  const { caches, dispatch, appUrl, otherUrl } = loadWorker();
  await dispatch("install");
  await dispatch("activate");
  assert.deepEqual((await caches.keys()).sort(), [currentName, otherName].sort());
  assert.equal(await caches.match(otherUrl, { cacheName: otherName }), "other shell");
  assert.equal(await dispatch("fetch", { request: { method: "GET", mode: "navigate", url: appUrl, destination: "document" } }), "current shell");
});

test("R4-05: offline lookup and fallback use only this app's cache", async () => {
  const { dispatch, appUrl } = loadWorker();
  await dispatch("install");
  for (const url of [appUrl, new URL("./unavailable", appUrl).href]) {
    assert.equal(await dispatch("fetch", { request: { method: "GET", mode: "navigate", url, destination: "document" } }), "current shell");
  }
});
