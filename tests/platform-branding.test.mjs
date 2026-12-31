import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function stripPlatformNameSpans(html) {
  return html.replace(/<span\b[^>]*\bdata-platform-name\b[^>]*>[\s\S]*?<\/span>/gi, "");
}

function createStorageMock(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    _map: map,
  };
}

function createCachesMock(initialEntries = {}) {
  const buckets = new Map();
  if (Object.keys(initialEntries).length > 0) {
    buckets.set("thub-platform-config-v1", new Map(Object.entries(initialEntries)));
  }
  return {
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const store = buckets.get(name);
      return {
        async put(req, res) {
          store.set(req, res);
        },
        async match(req) {
          return store.get(req) || null;
        },
      };
    },
    _buckets: buckets,
  };
}

test("all HTML pages bind platform branding dynamically without un-bound static T-HUB or HSMS text", async () => {
  const htmlFiles = [
    path.join(projectRoot, "index.html"),
    ...(await readdir(path.join(projectRoot, "html")))
      .filter((name) => name.endsWith(".html"))
      .sort()
      .map((name) => path.join(projectRoot, "html", name)),
  ];

  const forbiddenVisibleTextRe = /\b(?:High School Management System|HSMS|HSMH|T-HUB|THUB)\b/i;

  for (const filePath of htmlFiles) {
    const html = await readFile(filePath, "utf8");
    const rel = path.relative(projectRoot, filePath);

    assert.match(
      html,
      /<title\b[^>]*\bdata-platform-title="[^"]*\{platform\}[^"]*"[^>]*>[^<]+<\/title>/i,
      `${rel} <title> should define data-platform-title containing {platform}`,
    );

    const strippedHtml = stripPlatformNameSpans(html);
    assert.doesNotMatch(
      strippedHtml,
      forbiddenVisibleTextRe,
      `${rel} should not contain un-bound static T-HUB/HSMS/High School Management System text outside [data-platform-name] spans`,
    );
  }
});

