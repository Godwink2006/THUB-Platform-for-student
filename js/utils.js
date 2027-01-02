const THUB_THEME_STORAGE_KEY = "tHubTheme";

function applySavedAppTheme() {
  const savedTheme =
    localStorage.getItem(THUB_THEME_STORAGE_KEY) ||
    localStorage.getItem("tHubDashboardTheme") ||
    "light";
  const isDark = savedTheme === "dark";
  document.documentElement.classList.toggle("app-dark", isDark);
  document.body.classList.toggle("app-dark", isDark);

  const toggle = document.getElementById("appThemeToggle");
  if (toggle) {
    toggle.classList.add("app-theme-toggle");
  }

  const updateToggle = (dark) => {
    const label = dark ? "Switch to light mode" : "Switch to dark mode";
    toggle.classList.toggle("is-dark", dark);
    toggle.setAttribute("aria-checked", String(dark));
    toggle.setAttribute("aria-pressed", String(dark));
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  };

  if (toggle) updateToggle(isDark);
  window.setAppTheme = (theme) => {
    const dark = theme === true || theme === "dark";
    localStorage.setItem(THUB_THEME_STORAGE_KEY, dark ? "dark" : "light");
    document.documentElement.classList.toggle("app-dark", dark);
    document.body.classList.toggle("app-dark", dark);
    document.querySelectorAll(".app-theme-toggle").forEach((themeToggle) => {
      themeToggle.classList.toggle("is-dark", dark);
      themeToggle.setAttribute("aria-checked", String(dark));
      themeToggle.setAttribute("aria-pressed", String(dark));
      const label = dark ? "Switch to light mode" : "Switch to dark mode";
      themeToggle.setAttribute("aria-label", label);
      themeToggle.title = label;
    });
  };
  if (toggle && !toggle.dataset.themeBound) {
    toggle.dataset.themeBound = "true";
    toggle.addEventListener("click", () => {
      const dark = !document.body.classList.contains("app-dark");
      window.setAppTheme(dark);
    });
  }
}

window.applySavedAppTheme = applySavedAppTheme;

function ensureAppThemeStylesheet() {
  if (
    document.querySelector('link[data-app-theme="true"]') ||
    document.querySelector('link[href="/css/app-theme.css"]')
  ) return;
  const themeStylesheet = document.createElement("link");
  themeStylesheet.rel = "stylesheet";
  themeStylesheet.href = "/css/app-theme.css";
  themeStylesheet.dataset.appTheme = "true";
  document.head.append(themeStylesheet);
}

if (isLoginPage()) {
  document.documentElement.classList.remove("app-dark");
  document.body.classList.remove("app-dark");
  document.querySelectorAll(".app-theme-toggle").forEach((toggle) => {
    toggle.remove();
  });
} else {
  ensureAppThemeStylesheet();
  applySavedAppTheme();
}

window.formatSchoolMoney = function (amount, currencyCode) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) return "—";

  const normalizedCode = String(currencyCode || "").trim().toUpperCase();
  const currencyLabel =
    normalizedCode === "LRD" || normalizedCode === "LD"
      ? "LD"
      : normalizedCode === "USD"
        ? "USD"
        : "Currency not set";
  const formattedAmount = numericAmount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return `${currencyLabel} ${formattedAmount}`;
};

window.DEFAULT_PROFILE_AVATAR =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128' width='128' height='128'><circle cx='64' cy='64' r='64' fill='%23E4E6EB'/><circle cx='64' cy='46' r='22' fill='%23B0B3B8'/><path d='M24 112c0-22 18-40 40-40s40 18 40 40' fill='%23B0B3B8'/></svg>";

function isLoginPage() {
  const path = window.location.pathname.toLowerCase();
  return (
    path.endsWith("/index.html") ||
    path.endsWith("index.html") ||
    path === "/" ||
    path === "" ||
    path.endsWith("/login.html")
  );
}

function isLegalPage() {
  const path = window.location.pathname.toLowerCase();
  return path.endsWith("/legal.html") || path.endsWith("legal.html");
}

function isPublicPage() {
  return isLoginPage() || isLegalPage();
}

let bodyScrollLockedByModal = false;
let bodyOverflowBeforeModalLock = "";

const MODAL_CONTAINER_SELECTOR =
  '[class*="modal"], [class*="Modal"], [id*="modal"], [id*="Modal"], [role="dialog"], dialog[open]';

function hasVisibleModal() {
  if (!document.body) return false;

  if (
    document.body.classList.contains("modal-open") ||
    document.body.classList.contains("settings-modal-open")
  ) {
    return true;
  }

  return Array.from(
    document.body.querySelectorAll(MODAL_CONTAINER_SELECTOR),
  ).some((modal) => {
    if (modal === document.body || modal.hidden) return false;
    if (modal.getAttribute("aria-hidden") === "true") return false;

    const isDialogElement =
      modal.tagName?.toLowerCase() === "dialog" ||
      modal.getAttribute("role") === "dialog";
    let element = modal;
    let position = "";
    while (element && element !== document.body) {
      const style = window.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
      if (element === modal) position = style.position;
      element = element.parentElement;
    }

    return isDialogElement || position === "fixed";
  });
}

function syncBodyScrollLock(forceLock = false) {
  if (!document.body) return;

  const shouldLock = forceLock || hasVisibleModal();
  if (shouldLock) {
    if (!bodyScrollLockedByModal) {
      bodyOverflowBeforeModalLock =
        document.body.style.overflow === "hidden"
          ? ""
          : document.body.style.overflow;
      bodyScrollLockedByModal = true;
    }
    document.body.style.overflow = "hidden";
    return;
  }

  if (bodyScrollLockedByModal) {
    document.body.style.overflow = bodyOverflowBeforeModalLock;
    bodyOverflowBeforeModalLock = "";
    bodyScrollLockedByModal = false;
  }
}

function lockBodyScroll() {
  syncBodyScrollLock(true);
}

function unLockBodyScroll() {
  syncBodyScrollLock();
}

function observeModalScrollState() {
  if (!document.body || typeof MutationObserver === "undefined") return;

  const observer = new MutationObserver(() => syncBodyScrollLock());
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["aria-hidden", "class", "hidden", "open", "style"],
    childList: true,
    subtree: true,
  });
  syncBodyScrollLock();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", observeModalScrollState, {
    once: true,
  });
} else {
  observeModalScrollState();
}

function showToast(message, type = "success", duration = 5000) {
  let container = document.getElementById("toastContainer");

  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }

  const messageText = String(message);
  const existingToast = Array.from(container.children).find(
    (item) =>
      item.classList.contains(`toast-${type}`) &&
      item.textContent === messageText,
  );

  if (existingToast) {
    clearTimeout(existingToast.dismissTimer);
    existingToast.classList.add("show");
    existingToast.dismissTimer = setTimeout(() => {
      existingToast.classList.remove("show");
      existingToast.addEventListener("transitionend", () => existingToast.remove(), {
        once: true,
      });
    }, duration);
    return existingToast;
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = messageText;

  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("show");
  });

  toast.dismissTimer = setTimeout(() => {
    toast.classList.remove("show");
    toast.addEventListener("transitionend", () => toast.remove(), { once: true });
  }, duration);

  return toast;
}

function getSupabaseErrorMessage(error, fallback = "The request could not be completed. Please try again.") {
  const message = typeof error === "string" ? error : error?.message;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : fallback;
}

window.getSupabaseErrorMessage = getSupabaseErrorMessage;

