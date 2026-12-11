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
  } catch (e) {
  }

  root.classList.add("thub-student-shell");

  var direction = "";
  try {
    direction = sessionStorage.getItem(DIRECTION_KEY) || "";
    sessionStorage.removeItem(DIRECTION_KEY);
  } catch (e) {
    direction = "";
  }

  if (!direction) return;
  root.dataset.navDirection = direction;

  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  var enterClass = "thub-enter-" + direction;
  root.classList.add(enterClass);

  var cleaned = false;
  var cleanup = function () {
    if (cleaned) return;
    cleaned = true;
    root.classList.remove(
      "thub-enter-forward",
      "thub-enter-backward",
      "thub-enter-fade",
    );
    document.removeEventListener("animationend", onAnimationEnd);
  };

  var onAnimationEnd = function (event) {
    if (
      event &&
      typeof event.animationName === "string" &&
      event.animationName.indexOf("thub-") === 0 &&
      event.target &&
      event.target.parentElement === document.body
    ) {
      cleanup();
    }
  };

  document.addEventListener("animationend", onAnimationEnd);
  window.setTimeout(cleanup, 240);
})();
