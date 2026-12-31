(function () {
  var root = document.documentElement;
  var THEME_KEY = "tHubTheme";
  var LEGACY_THEME_KEY = "tHubDashboardTheme";
  var DIRECTION_KEY = "thubNavDirection";

  try {
    var savedTheme =
      localStorage.getItem(THEME_KEY) ||
      localStorage.getItem(LEGACY_THEME_KEY) ||
      "light";
    if (savedTheme === "dark") {
      root.classList.add("app-dark");
    }
    var cachedPlatformName = String(
      localStorage.getItem("thubPlatformName") || "",
    ).trim();
    if (cachedPlatformName) {
      var titleEl = document.querySelector("title[data-platform-title]");
      var titleTpl = titleEl && titleEl.getAttribute("data-platform-title");
      if (titleTpl) {
        document.title = titleTpl.replace(/\{platform\}/g, function () {
          return cachedPlatformName;
        });
      }
    }
  } catch (e) {
    // Ignore storage access errors.
  }

  root.classList.add("thub-student-shell");

  var hasDirection = false;
  try {
    hasDirection = Boolean(sessionStorage.getItem(DIRECTION_KEY));
    sessionStorage.removeItem(DIRECTION_KEY);
  } catch (e) {
    hasDirection = false;
  }

  var reducedMotion = Boolean(
    window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  function silenceTransitionPromises(viewTransition) {
    if (!viewTransition || typeof viewTransition !== "object") return;
    ["ready", "finished", "updateCallbackDone"].forEach(function (prop) {
      var promise = viewTransition[prop];
      if (promise && typeof promise.catch === "function") {
        promise.catch(function () {});
      }
    });
  }

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    if (
      reason &&
      reason.name === "InvalidStateError" &&
      typeof reason.message === "string" &&
      reason.message.toLowerCase().indexOf("transition") !== -1
    ) {
      event.preventDefault();
    }
  });

  window.addEventListener("pageswap", function (event) {
    silenceTransitionPromises(event && event.viewTransition);
  });

  var cleaned = false;
  function cleanupFadeClass() {
    if (cleaned) return;
    cleaned = true;
    root.classList.remove("thub-enter-fade");
    document.removeEventListener("animationend", onFadeEnd);
  }

  function onFadeEnd(event) {
    if (
      event &&
      event.animationName === "thub-fade-in" &&
      event.target &&
      event.target.parentElement === document.body
    ) {
      cleanupFadeClass();
    }
  }

  function startFallbackFade() {
    if (reducedMotion) return;
    cleaned = false;
    root.classList.add("thub-enter-fade");
    document.addEventListener("animationend", onFadeEnd);
    window.setTimeout(cleanupFadeClass, 280);
  }

  if ("onpagereveal" in window) {
    window.addEventListener("pagereveal", function (event) {
      if (event && event.viewTransition) {
        silenceTransitionPromises(event.viewTransition);
        return;
      }
      if (hasDirection) {
        startFallbackFade();
      }
    });
  } else if (hasDirection) {
    startFallbackFade();
  }
})();