let _authContextPromise = null;

window.getAuthContext = function (forceRefresh = false) {
  if (forceRefresh) {
    window.clearSupabaseReadCache?.();
  }
  if (!forceRefresh && _authContextPromise) {
    return _authContextPromise;
  }

  const contextPromise = (async () => {
    if (!window.supabaseClient) return null;

    try {
      const {
        data: { session },
        error: sessionError,
      } = await window.supabaseClient.auth.getSession();

      if (sessionError) {
        return { user: null, profile: null, authError: sessionError };
      }
      if (!session?.user) return { user: null, profile: null, authError: null };

      const {
        data: { user },
        error: userError,
      } = await window.supabaseClient.auth.getUser();

      if (userError) {
        return { user: session.user, profile: null, authError: userError };
      }
      if (!user) return { user: null, profile: null, authError: null };

      const { data: profile, error: profileError } = await window.supabaseClient
        .from("profiles")
        .select("id, full_name, photo_url, role, status, school_id")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        console.warn("Could not load user profile:", profileError);
        return { user, profile: null, profileError };
      }

      return { user, profile: profile || null, profileError: null };
    } catch (err) {
      console.error("Error retrieving auth context:", err);
      return { user: null, profile: null, authError: err };
    }
  })();

  _authContextPromise = contextPromise;
  void contextPromise.then((context) => {
    if (
      (context?.authError || context?.profileError) &&
      _authContextPromise === contextPromise
    ) {
      _authContextPromise = null;
    }
  });

  return contextPromise;
};

window.clearAuthContext = function () {
  _authContextPromise = null;
};

window.loadTransferredStudentIdentitySnapshots = async function (studentIds) {
  const ids = [...new Set((studentIds || []).filter(Boolean))];
  if (ids.length === 0) return new Map();

  const client = window.supabaseClient;
  const authContext = await window.getAuthContext();
  const schoolId = authContext?.profile?.school_id;
  if (!client || !schoolId) return new Map();

  const { data, error } = await client
    .from("student_enrollments")
    .select(
      "student_id, student_name_snapshot, student_code_snapshot, student_photo_snapshot",
    )
    .eq("school_id", schoolId)
    .in("student_id", ids)
    .not("student_name_snapshot", "is", null);

  if (error) {
    console.error("Could not load transferred student identity snapshots:", error);
    return new Map();
  }

  const snapshots = new Map();
  (data || []).forEach((row) => {
    if (!snapshots.has(row.student_id)) snapshots.set(row.student_id, row);
  });
  return snapshots;
};

function racePushCleanupTimeout(task, ms = 3500) {
  let timerId;
  const timeout = new Promise((resolve) => {
    timerId = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([Promise.resolve(task), timeout]).finally(() =>
    clearTimeout(timerId),
  );
}

window.disablePushNotificationsForCurrentUser = async function (
  client = window.supabaseClient,
) {
  const summary = { removedCount: 0, unsubscribedCount: 0 };
  if (typeof navigator === "undefined" || !navigator.serviceWorker || !client) {
    return summary;
  }

  let userId = null;
  if (typeof client.auth?.getSession === "function") {
    try {
      const sessionRes = await racePushCleanupTimeout(client.auth.getSession());
      userId = sessionRes?.data?.session?.user?.id || null;
    } catch {
      userId = null;
    }
  }
  if (!userId && typeof client.auth?.getUser === "function") {
    try {
      const userRes = await racePushCleanupTimeout(client.auth.getUser());
      userId = userRes?.data?.user?.id || null;
    } catch {
      userId = null;
    }
  }
  if (!userId) {
    try {
      userId = (await racePushCleanupTimeout(window.getAuthContext?.()))?.user?.id || null;
    } catch {
      userId = null;
    }
  }

  let registrations = [];
  try {
    if (typeof navigator.serviceWorker.getRegistrations === "function") {
      registrations =
        (await racePushCleanupTimeout(navigator.serviceWorker.getRegistrations())) || [];
    }
    if (
      !registrations.length &&
      typeof navigator.serviceWorker.getRegistration === "function"
    ) {
      const single =
        (await racePushCleanupTimeout(
          navigator.serviceWorker.getRegistration("/service-worker.js"),
        )) ||
        (await racePushCleanupTimeout(navigator.serviceWorker.getRegistration()));
      if (single) registrations = [single];
    }
  } catch (error) {
    console.warn("Could not inspect service worker registrations on sign-out:", error);
    return summary;
  }

  const subscriptions = [];
  for (const registration of registrations) {
    if (!registration?.pushManager?.getSubscription) continue;
    try {
      const subscription = await racePushCleanupTimeout(
        registration.pushManager.getSubscription(),
      );
      if (subscription?.endpoint) {
        subscriptions.push(subscription);
      }
    } catch (error) {
      console.warn("Could not read push subscription on sign-out:", error);
    }
  }

  if (!subscriptions.length) return summary;

  const endpoints = [
    ...new Set(subscriptions.map((item) => item.endpoint).filter(Boolean)),
  ];
  if (userId && endpoints.length && typeof client.from === "function") {
    try {
      const deleteResult = await racePushCleanupTimeout(
        client
          .from("push_subscriptions")
          .delete()
          .eq("user_id", userId)
          .in("endpoint", endpoints),
      );
      if (deleteResult?.error) {
        console.warn("Could not remove push subscription from database on logout:", deleteResult.error);
      } else if (deleteResult) {
        summary.removedCount = endpoints.length;
      }
    } catch (dbError) {
      console.warn("Could not remove push subscription from database on logout:", dbError);
    }
  }

  for (const subscription of subscriptions) {
    try {
      if (typeof subscription.unsubscribe === "function") {
        const unsubscribed = await racePushCleanupTimeout(subscription.unsubscribe());
        if (unsubscribed) summary.unsubscribedCount += 1;
      }
    } catch (error) {
      console.warn("Could not clear browser push subscription on logout:", error);
    }
  }

  return summary;
};

window.clearDevicePushSubscription = window.disablePushNotificationsForCurrentUser;

window.forceLogout = async function () {
  if (window.supabaseClient) {
    try {
      await window.disablePushNotificationsForCurrentUser?.(window.supabaseClient);
    } catch (e) {
      console.warn("Push cleanup error ignored:", e);
    }
  }
  window.clearAuthContext?.();
  await window.studentPageCache?.clearAll();
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith("thubNotificationBadge:")) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage cleanup errors.
  }
  if (window.supabaseClient) {
    try {
      await window.supabaseClient.auth.signOut();
    } catch (e) {
      console.warn("SignOut error ignored:", e);
    }
  }

  if (!isLoginPage()) {
    window.location.replace("/index.html");
  }
};
async function checkPageAccess() {
  if (isPublicPage()) return true;

  if (!window.supabaseClient) {
    window.location.replace("/index.html?error=service_unavailable");
    return false;
  }

  const authCtx = await window.getAuthContext();
  const user = authCtx?.user;
  const profile = authCtx?.profile;

  if (authCtx?.authError || authCtx?.profileError) {
    console.warn("Keeping the current session while access checks are temporarily unavailable.");
    return true;
  }

  if (!user) {
    await window.forceLogout();
    return false;
  }

  const accountStatus = String(profile?.status || "").trim().toLowerCase();
  if (
    accountStatus !== "active" ||
    String(profile?.role || "").trim().toLowerCase() !== "student"
  ) {
    await window.forceLogout();
    return false;
  }

  return true;
}

