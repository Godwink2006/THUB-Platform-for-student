const NOTIFICATIONS_CACHE_PAGE = "notifications";
const NOTIFICATIONS_PAGE_SIZE = 20;

document.addEventListener("DOMContentLoaded", async () => {
  await window.studentPageCache?.ready;
  const notificationList = document.getElementById("fullNotificationList");
  const markAllReadBtn = document.getElementById("markAllReadBtn");
  const refreshBtn = document.getElementById("refreshNotifications");
  const nextBtn = document.getElementById("nextNotifications");
  const tabs = document.querySelectorAll(".notif-tab");

  let currentFilter = "all";
  let notificationsData = [];
  let loading = false;
  let nextOffset = 0;
  let hasMoreNotifications = false;
  let userId = window.getCachedSessionUserId?.() || "";
  let notificationsRealtimeVersion = 0;
  const realtimeNotifications = new Map();

  function restoreCachedNotificationsForUser(targetUserId) {
    if (!targetUserId) return false;
    const cached = window.studentPageCache?.read(NOTIFICATIONS_CACHE_PAGE, targetUserId);
    if (!Array.isArray(cached?.data?.items)) return false;
    notificationsData = cached.data.items;
    nextOffset = Number.isInteger(cached.data.nextOffset)
      ? cached.data.nextOffset
      : notificationsData.length;
    hasMoreNotifications = cached.data.hasMore === true;
    return true;
  }

  const preRestoredFromCache = restoreCachedNotificationsForUser(userId);

  async function saveNotificationsCache() {
    await window.studentPageCache?.write(NOTIFICATIONS_CACHE_PAGE, userId, {
      items: notificationsData,
      nextOffset,
      hasMore: hasMoreNotifications,
    });
  }

  async function fetchNotifications(options = {}) {
    if (loading) return;
    loading = true;
    const showRefreshState = options.refresh === true;
    if (showRefreshState) window.setStudentRefreshButtonState?.(refreshBtn, true);
    const realtimeVersionAtRequest = notificationsRealtimeVersion;
    if (!notificationsData.length) {
      notificationList.innerHTML = '<div class="notifications-loading-state"><i class="fa-solid fa-spinner fa-spin notification-loading-icon" aria-hidden="true"></i>Loading notifications...</div>';
    }

    try {
      if (showRefreshState) await window.getAuthContext?.(true);
      const { data, error } = await window.supabaseClient
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .range(0, NOTIFICATIONS_PAGE_SIZE);

      if (error) throw error;
      const firstPage = data || [];
      const reconciled = new Map(firstPage.map((item) => [String(item.id), item]));
      if (notificationsRealtimeVersion !== realtimeVersionAtRequest) {
        realtimeNotifications.forEach((item, id) => reconciled.set(id, item));
      }
      notificationsData = [...reconciled.values()]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, NOTIFICATIONS_PAGE_SIZE);
      nextOffset = notificationsData.length;
      hasMoreNotifications = firstPage.length > NOTIFICATIONS_PAGE_SIZE || reconciled.size > NOTIFICATIONS_PAGE_SIZE;
      await saveNotificationsCache();
      renderNotifications();
      void window.refreshStudentNotificationBadge?.(userId);
    } catch (err) {
      console.error("Error fetching notifications:", err);
      if (!notificationsData.length) {
        notificationList.innerHTML = `<div class="notifications-empty-state notifications-error-state">${escapeHTML(window.getSupabaseErrorMessage?.(err, "Failed to load notifications."))}</div>`;
      }
      if (typeof showToast === "function") {
        showToast(window.getSupabaseErrorMessage?.(err, "Failed to load notifications."), "error");
      }
    } finally {
      loading = false;
      if (showRefreshState) await window.finishStudentRefreshButton?.(refreshBtn);
    }
  }

  function handleNotificationChange(payload) {
    const notification = payload?.new;
    const changedId = String(notification?.id || "");
    const existingIndex = notificationsData.findIndex((item) => String(item.id) === changedId);

    if (notification && String(notification.user_id) === String(userId)) {
      notificationsRealtimeVersion += 1;
      realtimeNotifications.set(changedId, notification);
      if (existingIndex === -1) {
        notificationsData.unshift(notification);
        nextOffset += 1;
      } else {
        notificationsData[existingIndex] = notification;
      }
      notificationsData.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    void saveNotificationsCache();
    renderNotifications();
    void window.refreshStudentNotificationBadge?.(userId);
  }

  function subscribeToNotifications(targetUserId) {
    if (!window.supabaseClient || !targetUserId) return;
    const channel = window.supabaseClient
      .channel(`notifications-page:${targetUserId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${targetUserId}`,
      }, handleNotificationChange)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${targetUserId}`,
      }, handleNotificationChange)
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("Notifications live updates are unavailable:", error || status);
        }
      });

    window.addEventListener("pagehide", () => {
      void window.supabaseClient.removeChannel(channel);
    }, { once: true });
  }

  async function loadNextNotifications() {
    if (loading || !hasMoreNotifications) return;
    loading = true;
    nextBtn.disabled = true;
    nextBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading...';

    try {
      const { data, error } = await window.supabaseClient
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .range(nextOffset, nextOffset + NOTIFICATIONS_PAGE_SIZE);

      if (error) throw error;
      const page = data || [];
      const pageItems = page.slice(0, NOTIFICATIONS_PAGE_SIZE);
      const loadedIds = new Set(notificationsData.map((item) => String(item.id)));
      notificationsData = notificationsData.concat(
        pageItems.filter((item) => !loadedIds.has(String(item.id))),
      );
      nextOffset += pageItems.length;
      hasMoreNotifications = page.length > NOTIFICATIONS_PAGE_SIZE;
      await saveNotificationsCache();
      renderNotifications();
    } catch (err) {
      console.error("Error loading the next notifications:", err);
      if (typeof showToast === "function") {
        showToast(window.getSupabaseErrorMessage?.(err, "Could not load the next notifications."), "error");
      }
    } finally {
      loading = false;
      nextBtn.disabled = false;
      nextBtn.innerHTML = 'Next';
      nextBtn.hidden = !hasMoreNotifications;
    }
  }

  function renderNotifications() {
    markAllReadBtn.disabled = !notificationsData.some((item) => !item.is_read);
    nextBtn.hidden = !hasMoreNotifications;
    let filtered = notificationsData;

    if (currentFilter === "unread") {
      filtered = notificationsData.filter((item) => !item.is_read);
    } else if (currentFilter === "read") {
      filtered = notificationsData.filter((item) => item.is_read);
    }

    if (filtered.length === 0) {
      notificationList.innerHTML = '<div class="notifications-empty-state">No notifications found.</div>';
      return;
    }

    notificationList.innerHTML = filtered
      .map((item) => `
        <div data-id="${escapeHTML(item.id)}" class="notif-item ${item.is_read ? "is-read" : "is-unread"}">
          <div class="notif-item-content">
            <span class="notif-unread-dot" aria-hidden="true"></span>
            <div class="notif-item-copy">
              <h4>${escapeHTML(item.title || "")}</h4>
              <p>${escapeHTML(item.message || "")}</p>
              <span class="notif-item-time">${new Date(item.created_at).toLocaleString()}</span>
              ${["report_card", "grade_sheet"].includes(item.type)
                ? `<a class="notification-report-link" data-notification-id="${escapeHTML(item.id)}" href="/html/my-report-cards.html?type=${item.type}">View ${item.type === "grade_sheet" ? "grade sheets" : "report cards"}</a>`
                : ""}
            </div>
          </div>
          <div class="notification-item-actions">
            ${!item.is_read ? `<button class="mark-read-single notification-action-btn" data-id="${escapeHTML(item.id)}">Mark as read</button>` : ""}
            <button class="delete-notification notification-action-btn" data-id="${escapeHTML(item.id)}" aria-label="Delete notification" title="Delete notification">
              <i class="fa-solid fa-trash" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `)
      .join("");

    notificationList.querySelectorAll(".notification-report-link").forEach((link) => {
      link.addEventListener("click", async (event) => {
        const item = notificationsData.find((notification) => String(notification.id) === link.dataset.notificationId);
        if (!item || item.is_read || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const destination = link.href;
        if (await markAsRead(item.id)) window.location.assign(destination);
      });
    });

    notificationList.querySelectorAll(".mark-read-single").forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        await markAsRead(button.dataset.id);
      });
    });

    notificationList.querySelectorAll(".delete-notification").forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        await deleteNotification(button.dataset.id, button);
      });
    });
  }

  async function deleteNotification(id, button) {
    if (!id || !userId) return;
    button.disabled = true;

    try {
      const { data, error } = await window.supabaseClient
        .from("notifications")
        .delete()
        .eq("id", id)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error("This notification could not be deleted.");

      notificationsData = notificationsData.filter((item) => item.id !== id);
      nextOffset = Math.max(0, nextOffset - 1);
      await saveNotificationsCache();
      renderNotifications();
      void window.refreshStudentNotificationBadge?.();
      if (typeof showToast === "function") showToast("Notification deleted.", "success");
    } catch (err) {
      console.error("Error deleting notification:", err);
      button.disabled = false;
      if (typeof showToast === "function") {
        showToast(window.getSupabaseErrorMessage?.(err, "Could not delete notification."), "error");
      }
    }
  }

  async function markAsRead(id) {
    try {
      const { error } = await window.supabaseClient
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      notificationsData = notificationsData.map((item) =>
        item.id === id ? { ...item, is_read: true } : item,
      );
      await saveNotificationsCache();
      renderNotifications();
      void window.refreshStudentNotificationBadge?.();
      return true;
    } catch (err) {
      console.error("Error updating notification:", err);
      if (typeof showToast === "function") showToast(window.getSupabaseErrorMessage?.(err, "Could not update notification."), "error");
      return false;
    }
  }

  markAllReadBtn.addEventListener("click", async () => {
    const unreadIds = notificationsData
      .filter((item) => !item.is_read)
      .map((item) => item.id);
    if (!unreadIds.length) return;
    markAllReadBtn.disabled = true;

    try {
      const { error } = await window.supabaseClient
        .from("notifications")
        .update({ is_read: true })
        .in("id", unreadIds)
        .eq("user_id", userId);

      if (error) throw error;

      notificationsData = notificationsData.map((item) => ({ ...item, is_read: true }));
      await saveNotificationsCache();
      renderNotifications();
      void window.refreshStudentNotificationBadge?.();
    } catch (err) {
      console.error("Error marking all as read:", err);
      markAllReadBtn.disabled = false;
      if (typeof showToast === "function") showToast(window.getSupabaseErrorMessage?.(err, "Could not mark notifications as read."), "error");
    }
  });

  refreshBtn?.addEventListener("click", () => void fetchNotifications({ refresh: true }));
  nextBtn.addEventListener("click", loadNextNotifications);

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((otherTab) => otherTab.classList.remove("active"));
      tab.classList.add("active");
      currentFilter = tab.getAttribute("data-filter");
      renderNotifications();
    });
  });

  if (preRestoredFromCache) {
    renderNotifications();
  }

  const {
    data: { session },
    error: sessionError,
  } = await window.supabaseClient.auth.getSession();
  if (sessionError || !session) {
    window.location.href = "/index.html";
    return;
  }
  userId = session.user.id;
  subscribeToNotifications(userId);
  // Always reconcile the cached page with the server after joining the live channel.
  // This also catches changes that happened while the page was closed.
  void fetchNotifications();

  const cached = window.studentPageCache?.read(NOTIFICATIONS_CACHE_PAGE, userId);
  if (Array.isArray(cached?.data?.items)) {
    if (!preRestoredFromCache) {
      notificationsData = cached.data.items;
      nextOffset = Number.isInteger(cached.data.nextOffset)
        ? cached.data.nextOffset
        : notificationsData.length;
      hasMoreNotifications = cached.data.hasMore === true;
      renderNotifications();
    }
  }
});
