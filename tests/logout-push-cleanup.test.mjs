import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("logout paths disable push notifications before signing out and clean up subscriptions", async () => {
  const [settingsHtml, settingsJs, utilsJs, loginJs, dashboardJs] = await Promise.all([
    readFile(path.join(projectRoot, "html", "settings.html"), "utf8"),
    readFile(path.join(projectRoot, "js", "settings.js"), "utf8"),
    readFile(path.join(projectRoot, "js", "utils.js"), "utf8"),
    readFile(path.join(projectRoot, "js", "login.js"), "utf8"),
    readFile(path.join(projectRoot, "js", "dashboard.js"), "utf8"),
  ]);

  assert.match(settingsHtml, /Push notifications on this device will be turned off/i);
  assert.match(settingsHtml, /before logging out (?:on|of) a shared device/i);
  assert.match(settingsJs, /before logging out/i);

  const clearIdx = settingsJs.indexOf("async function clearCurrentBrowserData()");
  const disableInClearIdx = settingsJs.indexOf("disablePushNotificationsForCurrentUser", clearIdx);
  const signOutInClearIdx = settingsJs.indexOf("auth.signOut", clearIdx);
  assert.ok(clearIdx !== -1 && disableInClearIdx !== -1 && signOutInClearIdx !== -1);
  assert.ok(
    disableInClearIdx < signOutInClearIdx,
    "clearCurrentBrowserData must disable push subscriptions before auth.signOut()",
  );

  // Forced sign-outs in login.js and dashboard.js must disable push notifications before signOut
  const loginSignOutContexts = [...loginJs.matchAll(/[\s\S]{0,160}auth\.signOut\(\)/g)];
  assert.equal(loginSignOutContexts.length, 6);
  for (const match of loginSignOutContexts) {
    assert.match(match[0], /disablePushNotificationsForCurrentUser/);
  }
  assert.match(
    dashboardJs,
    /disablePushNotificationsForCurrentUser[\s\S]{0,160}auth\.signOut\(\)/,
  );

  const raceFnMatch = utilsJs.match(/function racePushCleanupTimeout\(task, ms = 3500\) \{[\s\S]*?\r?\n\}/);
  const disableFnMatch = utilsJs.match(
    /window\.disablePushNotificationsForCurrentUser = async function \([\s\S]*?\r?\n\};/,
  );
  const forceLogoutMatch = utilsJs.match(/window\.forceLogout = async function \(\) \{[\s\S]*?\r?\n\};/);
  assert.ok(raceFnMatch && disableFnMatch && forceLogoutMatch, "Push cleanup helpers exist in js/utils.js");

  const callOrder = [];
  let deleteArgs = null;
  let unsubscribeCount = 0;

  const mockClient = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: "user-123" } } } };
      },
      async signOut() {
        callOrder.push("signOut");
        return { error: null };
      },
    },
    from(table) {
      assert.equal(table, "push_subscriptions");
      return {
        delete() {
          return {
            eq(col, val) {
              assert.equal(col, "user_id");
              assert.equal(val, "user-123");
              return {
                async in(inCol, vals) {
                  callOrder.push("deletePushRows");
                  deleteArgs = { inCol, vals };
                  return { error: null };
                },
              };
            },
          };
        },
      };
    },
  };

  const sandbox = {
    window: {
      supabaseClient: mockClient,
      clearAuthContext() {
        callOrder.push("clearAuthContext");
      },
      studentPageCache: {
        async clearAll() {
          callOrder.push("clearPageCache");
        },
      },
      location: {
        pathname: "/html/settings.html",
        replace(url) {
          callOrder.push(`replace:${url}`);
        },
      },
    },
    localStorage: { length: 0, key: () => null, removeItem() {} },
    navigator: {
      serviceWorker: {
        async getRegistrations() {
          return [
            {
              pushManager: {
                async getSubscription() {
                  return {
                    endpoint: "https://push.example.test/sub-1",
                    async unsubscribe() {
                      callOrder.push("unsubscribe");
                      unsubscribeCount += 1;
                      return true;
                    },
                  };
                },
              },
            },
          ];
        },
      },
    },
    isLoginPage: () => false,
    console: { warn() {} },
    setTimeout,
    clearTimeout,
    Promise,
    Set,
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${raceFnMatch[0]}\n${disableFnMatch[0]}\n${forceLogoutMatch[0]}`,
    sandbox,
  );

  await sandbox.window.forceLogout();

  assert.equal(deleteArgs?.inCol, "endpoint");
  assert.deepEqual(Array.from(deleteArgs?.vals || []), ["https://push.example.test/sub-1"]);
  assert.equal(unsubscribeCount, 1);
  assert.deepEqual(callOrder, [
    "deletePushRows",
    "unsubscribe",
    "clearAuthContext",
    "clearPageCache",
    "signOut",
    "replace:/index.html",
  ]);

  // Verify database cleanup errors still unsubscribe locally and finish forceLogout
  const failOrder = [];
  sandbox.window.clearAuthContext = () => failOrder.push("clearAuthContext");
  sandbox.window.studentPageCache = { async clearAll() { failOrder.push("clearPageCache"); } };
  sandbox.window.location.replace = (url) => failOrder.push(`replace:${url}`);
  sandbox.window.supabaseClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-999" } } };
      },
      async signOut() {
        failOrder.push("signOut");
        return { error: null };
      },
    },
    from() {
      return {
        delete() {
          return {
            eq() {
              return {
                async in() {
                  failOrder.push("deleteAttempted");
                  return { error: new Error("RLS or network failure") };
                },
              };
            },
          };
        },
      };
    },
  };
  sandbox.navigator.serviceWorker = {
    async getRegistrations() {
      return [];
    },
    async getRegistration(scope) {
      assert.equal(scope, "/service-worker.js");
      return {
        pushManager: {
          async getSubscription() {
            return {
              endpoint: "https://push.example.test/sub-fallback",
              async unsubscribe() {
                failOrder.push("unsubscribe");
                return true;
              },
            };
          },
        },
      };
    },
  };

  await sandbox.window.forceLogout();
  assert.deepEqual(failOrder, [
    "deleteAttempted",
    "unsubscribe",
    "clearAuthContext",
    "clearPageCache",
    "signOut",
    "replace:/index.html",
  ]);

  // Verify settings.js clearCurrentBrowserData turns off push before signOut and unregister
  const clearFnMatch = settingsJs.match(/async function clearCurrentBrowserData\(\) \{[\s\S]*?\r?\n\}/);
  assert.ok(clearFnMatch, "clearCurrentBrowserData exists in js/settings.js");
  const settingsOrder = [];
  const dialogEl = { dataset: {} };
  const confirmEl = { disabled: false, textContent: "Log Out" };
  const cancelEl = { disabled: false };
  const settingsSandbox = {
    document: {
      cookie: "",
      getElementById(id) {
        if (id === "clearDataDialog") return dialogEl;
        if (id === "confirmClearDataBtn") return confirmEl;
        if (id === "cancelClearDataBtn") return cancelEl;
        return null;
      },
    },
    window: {
      supabaseClient: {
        auth: {
          async signOut(opts) {
            settingsOrder.push(`signOut:${opts?.scope || ""}`);
            return { error: null };
          },
        },
      },
      async disablePushNotificationsForCurrentUser() {
        settingsOrder.push("disablePush");
      },
      clearAuthContext() {
        settingsOrder.push("clearAuthContext");
      },
      studentPageCache: {
        async clearAll() {
          settingsOrder.push("clearPageCache");
        },
      },
      localStorage: { clear() { settingsOrder.push("localStorage.clear"); } },
      sessionStorage: { clear() { settingsOrder.push("sessionStorage.clear"); } },
      caches: {
        async keys() { return ["v1"]; },
        async delete(name) { settingsOrder.push(`caches.delete:${name}`); return true; },
      },
      location: {
        replace(url) { settingsOrder.push(`replace:${url}`); },
      },
    },
    navigator: {
      serviceWorker: {
        async getRegistrations() {
          return [{ async unregister() { settingsOrder.push("sw.unregister"); return true; } }];
        },
      },
    },
    console: { warn() {} },
    Promise,
  };
  vm.createContext(settingsSandbox);
  vm.runInContext(`${clearFnMatch[0]}\nglobalThis.clearCurrentBrowserData = clearCurrentBrowserData;`, settingsSandbox);
  await settingsSandbox.clearCurrentBrowserData();

  assert.deepEqual(settingsOrder, [
    "disablePush",
    "clearAuthContext",
    "clearPageCache",
    "signOut:local",
    "localStorage.clear",
    "sessionStorage.clear",
    "caches.delete:v1",
    "sw.unregister",
    "replace:/index.html",
  ]);
});