document.addEventListener("DOMContentLoaded", async () => {
  ensureStudentBottomNavigation();

  document.addEventListener(
    "error",
    (event) => {
      const image = event.target;
      if (
        image instanceof HTMLImageElement &&
        image.matches(
          ".student-photo, .teacher-photo, .systemUser-photo, .app-person-avatar, #profileAvatar, .view-student-photo, .view-teacher-photo",
        ) &&
        image.src !== window.DEFAULT_PROFILE_AVATAR
      ) {
        image.src = window.DEFAULT_PROFILE_AVATAR;
      }
    },
    true,
  );
});

function getActiveStudentNavSection(urlOrPath = window.location.pathname) {
  const currentPage = getPageFileName(urlOrPath);
  if (
    [
      "my-attendance.html",
      "my-fees.html",
      "my-grades.html",
      "my-report-cards.html",
      "my-history.html",
      "my-timetable.html",
    ].includes(currentPage)
  ) {
    return "academics";
  }
  if (["my-profile.html", "school-information.html"].includes(currentPage)) {
    return "settings";
  }
  return currentPage.replace(".html", "");
}

function syncStudentBottomNavActiveLink(urlOrPath = window.location.pathname) {
  const nav = document.querySelector(".student-bottom-nav");
  if (!nav) return;
  const activeSection = getActiveStudentNavSection(urlOrPath);
  nav.querySelectorAll(".student-bottom-nav__link").forEach((link) => {
    const key = link.dataset.navSection || "";
    const isActive = key === activeSection;
    link.classList.toggle("is-active", isActive);
    if (isActive) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

let studentBottomNavOffset = 0;
let studentBottomNavSyncRaf = 0;
let studentBottomNavPendingReset = false;
let studentBottomNavListenersBound = false;

function syncStudentBottomNavViewport(options = {}) {
  const nav = document.querySelector(".student-bottom-nav");
  if (!nav) return;

  const isDockedMobile = Boolean(
    window.matchMedia?.(
      "(max-width: 720px), (orientation: landscape) and (max-height: 580px)",
    )?.matches,
  );

  if (!isDockedMobile || options.reset === true) {
    studentBottomNavOffset = 0;
    nav.style.transform = "";
    if (!isDockedMobile) return;
  }

  const vv = window.visualViewport;
  const activeEl = document.activeElement;
  const isKeyboardOpen = Boolean(
    activeEl &&
    /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName) &&
    vv &&
    window.innerHeight - vv.height > 100,
  );
  if (isKeyboardOpen) {
    if (studentBottomNavOffset !== 0) {
      studentBottomNavOffset = 0;
      nav.style.transform = "";
    }
    return;
  }

  const visibleBottom = vv
    ? vv.offsetTop + vv.height
    : document.documentElement.clientHeight || window.innerHeight;
  const navRect = nav.getBoundingClientRect();
  const naturalBottom = navRect.bottom - studentBottomNavOffset;
  const desiredOffset = Math.round(visibleBottom - naturalBottom);

  if (Math.abs(desiredOffset) <= 2) {
    if (studentBottomNavOffset !== 0) {
      studentBottomNavOffset = 0;
      nav.style.transform = "";
    }
    return;
  }

  studentBottomNavOffset = desiredOffset;
  nav.style.transform = `translate3d(0, ${desiredOffset}px, 0)`;
}

function bindStudentBottomNavViewportSync() {
  if (studentBottomNavListenersBound) return;
  studentBottomNavListenersBound = true;

  const scheduleSync = (reset = false) => {
    studentBottomNavPendingReset = studentBottomNavPendingReset || reset;
    if (studentBottomNavSyncRaf) return;
    const run = () => {
      const shouldReset = studentBottomNavPendingReset;
      studentBottomNavPendingReset = false;
      studentBottomNavSyncRaf = 0;
      syncStudentBottomNavViewport({ reset: shouldReset });
    };
    if (typeof window.requestAnimationFrame === "function") {
      studentBottomNavSyncRaf = window.requestAnimationFrame(run);
    } else {
      run();
    }
  };

  window.addEventListener("scroll", () => scheduleSync(false), { passive: true });
  window.addEventListener("resize", () => scheduleSync(true), { passive: true });
  window.addEventListener("orientationchange", () => {
    window.setTimeout(() => scheduleSync(true), 120);
  }, { passive: true });
  window.visualViewport?.addEventListener("scroll", () => scheduleSync(false), { passive: true });
  window.visualViewport?.addEventListener("resize", () => scheduleSync(true), { passive: true });
}

function ensureStudentBottomNavigation() {
  if (isPublicPage() || document.querySelector(".student-bottom-nav")) return;

  document.body.classList.add("student-app-page");

  const activeSection = getActiveStudentNavSection();

  const items = [
    ["dashboard", "Dashboard", "/html/dashboard.html", "fa-house"],
    ["academics", "Academics", "/html/academics.html", "fa-graduation-cap"],
    ["books", "Books", "/html/books.html", "fa-book-open"],
    ["notifications", "Notifications", "/html/notifications.html", "fa-bell"],
    ["settings", "Settings", "/html/settings.html", "fa-gear"],
  ];

  const nav = document.createElement("nav");
  nav.className = "student-bottom-nav";
  nav.setAttribute("aria-label", "Main navigation");
  nav.innerHTML = items
    .map(([key, label, href, icon]) => `
      <a class="student-bottom-nav__link${activeSection === key ? " is-active" : ""}"
         data-nav-section="${key}"
         href="${href}"${activeSection === key ? ' aria-current="page"' : ""}>
        <i class="fa-solid ${icon}" aria-hidden="true"></i>
        ${key === "notifications" ? '<span id="notificationBadge" class="student-bottom-nav__badge" hidden></span>' : ""}
        <span>${label}</span>
      </a>
    `)
    .join("");

  document.body.append(nav);
  bindStudentBottomNavViewportSync();
  syncStudentBottomNavViewport({ reset: true });
  const cachedSessionUserId = getCachedSessionUserId();
  if (cachedSessionUserId) {
    try {
      const cachedCount = localStorage.getItem(`thubNotificationBadge:${cachedSessionUserId}`);
      if (cachedCount !== null) setNotificationBadgeCount(Number(cachedCount));
    } catch {
      // Ignore storage errors.
    }
  }
}

function getCachedSessionUserId() {
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      try {
        const userId = JSON.parse(localStorage.getItem(key) || "null")?.user?.id;
        if (userId) return String(userId);
      } catch {
        // Ignore malformed auth token entries.
      }
    }
  } catch {
    // Ignore storage access errors.
  }
  return "";
}

window.getCachedSessionUserId = getCachedSessionUserId;

function setNotificationBadgeCount(count) {
  const badge = document.getElementById("notificationBadge");
  if (!badge) return;
  const numericCount = Number(count);
  if (!Number.isFinite(numericCount) || numericCount <= 0) {
    badge.textContent = "";
    badge.hidden = true;
    return;
  }
  badge.textContent = numericCount >= 100 ? "99+" : String(numericCount);
  badge.hidden = false;
}

const THUB_NAV_DIRECTION_KEY = "thubNavDirection";
const THUB_NAV_PAGE_ORDER = {
  "dashboard.html": 0,
  "academics.html": 1,
  "my-attendance.html": 1.5,
  "my-fees.html": 1.5,
  "my-grades.html": 1.5,
  "my-history.html": 1.5,
  "my-timetable.html": 1.5,
  "books.html": 2,
  "notifications.html": 3,
  "settings.html": 4,
  "my-profile.html": 4.5,
  "school-information.html": 4.5,
};

