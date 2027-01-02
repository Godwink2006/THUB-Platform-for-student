const SETTINGS_CACHE_PAGE = "settings-school";
const DEFAULT_SETTINGS_SCHOOL_PHOTO = "/icons/school-avatar-default.svg";

function getPushNotificationErrorMessage(error, fallback) {
  const message = window.getSupabaseErrorMessage?.(error, fallback) || fallback;
  const code = String(error?.code || "").toUpperCase();
  const databaseMessage = String(error?.message || "");

  if (
    code === "42501" &&
    /Block_graduated_or_transfer_student/i.test(databaseMessage)
  ) {
    return "Push notifications are blocked because the database marks this enrollment as graduated or transferred. Contact your school administrator if this is a mistake.";
  }

  if (
    code === "42501" &&
    /active_user_guide|active_user_guard/i.test(databaseMessage)
  ) {
    return "Push notifications are blocked because this account is not active. Contact your school administrator.";
  }

  if (
    code === "42501" &&
    /Users manage their own push subscriptions/i.test(databaseMessage)
  ) {
    return "You can only manage push notifications for your own account.";
  }

  return message;
}

async function initSettingsPage() {
  const containerEl = document.getElementById("settingsContainer");
  document
    .getElementById("refreshSettingsSchool")
    ?.addEventListener("click", () => loadSettingsSchoolHeader({ refresh: true }));

  try {
    if (containerEl) {
      const allCardsHTML = `
        <a class="settings-link-row settings-link-row--profile" href="my-profile.html">
          <span class="settings-link-icon"><i class="fa-solid fa-user" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>My Profile</strong><small>Personal details &amp; photo</small></span>
          <i class="fa-solid fa-chevron-right settings-link-arrow" aria-hidden="true"></i>
        </a>
        <button type="button" class="settings-link-row settings-link-row--appearance app-theme-toggle" id="appThemeToggle" role="switch" aria-label="Switch to dark mode" aria-checked="false" aria-pressed="false" title="Switch to dark mode">
          <span class="settings-link-icon"><i class="fa-solid fa-palette" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>Appearance</strong><small>Light or dark theme</small></span>
          <span class="settings-appearance-switch" aria-hidden="true"><span class="settings-appearance-thumb"></span></span>
        </button>
        <a class="settings-link-row settings-link-row--school" href="school-information.html">
          <span class="settings-link-icon"><i class="fa-solid fa-school" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>School Information</strong><small>Contacts, campus &amp; leadership</small></span>
          <i class="fa-solid fa-chevron-right settings-link-arrow" aria-hidden="true"></i>
        </a>
        <a class="settings-link-row settings-link-row--legal" href="legal.html?from=settings">
          <span class="settings-link-icon"><i class="fa-solid fa-file-contract" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>Pilot Terms &amp; Privacy</strong><small>Beta agreement &amp; data notice</small></span>
          <i class="fa-solid fa-chevron-right settings-link-arrow" aria-hidden="true"></i>
        </a>
        <div class="settings-link-row settings-link-row--notifications settings-notifications-row">
          <span class="settings-link-icon"><i class="fa-solid fa-bell" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>Push Notifications</strong><small class="settings-action-status" id="pushNotificationStatus" aria-live="polite">Checking this device…</small></span>
          <button id="enablePushNotificationsBtn" type="button" class="settings-notification-action" role="switch" aria-label="Enable push notifications on this device" aria-checked="false" aria-pressed="false">Enable</button>
        </div>
        <button id="clearBrowserDataBtn" type="button" class="settings-link-row settings-logout-row">
          <span class="settings-link-icon"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i></span>
          <span class="settings-row-copy"><strong>Log Out</strong><small>Sign out on this device</small></span>
          <i class="fa-solid fa-chevron-right settings-link-arrow" aria-hidden="true"></i>
        </button>
      `;

      containerEl.innerHTML = allCardsHTML;
      window.applySavedAppTheme?.();

      document
        .getElementById("clearBrowserDataBtn")
        ?.addEventListener("click", openClearDataDialog);
      initPushNotificationSetup();
      document
        .getElementById("cancelClearDataBtn")
        ?.addEventListener("click", closeClearDataDialog);
      document
        .getElementById("confirmClearDataBtn")
        ?.addEventListener("click", clearCurrentBrowserData);
      document.getElementById("clearDataDialog")?.addEventListener("click", (event) => {
        if (event.target.id === "clearDataDialog") closeClearDataDialog();
      });
      document.addEventListener("keydown", handleClearDataDialogKeydown);
    }
  } catch (err) {
    console.error("Initialization error:", err);
  }

  await window.studentPageCache?.ready;
  const sessionUserId = window.getCachedSessionUserId?.();
  const cached = sessionUserId
    ? window.studentPageCache?.read(SETTINGS_CACHE_PAGE, sessionUserId)
    : null;
  if (cached?.data) renderSettingsSchoolHeader(cached.data);
  void loadSettingsSchoolHeader();
}