test("utils runtime config dynamically updates [data-platform-name], document.title, and app-title meta", async () => {
  const utilsSource = await readFile(path.join(projectRoot, "js", "utils.js"), "utf8");
  const marker = "  const DEFAULT_PLATFORM_CONFIG = Object.freeze({";
  const blockStart = utilsSource.lastIndexOf("(() => {", utilsSource.indexOf(marker));
  assert.ok(blockStart !== -1, "Expected platform runtime config IIFE in js/utils.js");
  const blockSource = utilsSource.slice(blockStart);

  const nameEls = [{ textContent: "T-HUB Platform" }, { textContent: "T-HUB Platform" }];
  const titleAttrs = { "data-platform-title": "Dashboard | {platform}" };
  const titleEl = {
    getAttribute: (name) => titleAttrs[name] ?? null,
    setAttribute: (name, val) => {
      titleAttrs[name] = val;
    },
    textContent: "Dashboard",
  };
  const metaAttrs = { name: "apple-mobile-web-app-title", content: "Student Portal" };
  const metaEl = {
    getAttribute: (name) => metaAttrs[name] ?? null,
    setAttribute: (name, val) => {
      metaAttrs[name] = val;
    },
  };

  let configuredPlatformName = "Horizon Academy $1";
  const localStorage = createStorageMock();
  const caches = createCachesMock();
  const listeners = new Map();

  const ctx = {
    Response: class MockResponse {
      constructor(body) {
        this._body = body;
      }
      async json() {
        return JSON.parse(this._body);
      }
    },
    document: {
      title: "Dashboard",
      addEventListener(type, fn) {
        listeners.set(type, [...(listeners.get(type) || []), fn]);
      },
      querySelector(selector) {
        if (selector === "title") return titleEl;
        if (selector === 'meta[name="apple-mobile-web-app-title"]') return metaEl;
        return null;
      },
      querySelectorAll(selector) {
        return selector === "[data-platform-name]" ? nameEls : [];
      },
      getElementById() {
        return null;
      },
    },
    window: {
      localStorage,
      sessionStorage: createStorageMock(),
      caches,
      supabaseClient: {
        async rpc(fn) {
          assert.equal(fn, "get_platform_runtime_config");
          return { data: { platform_name: configuredPlatformName }, error: null };
        },
      },
    },
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(blockSource, ctx);

  await ctx.window.refreshPlatformRuntimeUi();

  assert.equal(nameEls[0].textContent, "Horizon Academy $1");
  assert.equal(nameEls[1].textContent, "Horizon Academy $1");
  assert.equal(ctx.document.title, "Dashboard | Horizon Academy $1");
  assert.equal(metaAttrs.content, "Horizon Academy $1");
  assert.equal(localStorage.getItem("thubPlatformName"), "Horizon Academy $1");

  configuredPlatformName = "Northstar Portal";
  await ctx.window.refreshPlatformRuntimeUi({ forceRefresh: true });

  assert.equal(nameEls[0].textContent, "Northstar Portal");
  assert.equal(ctx.document.title, "Dashboard | Northstar Portal");
  assert.equal(metaAttrs.content, "Northstar Portal");
  assert.equal(localStorage.getItem("thubPlatformName"), "Northstar Portal");

  // Cached platform name hydrates synchronously on subsequent loads before async RPC.
  nameEls.forEach((el) => {
    el.textContent = "T-HUB Platform";
  });
  ctx.document.title = "Dashboard";
  metaAttrs.content = "Student Portal";
  vm.runInContext(blockSource, ctx);

  assert.equal(nameEls[0].textContent, "Northstar Portal");
  assert.equal(ctx.document.title, "Dashboard | Northstar Portal");
  assert.equal(metaAttrs.content, "Northstar Portal");
});

test("nav-preload synchronously applies cached platform_name to document.title", async () => {
  const navPreloadSource = await readFile(path.join(projectRoot, "js", "nav-preload.js"), "utf8");
  const titleEl = {
    getAttribute: (name) => (name === "data-platform-title" ? "Settings | {platform}" : null),
  };
  const classList = { add() {}, remove() {} };

  const ctx = {
    localStorage: createStorageMock({ thubPlatformName: "Crescent Schools" }),
    sessionStorage: createStorageMock(),
    document: {
      title: "Settings",
      documentElement: { classList },
      querySelector: (selector) => (selector === "title[data-platform-title]" ? titleEl : null),
      addEventListener() {},
      removeEventListener() {},
    },
    window: {
      addEventListener() {},
      setTimeout() {},
    },
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(navPreloadSource, ctx);

  assert.equal(ctx.document.title, "Settings | Crescent Schools");
});

test("service-worker push handler falls back to cached platform_name instead of static T-HUB", async () => {
  const swSource = await readFile(path.join(projectRoot, "service-worker.js"), "utf8");
  const swListeners = new Map();
  const shown = [];

  const cachedResponse = {
    async json() {
      return { platform_name: "Summit Academy Portal" };
    },
  };

  const ctx = {
    caches: createCachesMock({ "/__platform-runtime-config.json": cachedResponse }),
    self: {
      location: { origin: "https://student.example.com" },
      addEventListener(type, fn) {
        swListeners.set(type, fn);
      },
      registration: {
        async showNotification(title, options) {
          shown.push({ title, options });
        },
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(swSource, ctx);

  const pushHandler = swListeners.get("push");
  assert.equal(typeof pushHandler, "function");

  let waitPromise;
  pushHandler({
    data: {
      json() {
        return { message: "Term report published." };
      },
    },
    waitUntil(p) {
      waitPromise = p;
    },
  });
  await waitPromise;

  assert.deepEqual(JSON.parse(JSON.stringify(shown)), [
    {
      title: "Summit Academy Portal",
      options: {
        body: "Term report published.",
        icon: "/icons/app-icon-192.png",
        badge: "/icons/app-icon-192.png",
        data: { url: "/html/notifications.html" },
      },
    },
  ]);
});