function getPageFileName(urlOrPath) {
  try {
    const parsed = new URL(urlOrPath, window.location.origin);
    return parsed.pathname.split("/").pop().toLowerCase();
  } catch {
    return "";
  }
}

function getNavigationDirection(fromUrl, toUrl) {
  const fromFile = getPageFileName(fromUrl);
  const toFile = getPageFileName(toUrl);
  const fromOrder = THUB_NAV_PAGE_ORDER[fromFile];
  const toOrder = THUB_NAV_PAGE_ORDER[toFile];
  if (typeof fromOrder === "number" && typeof toOrder === "number" && fromOrder !== toOrder) {
    return toOrder > fromOrder ? "forward" : "backward";
  }
  return "fade";
}

let thubNavProgressTimer = null;

function showNavProgressBar() {
  clearNavProgressBar();
  thubNavProgressTimer = window.setTimeout(() => {
    if (document.querySelector(".thub-nav-progress")) return;
    const bar = document.createElement("div");
    bar.className = "thub-nav-progress";
    bar.setAttribute("aria-hidden", "true");
    document.body.append(bar);
  }, 120);
}

function clearNavProgressBar() {
  if (thubNavProgressTimer) {
    window.clearTimeout(thubNavProgressTimer);
    thubNavProgressTimer = null;
  }
  document.querySelectorAll(".thub-nav-progress").forEach((bar) => bar.remove());
}

function initSmoothPageNavigation() {
  if (isLoginPage()) return;

  if (!document.documentElement.classList.contains("thub-student-shell")) {
    let hasDirection = false;
    try {
      hasDirection = Boolean(sessionStorage.getItem(THUB_NAV_DIRECTION_KEY));
      sessionStorage.removeItem(THUB_NAV_DIRECTION_KEY);
    } catch {
      hasDirection = false;
    }

    if (hasDirection) {
      document.documentElement.classList.add("thub-fallback-enter-fade");
      window.setTimeout(() => {
        document.documentElement.classList.remove("thub-fallback-enter-fade");
      }, 260);
    }
  }

  const prefetchedUrls = new Set();
  const prefetchHref = (rawHref) => {
    if (!rawHref) return;
    try {
      const target = new URL(rawHref, window.location.origin);
      if (target.origin !== window.location.origin) return;
      if (target.pathname === window.location.pathname) return;
      if (!target.pathname.toLowerCase().endsWith(".html")) return;
      if (prefetchedUrls.has(target.href)) return;
      prefetchedUrls.add(target.href);

      const link = document.createElement("link");
      link.rel = "prefetch";
      link.as = "document";
      link.href = target.href;
      document.head.append(link);
    } catch {
      // Ignore invalid URLs.
    }
  };
  const prefetchDocument = (anchor) => {
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (!anchor.href || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    prefetchHref(anchor.href);
  };

  const warmNavigationDocuments = () => {
    document
      .querySelectorAll('.student-bottom-nav a[href], .academic-link-row[href], .settings-link-row[href]')
      .forEach((anchor) => prefetchDocument(anchor));
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(warmNavigationDocuments, { timeout: 900 });
  } else {
    window.setTimeout(warmNavigationDocuments, 350);
  }

  ["pointerenter", "pointerdown", "touchstart", "focusin"].forEach((eventName) => {
    document.addEventListener(
      eventName,
      (event) => {
        const target = event.target;
        const anchor = target instanceof Element ? target.closest("a[href]") : null;
        if (anchor) prefetchDocument(anchor);
      },
      { passive: true },
    );
  });

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    const anchor = target instanceof Element ? target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

    let parsed;
    try {
      parsed = new URL(anchor.href, window.location.origin);
    } catch {
      return;
    }
    if (parsed.origin !== window.location.origin) return;
    if (parsed.pathname === window.location.pathname && parsed.hash) return;
    if (parsed.href === window.location.href) {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    try {
      sessionStorage.setItem(THUB_NAV_DIRECTION_KEY, "fade");
    } catch {
      // Ignore sessionStorage failures.
    }

    // Update the tapped nav tab immediately and let native browser navigation
    // begin right away with zero blocking delay so the current page never freezes.
    if (anchor.classList.contains("student-bottom-nav__link")) {
      syncStudentBottomNavActiveLink(parsed.href);
    }
    showNavProgressBar();
  });
}

initSmoothPageNavigation();
ensureStudentBottomNavigation();
initStudentNotificationBadge();

let studentNotificationBadgeChannel = null;
let notificationBadgeRefreshTimer = null;