document.addEventListener("DOMContentLoaded", initSettingsPage);

function renderSettingsSchoolHeader(school = {}) {
  const name = document.getElementById("settingsSchoolName");
  const motto = document.getElementById("settingsSchoolMotto");
  const photo = document.getElementById("settingsSchoolPhoto");
  if (name) name.textContent = school.schoolName || "My School";
  if (motto) {
    motto.textContent = school.schoolMotto || "";
    motto.hidden = !school.schoolMotto;
  }
  if (photo) {
    const logoUrl = school.logoUrl || DEFAULT_SETTINGS_SCHOOL_PHOTO;
    if (photo.getAttribute("src") !== logoUrl) photo.src = logoUrl;
    photo.alt = `${school.schoolName || "School"} photo`;
    photo.style.visibility = "visible";
    photo.dataset.hydrated = "true";
  }
}

function setSettingsRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshSettingsSchool", isRefreshing);
}

async function loadSettingsSchoolHeader(options = {}) {
  const refresh = options.refresh === true;
  if (refresh) setSettingsRefreshState(true);

  try {
    const client = window.supabaseClient;
    const authCtx = await window.getAuthContext?.(refresh);
    if (authCtx?.authError) throw authCtx.authError;
    const user = authCtx?.user || null;
    if (!user) {
      window.studentPageCache?.clearLast(SETTINGS_CACHE_PAGE);
      renderSettingsSchoolHeader();
      return;
    }

    const cached = window.studentPageCache?.read(SETTINGS_CACHE_PAGE, user.id);
    if (cached?.data && !refresh) {
      renderSettingsSchoolHeader(cached.data);
      return;
    }

    if (authCtx?.profileError) throw authCtx.profileError;
    const profile = authCtx?.profile;
    if (!profile?.school_id) {
      renderSettingsSchoolHeader();
      return;
    }

    const { data: school, error: schoolError } = await client
      .from("schools")
      .select("school_name, school_motto, logo_url")
      .eq("id", profile.school_id)
      .maybeSingle();
    if (schoolError) throw schoolError;
    const schoolData = {
      schoolId: profile.school_id,
      schoolName: school?.school_name || "My School",
      schoolMotto: school?.school_motto || "",
      logoUrl: school?.logo_url || "",
    };
    renderSettingsSchoolHeader(schoolData);
    await window.studentPageCache?.write(SETTINGS_CACHE_PAGE, user.id, schoolData);
  } catch (error) {
    console.error("Could not load the school details for Settings:", error);
    if (typeof showToast === "function") {
      showToast(
        window.getSupabaseErrorMessage?.(error, "Could not load the school details."),
        "error",
      );
    }
    if (!document.getElementById("settingsSchoolPhoto")?.dataset.hydrated) {
      renderSettingsSchoolHeader();
    }
  } finally {
    if (refresh) await window.finishStudentRefreshButton?.("refreshSettingsSchool");
  }
}