async function initStudentNotificationBadge() {
  if (isPublicPage()) return;
  const authContext = await window.getAuthContext();
  const user = authContext?.user;
  if (!user || !window.supabaseClient) return;
  if (String(authContext.profile?.role || "").trim().toLowerCase() !== "student") return;

  await refreshStudentNotificationBadge(user.id);
  if (studentNotificationBadgeChannel) return;

  studentNotificationBadgeChannel = window.supabaseClient
    .channel(`student-notification-badge:${user.id}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${user.id}`,
      },
      scheduleStudentNotificationBadgeRefresh,
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${user.id}`,
      },
      scheduleStudentNotificationBadgeRefresh,
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        scheduleStudentNotificationBadgeRefresh();
      }
    });
}

function scheduleStudentNotificationBadgeRefresh() {
  clearTimeout(notificationBadgeRefreshTimer);
  notificationBadgeRefreshTimer = setTimeout(() => {
    void refreshStudentNotificationBadge();
  }, 150);
}

async function refreshStudentNotificationBadge(userId = null) {
  const badge = document.getElementById("notificationBadge");
  const client = window.supabaseClient;
  if (!badge || !client) return;

  if (!userId) {
    userId = (await window.getAuthContext())?.user?.id;
  }
  if (!userId) return;

  const { data, error } = await client
    .from("notifications")
    .select("id")
    .eq("user_id", userId)
    .eq("is_read", false)
    .limit(100);

  if (error) {
    console.warn("Could not load unread notification count:", error);
    return;
  }

  const count = data?.length || 0;
  setNotificationBadgeCount(count);
  try {
    localStorage.setItem(`thubNotificationBadge:${userId}`, String(count));
  } catch {
    // Ignore storage errors.
  }
}

window.refreshStudentNotificationBadge = refreshStudentNotificationBadge;

window.addEventListener("pageshow", async (event) => {
  clearNavProgressBar();
  document.documentElement.classList.remove("thub-page-leaving");
  if (event.persisted) {
    document.documentElement.classList.remove(
      "thub-enter-fade",
      "thub-fallback-enter-fade",
    );
  }
  syncStudentBottomNavActiveLink(window.location.href);
  if (
    event.persisted ||
    (window.performance && window.performance.navigation.type === 2)
  ) {
    if (!window.supabaseClient) return;

    window.clearAuthContext?.();
    const authCtx = await window.getAuthContext(true);
    if (authCtx?.authError || authCtx?.profileError) {
      console.warn("Skipping the return-to-page access check because Supabase is temporarily unavailable.");
      return;
    }

    const user = authCtx?.user;
    const profile = authCtx?.profile;

    if (isLoginPage()) {
      if (user) {
        if (
          String(profile?.role || "").trim().toLowerCase() === "student" &&
          String(profile?.status || "").trim().toLowerCase() === "active"
        ) {
          window.location.replace("/html/dashboard.html");
        } else {
          await window.forceLogout();
        }
        return;
      }
    }

    if (!isPublicPage() && !user) {
      await window.forceLogout();
      return;
    }

    if (
      !isPublicPage() &&
      (!profile ||
        String(profile.role || "").trim().toLowerCase() !== "student" ||
        String(profile.status || "").trim().toLowerCase() !== "active")
    ) {
      await window.forceLogout();
      return;
    }

    if (!isPublicPage()) void refreshStudentNotificationBadge(user?.id);
  }
});

(async function initPageGuard() {
  if (document.readyState === "loading") {
    await new Promise((resolve) =>
      document.addEventListener("DOMContentLoaded", resolve),
    );
  }

  const path = window.location.pathname.toLowerCase();
  const isLogin =
    path.endsWith("index.html") || path === "/" || path.endsWith("/login.html");
  const isPublic = isLogin || path.endsWith("/legal.html") || path.endsWith("legal.html");

  if (!window.supabaseClient) {
    console.error("Supabase client not initialized in window.supabaseClient");
    if (!isPublic)
      window.location.replace("/index.html?error=service_unavailable");
    return;
  }

  if (!isPublic) {
    const accessAllowed = await checkPageAccess();
    if (accessAllowed) {
      document.documentElement.classList.remove("auth-pending");
    }
  } else {
    document.documentElement.classList.remove("auth-pending");
  }

  window.supabaseClient.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !isPublic) {
      window.clearAuthContext?.();
      window.location.replace("/index.html");
      return;
    }

    if (["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
      window.clearAuthContext?.();
    }
  });
})();

window.initAuthListener = async function (supabase) {
  if (!supabase) return;

  const path = window.location.pathname.toLowerCase();
  const isLogin =
    path.endsWith("index.html") || path === "/" || path.endsWith("/login.html");
  const isPublic = isLogin || path.endsWith("/legal.html") || path.endsWith("legal.html");

  const authCtx = await window.getAuthContext();
  const user = authCtx?.user;

  if (!isPublic && !authCtx?.authError && !authCtx?.profileError) {
    if (!user || !authCtx.profile ||
      String(authCtx.profile.role || "").trim().toLowerCase() !== "student" ||
      String(authCtx.profile.status || "").trim().toLowerCase() !== "active") {
      await window.forceLogout();
      return;
    }
  }

  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !isPublic) {
      window.clearAuthContext?.();
      window.location.replace("/index.html");
      return;
    }
    if (["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
      window.clearAuthContext?.();
    }
  });
};

window.escapeHTML = function (str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

function escapeAttribute(str) {
  if (!str) return "";
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
async function logActivity(
  schoolId,
  description,
  color,
  targetAudience = "Everyone",
) {
  const { error } = await window.supabaseClient
    .from("recent_activities")
    .insert([
      {
        school_id: schoolId,
        message: description,
        dot_color: color,
        target_audience: targetAudience,
      },
    ]);

  if (error) console.error("Error logging activity:", error);
}

async function loadRecentActivities(schoolId) {
  const listContainer = document.getElementById("recentActivitiesList");
  if (!listContainer) return;

  try {
    const { data: activities, error } = await window.supabaseClient
      .from("recent_activities")
      .select("message, dot_color, created_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(5);

    if (!error && activities && activities.length > 0) {
      listContainer.innerHTML = activities
        .map(
          (act) => `
  <li>
  <i class="fas fa-bullhorn fa-2x dashboard-icon ${/^(green|blue|red|yellow|orange)$/.test(act.dot_color) ? act.dot_color : "green"}"></i>
  ${escapeHTML(act.message || "")}
</li>
      `,
        )
        .join("");
    } else {
      listContainer.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-bullhorn fa-10x"></i>
          <p>No recent activities found</p>
        </div>
      `;
    }
  } catch (err) {
    console.error("Error loading recent activities:", err);
  }
}

async function subscribeToRecentActivities(schoolId, userRole) {
  const existingChannel = window.supabaseClient
    .getChannels()
    .find((c) => c.topic === "realtime:public:recent_activities");

  if (existingChannel) {
    await window.supabaseClient.removeChannel(existingChannel);
  }

  window.supabaseClient
    .channel("public:recent_activities")
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "recent_activities",
        filter: `school_id=eq.${schoolId}`,
      },
      (payload) => {
        const activity = payload.new;
        const targetAudience = activity.target_audience || "Everyone";

        const allowedAudiences = targetAudience.split(",").map((a) => a.trim());

        if (
          allowedAudiences.includes("Everyone") ||
          allowedAudiences.includes("All") ||
          allowedAudiences.includes(userRole)
        ) {
          prependActivityToUI(activity);
        }
      },
    )
    .subscribe();
}

function getAssessmentPeriodNumber(name) {
  const value = String(name || "").trim().toLowerCase();
  const wordNumbers = {
    first: 1,
    one: 1,
    second: 2,
    two: 2,
    third: 3,
    three: 3,
    fourth: 4,
    four: 4,
    fifth: 5,
    five: 5,
    sixth: 6,
    six: 6,
  };
  const match =
    value.match(/\bperiod\s*(\d+|first|one|second|two|third|three|fourth|four|fifth|five|sixth|six)\b/) ||
    value.match(/\b(\d+)(?:st|nd|rd|th)?\s*period\b/) ||
    value.match(/\b(first|one|second|two|third|three|fourth|four|fifth|five|sixth|six)\s+period\b/);
  if (!match) return null;

  const token = match[1] ?? match[0].match(/\d+|first|one|second|two|third|three|fourth|four|fifth|five|sixth|six/)?.[0];
  const number = /^\d+$/.test(token) ? Number(token) : wordNumbers[token];
  return Number.isInteger(number) ? number : null;
}

function getAssessmentPeriodKey(name) {
  const number = getAssessmentPeriodNumber(name);
  if (number !== null) return `period-${number}`;
  return `name-${String(name || "").trim().toLocaleLowerCase()}`;
}

function getAssessmentPeriodLabel(name) {
  const number = getAssessmentPeriodNumber(name);
  if (number === null) return String(name || "Assessment period");
  const suffix =
    number % 100 >= 11 && number % 100 <= 13
      ? "th"
      : { 1: "st", 2: "nd", 3: "rd" }[number % 10] || "th";
  return `${number}${suffix} Period`;
}

function groupAssessmentPeriods(assessments) {
  const groups = new Map();
  (assessments || []).forEach((assessment) => {
    if (!assessment?.id || !assessment?.name) return;
    const number = getAssessmentPeriodNumber(assessment.name);
    if (number !== null && (number < 1 || number > 6)) return;

    const key = getAssessmentPeriodKey(assessment.name);
    const group = groups.get(key) || {
      key,
      number,
      label: getAssessmentPeriodLabel(assessment.name),
      ids: [],
    };
    const id = String(assessment.id);
    if (!group.ids.includes(id)) group.ids.push(id);
    groups.set(key, group);
  });

  return [...groups.values()]
    .sort((a, b) => {
      if (a.number !== null && b.number !== null) return a.number - b.number;
      if (a.number !== null) return -1;
      if (b.number !== null) return 1;
      return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    })
    .slice(0, 6);
}

function setAssessmentPeriodOptions(
  select,
  assessments,
  placeholder,
  placeholderValue = "",
) {
  if (!select) return;
  const previousValue = select.value;
  select.replaceChildren(new Option(placeholder, placeholderValue));
  groupAssessmentPeriods(assessments).forEach((group) => {
    select.add(new Option(group.label, JSON.stringify(group.ids)));
  });
  if ([...select.options].some((option) => option.value === previousValue)) {
    select.value = previousValue;
  }
}

function buildUniqueFilterOptions(values) {
  const groups = new Map();
  for (const [rawId, rawLabel] of values || []) {
    if (rawId === null || rawId === undefined || String(rawId) === "") continue;
    const label = String(rawLabel || "Option").trim().replace(/\s+/g, " ");
    const labelKey = label.toLocaleLowerCase();
    const group = groups.get(labelKey) || { label, ids: [] };
    const id = String(rawId);
    if (!group.ids.includes(id)) group.ids.push(id);
    groups.set(labelKey, group);
  }

  return [...groups.values()].map(({ label, ids }) => {
    const sortedIds = ids.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return {
      label,
      ids: sortedIds,
      value: sortedIds.length === 1 ? sortedIds[0] : JSON.stringify(sortedIds),
    };
  });
}

function filterSelectionMatches(selectedValue, candidateId, allValues = ["", "all"]) {
  if (allValues.includes(String(selectedValue ?? ""))) return true;
  const selected = String(selectedValue);
  let ids = [selected];
  if (selected.startsWith("[")) {
    try {
      const parsed = JSON.parse(selected);
      if (Array.isArray(parsed)) ids = parsed.map(String);
    } catch {
      // Treat an invalid grouped value as a regular option value.
    }
  }
  return ids.includes(String(candidateId ?? ""));
}

window.buildUniqueFilterOptions = buildUniqueFilterOptions;
window.filterSelectionMatches = filterSelectionMatches;

function parseAssessmentPeriodIds(value) {
  if (!value) return [];
  try {
    const ids = JSON.parse(value);
    return Array.isArray(ids) ? ids.map(String) : [String(value)];
  } catch {
    return [String(value)];
  }
}

function prependActivityToUI(activity) {
  const listContainer = document.getElementById("recentActivitiesList");
  if (!listContainer) return;

  if (listContainer.innerHTML.includes("No recent activities")) {
    listContainer.innerHTML = "";
  }

  const li = document.createElement("li");
  li.innerHTML = `
    <span class="dashboard-dot ${/^(green|blue|red|yellow|orange)$/.test(activity.dot_color) ? activity.dot_color : "green"}"></span>
    ${escapeHTML(activity.message || "")}
  `;

  listContainer.prepend(li);

  const items = listContainer.getElementsByTagName("li");
  if (items.length > 5) {
    listContainer.removeChild(items[items.length - 1]);
  }
}

window.sendNotification = async function (
  schoolId,
  userId,
  title,
  message,
  type = "general",
) {
  try {
    const payload = {
      user_id: userId,
      title: title,
      message: message,
      type: type,
      is_read: false,
    };

    if (schoolId) {
      payload.school_id = schoolId;
    }

    const { data, error } = await window.supabaseClient
      .from("notifications")
      .insert([payload]);

    if (error) throw error;
    return { success: true, data };
  } catch (err) {
    console.error("Failed to send notification:", err);
    return { success: false, error: err };
  }
};

window.setStudentRefreshButtonState = function (buttonOrId, isRefreshing) {
  const button =
    typeof buttonOrId === "string"
      ? document.getElementById(buttonOrId)
      : buttonOrId;
  if (!button) return;

  if (isRefreshing) {
    button.dataset.refreshStartedAt = String(Date.now());
  } else {
    delete button.dataset.refreshStartedAt;
  }

  button.disabled = isRefreshing;
  button.setAttribute("aria-busy", String(isRefreshing));
  button.classList.toggle("is-refreshing", isRefreshing);
  const refreshIcon = button.querySelector("i");
  if (refreshIcon) refreshIcon.classList.toggle("fa-spin", isRefreshing);
};

window.finishStudentRefreshButton = async function (buttonOrId, minDurationMs = 350) {
  const button =
    typeof buttonOrId === "string"
      ? document.getElementById(buttonOrId)
      : buttonOrId;
  if (!button) return;

  const startedAt = Number(button.dataset.refreshStartedAt || 0);
  if (startedAt > 0) {
    const remaining = minDurationMs - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remaining));
    }
  }

  window.setStudentRefreshButtonState(button, false);
};

function isStudentPhotoViewCandidate(image) {
  if (!(image instanceof HTMLImageElement)) return false;
  if (image.closest(".student-photo-viewer")) return false;
  if (image.closest("a, button")) return false;
  const source = image.getAttribute("src") || image.currentSrc || "";
  if (!source || /^data:image\/svg/i.test(source)) return false;
  try {
    const pathname = new URL(source, window.location.href).pathname.toLowerCase();
    if (pathname.endsWith(".svg") || pathname.includes("/icons/") || pathname.includes("flaticon.com/")) return false;
  } catch {
    return false;
  }
  return true;
}

function prepareStudentPhotoForViewing(image) {
  if (!isStudentPhotoViewCandidate(image)) return;
  if (image.dataset.studentPhotoView === "true") return;
  const description = image.alt?.trim() ||
    image.closest(".book-card")?.querySelector(".book-card-title")?.textContent?.trim() ||
    "photo";
  image.alt = description;
  image.removeAttribute("aria-hidden");
  image.dataset.studentPhotoView = "true";
  image.dataset.noAutoIcon = "";
  image.tabIndex = 0;
  image.setAttribute("role", "button");
  image.setAttribute("aria-label", `View larger ${description}`);
}

function prepareAllStudentPhotos(root = document) {
  if (root.matches?.("img")) prepareStudentPhotoForViewing(root);
  root.querySelectorAll?.("img").forEach(prepareStudentPhotoForViewing);
}

function openStudentPhotoViewer(image) {
  let dialog = document.getElementById("studentPhotoViewer");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "studentPhotoViewer";
    dialog.className = "student-photo-viewer";
    dialog.setAttribute("aria-label", "Photo preview");
    dialog.innerHTML = '<button class="student-photo-viewer-close" type="button" aria-label="Close photo preview"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><img class="student-photo-viewer-image" alt="" /><p class="student-photo-viewer-caption"></p>';
    document.body.append(dialog);
    dialog.querySelector(".student-photo-viewer-close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }
  const preview = dialog.querySelector(".student-photo-viewer-image");
  const caption = dialog.querySelector(".student-photo-viewer-caption");
  preview.src = image.currentSrc || image.src;
  preview.alt = image.alt || "Photo preview";
  caption.textContent = image.alt || "";
  if (!dialog.open) dialog.showModal();
}

function initializeStudentPhotoViewer() {
  prepareAllStudentPhotos();
  document.addEventListener("click", (event) => {
    const image = event.target.closest?.("img[data-student-photo-view='true']");
    if (image) openStudentPhotoViewer(image);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const image = event.target.closest?.("img[data-student-photo-view='true']");
    if (!image) return;
    event.preventDefault();
    openStudentPhotoViewer(image);
  });
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === "attributes") prepareStudentPhotoForViewing(mutation.target);
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) prepareAllStudentPhotos(node);
      });
    });
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["src", "style", "hidden"],
    childList: true,
    subtree: true,
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeStudentPhotoViewer, { once: true });
} else {
  initializeStudentPhotoViewer();
}