async function initPushNotificationSetup() {
  const button = document.getElementById("enablePushNotificationsBtn");
  const status = document.getElementById("pushNotificationStatus");
  if (!button || !status) return;

  const setStatus = (message, state = "") => {
    status.textContent = message;
    status.classList.remove("is-success", "is-pending", "is-error");
    if (state) status.classList.add(`is-${state}`);
  };
  const setActionLabel = (label) => {
    const action = button.querySelector(".settings-notification-action");
    if (action) action.textContent = label;
    else button.textContent = label;
  };

  const supported = "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
  if (!supported || !window.isSecureContext) {
    button.disabled = true;
    setActionLabel("Unavailable");
    setStatus("Push notifications need a supported browser and a secure HTTPS connection.", "error");
    return;
  }

  let registration;
  let isEnabled = false;
  let statusOverride = null;

  const renderState = () => {
    button.setAttribute("aria-checked", String(isEnabled));
    button.setAttribute("aria-pressed", String(isEnabled));
    if (Notification.permission === "denied") {
      button.setAttribute("aria-checked", "false");
      button.setAttribute("aria-pressed", "false");
      button.disabled = false;
      setActionLabel("Enable");
      button.setAttribute("aria-label", "Try push notification setup again");
      setStatus("Notifications are blocked by your browser. Allow them in this site’s browser settings, then tap Push Notifications to try again.", "error");
      return;
    }
    button.disabled = false;
    setActionLabel(isEnabled ? "Disable" : "Enable");
    button.setAttribute("aria-label", isEnabled ? "Disable push notifications on this device" : "Enable push notifications on this device");
    if (statusOverride) {
      setStatus(statusOverride.message, statusOverride.state);
    } else {
      setStatus(isEnabled
        ? "Notifications are on for this device. Updates will arrive here. Tip: Turn them off before logging out on a shared device."
        : "Notifications are off on this device. Turn them off before logging out on shared devices.", isEnabled ? "success" : "");
    }
  };

  try {
    registration = await navigator.serviceWorker.register("/service-worker.js");
    const currentSubscription = await registration.pushManager.getSubscription();
    if (currentSubscription && Notification.permission === "granted") {
      const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
      if (userError) throw userError;
      if (user) {
        const blockMessage = await getPushSubscriptionBlockMessage(user.id);
        if (blockMessage) {
          statusOverride = { message: blockMessage, state: "error" };
        } else {
          const { data, error } = await supabaseClient
            .from("push_subscriptions")
            .select("id")
            .eq("user_id", user.id)
            .eq("endpoint", currentSubscription.endpoint)
            .maybeSingle();
          if (error) throw error;
          isEnabled = Boolean(data);
        }
      }
    }
  } catch (error) {
    console.error("Could not check push notification setup:", error);
    statusOverride = {
      message: getPushNotificationErrorMessage(error, "Could not check this device’s notification setup. Try again."),
      state: "error",
    };
  }
  renderState();

  button.addEventListener("click", async () => {
    if (Notification.permission === "denied") {
      statusOverride = {
        message: "Notifications are still blocked by your browser. Allow them in this site’s browser settings, then tap Push Notifications to try again.",
        state: "error",
      };
      renderState();
      return;
    }

    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    statusOverride = null;
    setActionLabel(isEnabled ? "Disabling" : "Enabling");
    setStatus(isEnabled ? "Turning notifications off…" : "Setting up push notifications…", "pending");
    try {
      if (isEnabled) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
          if (userError) throw userError;
          if (user) {
            const { error } = await supabaseClient
              .from("push_subscriptions")
              .delete()
              .eq("user_id", user.id)
              .eq("endpoint", subscription.endpoint);
            if (error) throw error;
          }
          await subscription.unsubscribe();
        }
        isEnabled = false;
        statusOverride = { message: "Push notifications are off on this device.", state: "success" };
      } else {
        const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error("Sign in before enabling push notifications.");

        const blockMessage = await getPushSubscriptionBlockMessage(user.id);
        if (blockMessage) throw new Error(blockMessage);

        let permission = Notification.permission;
        if (permission === "default") {
          permission = await Notification.requestPermission();
        }
        if (permission === "granted") {
          if (!registration) registration = await navigator.serviceWorker.register("/service-worker.js");
          let subscription = await registration.pushManager.getSubscription();
          if (!subscription) {
            subscription = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: base64UrlToUint8Array(window.T_HUB_VAPID_PUBLIC_KEY),
            });
          }
          const saveSubscription = async (activeSubscription) => {
            const subscriptionData = activeSubscription.toJSON();
            return supabaseClient.from("push_subscriptions").upsert({
              user_id: user.id,
              endpoint: activeSubscription.endpoint,
              p256dh: subscriptionData.keys?.p256dh,
              auth_key: subscriptionData.keys?.auth,
            }, { onConflict: "endpoint" });
          };

          const { error } = await saveSubscription(subscription);
          if (error) {
            const isRlsOrConflict =
              error.code === "42501" ||
              error.code === "23505" ||
              /row-level security|violates row-level security/i.test(String(error.message || ""));
            if (!isRlsOrConflict) throw error;

            // If an old user's endpoint remained in this browser, rotate the browser
            // subscription so the current user gets a fresh endpoint they own.
            await subscription.unsubscribe();
            subscription = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: base64UrlToUint8Array(window.T_HUB_VAPID_PUBLIC_KEY),
            });
            const { error: retryError } = await saveSubscription(subscription);
            if (retryError) throw retryError;
          }

          isEnabled = true;
          statusOverride = {
            message: "Push notifications are on for this device. Tip: Turn them off before logging out on a shared device.",
            state: "success",
          };
        } else {
          statusOverride = { message: "Permission was not granted. Notifications are still off.", state: "error" };
        }
      }
    } catch (error) {
      console.error("Could not set up push notifications:", error);
      statusOverride = {
        message: getPushNotificationErrorMessage(error, "Could not update notifications on this device. Check your connection and try again."),
        state: "error",
      };
    } finally {
      button.removeAttribute("aria-busy");
      button.disabled = false;
      renderState();
    }
  });
}