(function installCspSafeUiHandlers() {
  if (typeof document === "undefined" || window.__cspSafeUiHandlersBound) return;
  window.__cspSafeUiHandlersBound = true;

  function navigateSafely(targetPath) {
    const trimmed = typeof targetPath === "string" ? targetPath.trim() : "";
    if (
      !trimmed ||
      trimmed.startsWith("//") ||
      !/^[a-z0-9._/-]+\.html(?:\?[a-z0-9._=&%/-]+)?(?:#[a-z0-9._/-]+)?$/i.test(trimmed)
    ) {
      return;
    }
    window.location.href = trimmed;
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const navTrigger = target.closest("[data-nav], [data-nav-fallback]");
    if (navTrigger) {
      const explicitTarget = navTrigger.dataset.nav;
      if (explicitTarget) {
        navigateSafely(explicitTarget);
        return;
      }
      const referrerMatch = navTrigger.dataset.navReferrer || "";
      const fallback = navTrigger.dataset.navFallback || "";
      const dest =
        referrerMatch && document.referrer.includes(referrerMatch)
          ? referrerMatch
          : fallback;
      navigateSafely(dest);
      return;
    }

    if (target.closest("[data-print-page]")) {
      window.print();
      return;
    }

    const passwordBtn = target.closest("[data-toggle-password]");
    if (passwordBtn) {
      const inputId = passwordBtn.dataset.togglePassword;
      const input = inputId ? document.getElementById(inputId) : null;
      if (!input) return;
      const wasVisible = input.type === "text";
      input.type = wasVisible ? "password" : "text";
      if (passwordBtn.hasAttribute("aria-pressed")) {
        passwordBtn.setAttribute("aria-pressed", String(!wasVisible));
        passwordBtn.setAttribute(
          "aria-label",
          wasVisible ? "Show password" : "Hide password",
        );
      }
    }
  });

  document.addEventListener("input", (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.hasAttribute("data-no-negative") &&
      target.value.startsWith("-")
    ) {
      target.value = "";
    }
  });

  document.addEventListener(
    "error",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;

      if (target.hasAttribute("data-hide-show-next")) {
        target.hidden = true;
        if (target.nextElementSibling) {
          target.nextElementSibling.hidden = false;
        }
        return;
      }

      if (target.hasAttribute("data-fallback-avatar")) {
        target.removeAttribute("data-fallback-avatar");
        if (window.DEFAULT_PROFILE_AVATAR) {
          target.src = window.DEFAULT_PROFILE_AVATAR;
        }
        return;
      }

      const fallbackSrc = target.dataset.fallbackSrc;
      if (fallbackSrc) {
        target.removeAttribute("data-fallback-src");
        target.src = fallbackSrc;
      }
    },
    true,
  );
})();

(() => {
  const DEFAULT_PLATFORM_CONFIG = Object.freeze({
    platform_name: "T-HUB Platform",
    support_email: "",
    support_phone: "",
    billing_email: "",
    support_hours: "",
    default_school_plan: "trial",
    default_trial_days: 30,
    renewal_warning_days: 14,
    grace_period_days: 3,
    auto_deactivate_expired_schools: true,
    feedback_submissions_enabled: true,
    default_max_upload_mb: 10,
    legal_notice_version: "2026.1",
    platform_banner_enabled: false,
    platform_banner_tone: "info",
    platform_banner_title: "",
    platform_banner_message: "",
  });

  const PLATFORM_NAME_STORAGE_KEY = "thubPlatformName";
  const PLATFORM_CONFIG_CACHE_NAME = "thub-platform-config-v1";
  const PLATFORM_CONFIG_CACHE_PATH = "/__platform-runtime-config.json";

  let cachedConfig = null;
  let pendingConfigPromise = null;
  let fallbackTitleTemplate = "";

  function resolvePlatformName(name) {
    return String(name || "").trim() || DEFAULT_PLATFORM_CONFIG.platform_name;
  }

  function readCachedPlatformName() {
    try {
      const value =
        typeof window !== "undefined" &&
        window.localStorage &&
        typeof window.localStorage.getItem === "function"
          ? window.localStorage.getItem(PLATFORM_NAME_STORAGE_KEY)
          : "";
      return String(value || "").trim();
    } catch (_err) {
      return "";
    }
  }

  function persistCachedPlatformName(platformName) {
    const resolvedName = resolvePlatformName(platformName);
    try {
      if (
        typeof window !== "undefined" &&
        window.localStorage &&
        typeof window.localStorage.setItem === "function"
      ) {
        window.localStorage.setItem(PLATFORM_NAME_STORAGE_KEY, resolvedName);
      }
    } catch (_err) {
      // Ignore storage access errors.
    }
    try {
      const cacheStorage =
        typeof window !== "undefined" && window.caches ? window.caches : null;
      if (
        cacheStorage &&
        typeof cacheStorage.open === "function" &&
        typeof Response === "function"
      ) {
        Promise.resolve(cacheStorage.open(PLATFORM_CONFIG_CACHE_NAME))
          .then((cache) =>
            cache?.put?.(
              PLATFORM_CONFIG_CACHE_PATH,
              new Response(JSON.stringify({ platform_name: resolvedName }), {
                headers: { "Content-Type": "application/json" },
              }),
            ),
          )
          .catch(() => {});
      }
    } catch (_err) {
      // Ignore Cache Storage access errors.
    }
  }

  function formatPlatformTitle(platformName, titleEl, currentTitle) {
    const templateFromAttr =
      titleEl?.getAttribute?.("data-platform-title") ||
      titleEl?.dataset?.platformTitle ||
      "";
    let template = String(templateFromAttr || "").trim();
    if (!template) {
      if (!fallbackTitleTemplate && currentTitle) {
        const staticBrandPattern =
          /\bHigh School Management System\b|\bT-HUB(?:\s+(?:Platform|HSMS))?\b/i;
        if (staticBrandPattern.test(String(currentTitle))) {
          fallbackTitleTemplate = String(currentTitle).replace(
            new RegExp(staticBrandPattern.source, "gi"),
            "{platform}",
          );
          if (titleEl && typeof titleEl.setAttribute === "function") {
            titleEl.setAttribute("data-platform-title", fallbackTitleTemplate);
          }
        }
      }
      template = fallbackTitleTemplate;
    }
    if (!template) return "";
    return template.replace(/\{platform\}/g, () => platformName);
  }

  function applyPlatformBrandingToDocument(platformName) {
    if (typeof document === "undefined") return resolvePlatformName(platformName);
    const resolvedName = resolvePlatformName(platformName);

    document.querySelectorAll?.("[data-platform-name]")?.forEach((el) => {
      el.textContent = resolvedName;
    });

    const titleEl =
      typeof document.querySelector === "function"
        ? document.querySelector("title")
        : null;
    const nextTitle = formatPlatformTitle(resolvedName, titleEl, document.title);
    if (nextTitle) {
      if ("title" in document) {
        document.title = nextTitle;
      } else if (titleEl) {
        titleEl.textContent = nextTitle;
      }
    }

    const metaAppTitle =
      typeof document.querySelector === "function"
        ? document.querySelector('meta[name="apple-mobile-web-app-title"]')
        : null;
    if (metaAppTitle && typeof metaAppTitle.setAttribute === "function") {
      metaAppTitle.setAttribute("content", resolvedName);
    }

    return resolvedName;
  }

  window.applyPlatformBrandingToDocument = applyPlatformBrandingToDocument;
  window.getCachedPlatformName = () =>
    readCachedPlatformName() || DEFAULT_PLATFORM_CONFIG.platform_name;

  function clampInt(value, fallback, min, max) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  function normalizePlatformConfig(raw) {
    const row =
      raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const toneRaw = String(row.platform_banner_tone || "").trim().toLowerCase();
    const tone = ["info", "warning", "critical"].includes(toneRaw) ? toneRaw : "info";
    return {
      platform_name:
        String(row.platform_name || "").trim() || DEFAULT_PLATFORM_CONFIG.platform_name,
      support_email: String(row.support_email || "").trim(),
      support_phone: String(row.support_phone || "").trim(),
      billing_email: String(row.billing_email || "").trim(),
      support_hours: String(row.support_hours || "").trim(),
      default_school_plan:
        String(row.default_school_plan || "").trim().toLowerCase() ||
        DEFAULT_PLATFORM_CONFIG.default_school_plan,
      default_trial_days: clampInt(row.default_trial_days, 30, 1, 365),
      renewal_warning_days: clampInt(row.renewal_warning_days, 14, 1, 90),
      grace_period_days: clampInt(row.grace_period_days, 3, 0, 60),
      auto_deactivate_expired_schools:
        row.auto_deactivate_expired_schools === undefined
          ? true
          : Boolean(row.auto_deactivate_expired_schools),
      feedback_submissions_enabled:
        row.feedback_submissions_enabled === undefined
          ? true
          : Boolean(row.feedback_submissions_enabled),
      default_max_upload_mb: clampInt(row.default_max_upload_mb, 10, 1, 50),
      legal_notice_version:
        String(row.legal_notice_version || "").trim() ||
        DEFAULT_PLATFORM_CONFIG.legal_notice_version,
      platform_banner_enabled: Boolean(row.platform_banner_enabled),
      platform_banner_tone: tone,
      platform_banner_title: String(row.platform_banner_title || "").trim(),
      platform_banner_message: String(row.platform_banner_message || "").trim(),
    };
  }

  function isConfigObject(candidate) {
    return Boolean(
      candidate &&
        typeof candidate === "object" &&
        !Array.isArray(candidate) &&
        ("platform_name" in candidate ||
          "support_email" in candidate ||
          "renewal_warning_days" in candidate ||
          "grace_period_days" in candidate ||
          "feedback_submissions_enabled" in candidate ||
          "default_max_upload_mb" in candidate ||
          "platform_banner_enabled" in candidate),
    );
  }

  window.getPlatformRuntimeConfig = async function getPlatformRuntimeConfig({
    forceRefresh = false,
  } = {}) {
    if (!forceRefresh && cachedConfig) return cachedConfig;
    if (!forceRefresh && pendingConfigPromise) return pendingConfigPromise;

    const load = async () => {
      const client = window.supabaseClient;
      if (!client) return normalizePlatformConfig(null);

      try {
        if (typeof client.rpc === "function") {
          const { data, error } = await client.rpc("get_platform_runtime_config");
          if (!error && isConfigObject(data)) {
            cachedConfig = normalizePlatformConfig(data);
            persistCachedPlatformName(cachedConfig.platform_name);
            return cachedConfig;
          }
        }
      } catch (_err) {
        // Fallback below when RPC is unavailable.
      }

      try {
        if (typeof client.from === "function") {
          const { data, error } = await client
            .from("cp_platform_settings")
            .select("*")
            .eq("id", "global")
            .maybeSingle();
          if (!error && isConfigObject(data)) {
            cachedConfig = normalizePlatformConfig(data);
            persistCachedPlatformName(cachedConfig.platform_name);
            return cachedConfig;
          }
        }
      } catch (_err) {
        // Safe default.
      }

      return normalizePlatformConfig(cachedConfig);
    };

    try {
      pendingConfigPromise = load();
      return await pendingConfigPromise;
    } finally {
      pendingConfigPromise = null;
    }
  };

  function renderBannerNode(cfg, { toneOverride, titleOverride, messageOverride, id }) {
    const existing = document.getElementById(id);
    if (existing) existing.remove();

    const tone = toneOverride || cfg.platform_banner_tone || "info";
    const title = titleOverride ?? cfg.platform_banner_title;
    const message = messageOverride ?? cfg.platform_banner_message;
    if (!title && !message) return;

    const dismissKey = `thub_banner_dismissed_${id}_${tone}_${title}_${message}`;
    try {
      if (id === "thubGlobalBanner" && window.sessionStorage?.getItem(dismissKey) === "1") {
        return;
      }
    } catch (_err) {
      // Ignore storage failures.
    }

    const host =
      document.querySelector(".main-content") ||
      document.querySelector("main") ||
      document.querySelector(".dashboard-container") ||
      document.querySelector(".lg-sheet") ||
      document.body;
    if (!host || typeof document.createElement !== "function") return;

    const banner = document.createElement("div");
    banner.id = id;
    banner.className = `thub-runtime-banner thub-runtime-banner--${tone}`;
    banner.setAttribute("role", tone === "critical" ? "alert" : "status");

    const main = document.createElement("div");
    main.className = "thub-runtime-banner-main";

    const icon = document.createElement("i");
    const iconMap = {
      info: "fa-solid fa-bullhorn",
      warning: "fa-solid fa-triangle-exclamation",
      critical: "fa-solid fa-circle-exclamation",
    };
    icon.className = `${iconMap[tone] || iconMap.info} thub-runtime-banner-icon`;
    icon.setAttribute("aria-hidden", "true");
    main.appendChild(icon);

    const copy = document.createElement("div");
    copy.className = "thub-runtime-banner-copy";
    if (title) {
      const strong = document.createElement("strong");
      strong.textContent = title;
      copy.appendChild(strong);
    }
    if (message) {
      const bodySpan = document.createElement("span");
      bodySpan.textContent = message;
      copy.appendChild(bodySpan);
    }
    main.appendChild(copy);
    banner.appendChild(main);

    if (id === "thubGlobalBanner") {
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "thub-runtime-banner-close";
      closeBtn.setAttribute("aria-label", "Dismiss announcement");
      const closeIcon = document.createElement("i");
      closeIcon.className = "fa-solid fa-xmark";
      closeIcon.setAttribute("aria-hidden", "true");
      closeBtn.appendChild(closeIcon);
      closeBtn.addEventListener("click", () => {
        try {
          window.sessionStorage?.setItem(dismissKey, "1");
        } catch (_err) {
          // Ignore storage failures.
        }
        banner.remove();
      });
      banner.appendChild(closeBtn);
    }

    if (typeof host.prepend === "function") {
      host.prepend(banner);
    } else if (typeof host.appendChild === "function") {
      host.appendChild(banner);
    }
  }

  window.refreshPlatformRuntimeUi = async function refreshPlatformRuntimeUi(options = {}) {
    const cfg = await window.getPlatformRuntimeConfig(options);
    if (typeof document === "undefined") return cfg;

    applyPlatformBrandingToDocument(cfg.platform_name);

    if (cfg.platform_banner_enabled && (cfg.platform_banner_title || cfg.platform_banner_message)) {
      renderBannerNode(cfg, { id: "thubGlobalBanner" });
    } else {
      document.getElementById?.("thubGlobalBanner")?.remove();
    }

    return cfg;
  };

  const cachedName = readCachedPlatformName();
  if (cachedName) {
    applyPlatformBrandingToDocument(cachedName);
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("DOMContentLoaded", () => {
      void window.refreshPlatformRuntimeUi?.();
    });
  }
})();