function base64UrlToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function getPushSubscriptionBlockMessage(userId) {
  const { data: profile, error: profileError } = await supabaseClient
    .from("profiles")
    .select("status")
    .eq("id", userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile || String(profile.status || "").trim().toLowerCase() !== "active") {
    return "Push notifications are blocked because this account is not active. Contact your school administrator.";
  }

  const { data: enrollments, error: enrollmentError } = await supabaseClient
    .from("student_enrollments")
    .select("enrollment_status")
    .eq("student_id", userId);
  if (enrollmentError) throw enrollmentError;

  const isGraduatedOrTransferred = (enrollments || []).some((enrollment) =>
    ["graduated", "transferred", "transfered"].includes(
      String(enrollment.enrollment_status || "").trim().toLowerCase(),
    ),
  );

  return isGraduatedOrTransferred
    ? "Push notifications are blocked because your enrollment is marked as graduated or transferred. Contact your school administrator if this is a mistake."
    : null;
}

let clearDataDialogTrigger = null;

function openClearDataDialog(event) {
  const dialog = document.getElementById("clearDataDialog");
  if (!dialog) return;

  clearDataDialogTrigger = event.currentTarget;
  dialog.hidden = false;
  dialog.setAttribute("aria-hidden", "false");
  document.body.classList.add("settings-modal-open");
  requestAnimationFrame(() => {
    document.getElementById("cancelClearDataBtn")?.focus();
  });
}

function closeClearDataDialog() {
  const dialog = document.getElementById("clearDataDialog");
  if (!dialog || dialog.dataset.busy === "true") return;

  dialog.hidden = true;
  dialog.setAttribute("aria-hidden", "true");
  document.body.classList.remove("settings-modal-open");
  clearDataDialogTrigger?.focus();
}

function handleClearDataDialogKeydown(event) {
  const dialog = document.getElementById("clearDataDialog");
  if (!dialog || dialog.hidden) return;

  if (event.key === "Escape") {
    event.preventDefault();
    closeClearDataDialog();
    return;
  }

  if (event.key === "Tab") {
    const buttons = [
      document.getElementById("cancelClearDataBtn"),
      document.getElementById("confirmClearDataBtn"),
    ].filter((button) => button && !button.disabled);
    if (buttons.length === 0) return;

    const firstButton = buttons[0];
    const lastButton = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === firstButton) {
      event.preventDefault();
      lastButton.focus();
    } else if (!event.shiftKey && document.activeElement === lastButton) {
      event.preventDefault();
      firstButton.focus();
    }
  }
}

async function clearCurrentBrowserData() {
  const dialog = document.getElementById("clearDataDialog");
  const confirmButton = document.getElementById("confirmClearDataBtn");
  const cancelButton = document.getElementById("cancelClearDataBtn");
  if (!dialog || !confirmButton || dialog.dataset.busy === "true") return;

  dialog.dataset.busy = "true";
  confirmButton.disabled = true;
  confirmButton.textContent = "Logging out…";
  if (cancelButton) cancelButton.disabled = true;

  try {
    if (window.supabaseClient) {
      await window.disablePushNotificationsForCurrentUser?.(window.supabaseClient);
    }
  } catch (error) {
    console.warn("Could not turn off push notifications before log out:", error);
  }
  window.clearAuthContext?.();
  await window.studentPageCache?.clearAll();

  try {
    if (window.supabaseClient?.auth) {
      const { error } = await window.supabaseClient.auth.signOut({
        scope: "local",
      });
      if (error) console.warn("Local Supabase sign-out returned an error:", error);
    }
  } catch (error) {
    console.warn("Supabase sign-out failed; clearing this site's local session anyway:", error);
  }

  try {
    window.localStorage.clear();
  } catch (error) {
    console.warn("Could not clear local storage:", error);
  }

  try {
    window.sessionStorage.clear();
  } catch (error) {
    console.warn("Could not clear session storage:", error);
  }

  try {
    const cacheNames = await window.caches?.keys();
    await Promise.all((cacheNames || []).map((name) => window.caches.delete(name)));
  } catch (error) {
    console.warn("Could not clear this site's cached files:", error);
  }

  try {
    const registrations = await navigator.serviceWorker?.getRegistrations();
    await Promise.all((registrations || []).map((registration) => registration.unregister()));
  } catch (error) {
    console.warn("Could not unregister this site's service workers:", error);
  }

  try {
    document.cookie.split(";").forEach((cookie) => {
      const cookieName = cookie.split("=")[0].trim();
      if (cookieName) {
        document.cookie = `${cookieName}=; Max-Age=0; path=/; SameSite=Lax`;
      }
    });
  } catch (error) {
    console.warn("Could not clear this site's accessible cookies:", error);
  }

  window.location.replace("/index.html");
}
