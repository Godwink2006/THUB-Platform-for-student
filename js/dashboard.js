const DEFAULT_STUDENT_AVATAR = "/icons/student-avatar-default.svg";
const DASHBOARD_CACHE_PAGE = "dashboard";
let dashboardLoading = false;
let studentAnnouncementChannel = null;
let studentAnnouncementChannelKey = "";
let studentAnnouncementRealtimeVersion = 0;
const studentAnnouncementRealtimeUpdates = new Map();
let studentAttendanceRealtimeVersion = 0;
let studentAttendanceRefreshTimer = null;

document.addEventListener("DOMContentLoaded", initializeStudentDashboard);

function renderDashboardProfile(profile = {}) {
  const studentName = profile.fullName || "Student";
  const nameElement = document.getElementById("dashboardStudentName");
  const photoElement = document.getElementById("dashboardStudentPhoto");
  if (nameElement) nameElement.textContent = studentName;
  if (photoElement) {
    photoElement.src = profile.photoUrl || DEFAULT_STUDENT_AVATAR;
    photoElement.alt = `${studentName}'s profile photo`;
  }
}

function renderDashboardData(data = {}) {
  renderDashboardProfile(data.profile);
  if (data.attendance) {
    setStudentAttendanceSummary(data.attendance.rate, data.attendance.detail);
  }
  if (data.announcements) {
    renderStudentAnnouncements(
      document.getElementById("announcementPreviewContainer"),
      data.announcements.items || [],
      data.announcements.schoolLinked !== false,
    );
  }
}

function setDashboardRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshDashboard", isRefreshing);
}

function restoreCachedDashboard() {
  const sessionUserId = window.getCachedSessionUserId?.();
  const cached = sessionUserId
    ? window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, sessionUserId)
    : null;
  if (!cached?.data) return false;

  renderDashboardData({
    profile: cached.data.profile || {},
    attendance: cached.data.attendance?.scope === "active_year" ? cached.data.attendance : null,
    announcements: cached.data.announcements || null,
  });
  return true;
}

async function initializeStudentDashboard() {
  await window.studentPageCache?.ready;
  restoreCachedDashboard();
  document
    .getElementById("refreshDashboard")
    ?.addEventListener("click", () => loadStudentDashboard({ refresh: true }));
  await loadStudentDashboard();
}

async function loadStudentDashboard(options = {}) {
  if (dashboardLoading) return;
  dashboardLoading = true;
  const refresh = options.refresh === true;
  if (refresh) setDashboardRefreshState(true);
  await window.studentPageCache?.ready;
  const preview = document.getElementById("announcementPreviewContainer");

  try {
    const client = window.supabaseClient;
    const authCtx = await window.getAuthContext?.(refresh);
    const user = authCtx?.user || null;
    if (authCtx?.authError) throw authCtx.authError;
    if (!user) return window.forceLogout?.();

    const profile = authCtx?.profile;
    if (authCtx?.profileError) throw authCtx.profileError;
    if (
      String(profile?.role || "").trim().toLowerCase() !== "student" ||
      String(profile?.status || "").trim().toLowerCase() !== "active"
    ) {
      await window.disablePushNotificationsForCurrentUser?.(client);
      window.clearAuthContext?.();
      await window.studentPageCache?.clearAll();
      await client.auth.signOut();
      window.location.replace("/index.html");
      return;
    }

    let cached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, user.id);
    if (cached && String(cached.data.schoolId || "") !== String(profile.school_id || "")) {
      cached = null;
    }
    subscribeToStudentDashboardRealtime(client, profile.school_id, user.id);
    if (
      cached &&
      cached.data.attendance?.scope === "active_year" &&
      cached.data.announcements &&
      !refresh
    ) {
      cached.data.profile = {
        ...(cached.data.profile || {}),
        fullName: profile.full_name || cached.data.profile?.fullName || "Student",
        photoUrl: profile.photo_url || "",
      };
      renderDashboardData(cached.data);
      void window.studentPageCache?.write(DASHBOARD_CACHE_PAGE, user.id, cached.data);
      void refreshStudentAttendanceSummary(client, user.id);
      const cachedAnnouncementRequestVersion = studentAnnouncementRealtimeVersion;
      void loadStudentAnnouncements(client, profile.school_id)
        .then(async (announcements) => {
          const latestCached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, user.id);
          const latestAnnouncements = studentAnnouncementRealtimeVersion !== cachedAnnouncementRequestVersion
            ? latestCached?.data?.announcements || announcements
            : announcements;
          applyStudentAnnouncementsToDashboard(user.id, latestAnnouncements);
        })
        .catch((error) => console.warn("Could not refresh cached student announcements:", error));
      return;
    }

    const dashboardData = {
      profile: {
        fullName: profile.full_name || "Student",
        photoUrl: profile.photo_url || "",
      },
      schoolId: profile.school_id || "",
      attendance: cached?.data?.attendance?.scope === "active_year" ? cached.data.attendance : null,
      announcements: cached?.data?.announcements || null,
    };
    renderDashboardData(dashboardData);

    const announcementVersionAtRequest = studentAnnouncementRealtimeVersion;
    const results = await Promise.allSettled([
      loadStudentAnnouncements(client, profile.school_id),
      loadStudentAttendanceSummary(client, user.id),
    ]);
    if (results[0].status === "fulfilled") {
      dashboardData.announcements = results[0].value;
    } else {
      console.error("Could not load student announcements:", results[0].reason);
      showToast(
        window.getSupabaseErrorMessage?.(results[0].reason, "Announcements could not be loaded."),
        "error",
      );
      if (!dashboardData.announcements) {
        renderAnnouncementsError(preview, results[0].reason);
      }
    }
    if (results[1].status === "fulfilled") {
      dashboardData.attendance = results[1].value;
    } else {
      console.error("Could not load student attendance summary:", results[1].reason);
      showToast(
        window.getSupabaseErrorMessage?.(results[1].reason, "Attendance could not be loaded."),
        "error",
      );
      if (!dashboardData.attendance) {
        setStudentAttendanceSummary(
          null,
          window.getSupabaseErrorMessage?.(results[1].reason, "Attendance could not be loaded."),
        );
      }
    }
    if (studentAnnouncementRealtimeVersion !== announcementVersionAtRequest) {
      const latestCached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, user.id);
      if (latestCached?.data?.announcements) {
        dashboardData.announcements = latestCached.data.announcements;
      }
    }
    renderDashboardData(dashboardData);
    await window.studentPageCache?.write(DASHBOARD_CACHE_PAGE, user.id, dashboardData);
  } catch (error) {
    console.error("Could not load the student dashboard:", error);
    if (preview) {
      renderAnnouncementsError(preview, error);
    }
  } finally {
    dashboardLoading = false;
    if (refresh) await window.finishStudentRefreshButton?.("refreshDashboard");
  }
}

async function loadStudentAttendanceSummary(client, studentId) {
  const [{ data: records, error: recordsError }, historyIndex, historicalRes] = await Promise.all([
    client
      .from("attendance_records")
      .select("id, status, attendance_id")
      .eq("student_id", studentId),
    window.getStudentTransferHistoryIndex?.(client),
    client
      .from("historical_academic_summaries")
      .select("id, academic_year_id, present_count, absent_count, academic_years ( id, status )")
      .eq("student_id", studentId),
  ]);
  if (recordsError) throw recordsError;
  if (historicalRes?.error) {
    console.warn("Could not load historical attendance summary for dashboard:", historicalRes.error);
  }
  const historicalIds = historyIndex?.recordIds?.attendance || new Set();
  const currentRecords = (records || []).filter(
    (record) => !historicalIds.has(String(record.id)),
  );
  const attendanceIds = [...new Set(currentRecords.map((record) => record.attendance_id).filter(Boolean))];

  let validAttendanceIds = new Set();
  if (attendanceIds.length) {
    const { data: sessions, error: sessionsError } = await client
      .from("attendance")
      .select("id, academic_year_id, academic_years ( id, status )")
      .in("id", attendanceIds);
    if (sessionsError) throw sessionsError;
    validAttendanceIds = new Set(
      (sessions || [])
        .filter((session) => {
          const academicYear = Array.isArray(session.academic_years)
            ? session.academic_years[0] ?? null
            : session.academic_years ?? null;
          return String(academicYear?.status || "").trim().toLowerCase() === "active";
        })
        .map((session) => String(session.id)),
    );
  }

  const validRecords = currentRecords.filter((record) => validAttendanceIds.has(String(record.attendance_id)));
  let present = validRecords.filter((record) => String(record.status || "").toLowerCase() === "present").length;
  let totalMarks = validRecords.length;

  const historicalRows = historicalRes?.error ? [] : (historicalRes?.data || []);
  for (const summary of historicalRows) {
    const academicYear = Array.isArray(summary.academic_years)
      ? summary.academic_years[0] ?? null
      : summary.academic_years ?? null;
    if (String(academicYear?.status || "").trim().toLowerCase() !== "active") continue;
    const histPresent = Math.max(0, Number(summary.present_count) || 0);
    const histAbsent = Math.max(0, Number(summary.absent_count) || 0);
    present += histPresent;
    totalMarks += histPresent + histAbsent;
  }

  const rate = totalMarks ? Math.round((present / totalMarks) * 100) : 0;
  const detail = totalMarks
    ? `${present} present out of ${totalMarks} recorded ${totalMarks === 1 ? "class" : "classes"}`
    : "No active year attendance records yet";

  const attendance = { rate, detail, scope: "active_year" };
  setStudentAttendanceSummary(rate, detail);
  return attendance;
}

function scheduleStudentAttendanceRefresh(client, studentId) {
  studentAttendanceRealtimeVersion += 1;
  clearTimeout(studentAttendanceRefreshTimer);
  studentAttendanceRefreshTimer = setTimeout(() => {
    void refreshStudentAttendanceSummary(client, studentId);
  }, 200);
}

async function refreshStudentAttendanceSummary(client, studentId) {
  const requestVersion = studentAttendanceRealtimeVersion;
  try {
    const attendance = await loadStudentAttendanceSummary(client, studentId);
    // If a newer change arrived during the query, let its debounced refresh run instead.
    if (requestVersion !== studentAttendanceRealtimeVersion) return;

    setStudentAttendanceSummary(attendance.rate, attendance.detail);
    const cached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, studentId);
    if (cached?.data) {
      await window.studentPageCache?.write(DASHBOARD_CACHE_PAGE, studentId, {
        ...cached.data,
        attendance,
      });
    }
  } catch (error) {
    console.warn("Could not update the dashboard attendance summary:", error);
  }
}

function setStudentAttendanceSummary(rate, detail) {
  const rateElement = document.getElementById("studentAttendanceRate");
  const detailElement = document.getElementById("studentAttendanceDetail");
  if (rateElement) rateElement.textContent = rate === null ? "—" : `${rate}%`;
  if (detailElement) detailElement.textContent = detail;
}

async function loadStudentAnnouncements(client, schoolId) {
  if (!schoolId) {
    return { items: [], schoolLinked: false };
  }

  const realtimeVersionAtRequest = studentAnnouncementRealtimeVersion;
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await client
    .from("announcements")
    .select("id, title, message, status, target_audience, expiry_date, created_at")
    .eq("school_id", schoolId)
    .or(`expiry_date.is.null,expiry_date.gte.${today}`)
    .order("created_at", { ascending: false });
  if (error) throw error;

  let studentAnnouncements = (data || []).filter(isStudentAnnouncement);
  if (studentAnnouncementRealtimeVersion !== realtimeVersionAtRequest) {
    const latestById = new Map(studentAnnouncements.map((item) => [String(item.id), item]));
    studentAnnouncementRealtimeUpdates.forEach((item, id) => {
      if (String(item.school_id) !== String(schoolId)) return;
      if (isStudentAnnouncement(item)) latestById.set(id, item);
      else latestById.delete(id);
    });
    studentAnnouncements = [...latestById.values()];
  }
  studentAnnouncements.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  return { items: studentAnnouncements, schoolLinked: true };
}

function isStudentAnnouncement(item) {
  const audiences = String(item?.target_audience || "")
    .split(",")
    .map((audience) => audience.trim().toLowerCase());
  if (!audiences.some((audience) => ["all", "student", "students"].includes(audience))) return false;
  if (!item.expiry_date) return true;
  return String(item.expiry_date).slice(0, 10) >= new Date().toISOString().slice(0, 10);
}

function subscribeToStudentDashboardRealtime(client, schoolId, userId) {
  if (!client || !userId) return;
  const channelKey = `${userId}:${schoolId || "no-school"}`;
  if (studentAnnouncementChannelKey === channelKey && studentAnnouncementChannel) return;
  if (studentAnnouncementChannel) void client.removeChannel(studentAnnouncementChannel);

  studentAnnouncementChannelKey = channelKey;
  let channel = client
    .channel(`student-dashboard:${channelKey}`)
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "profiles",
      filter: `id=eq.${userId}`,
    }, (payload) => handleStudentDashboardProfileChange(userId, payload.new));
  if (schoolId) {
    channel = channel
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "announcements",
        filter: `school_id=eq.${schoolId}`,
      }, (payload) => handleStudentAnnouncementChange(userId, schoolId, payload.new))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "announcements",
        filter: `school_id=eq.${schoolId}`,
      }, (payload) => handleStudentAnnouncementChange(userId, schoolId, payload.new));

    channel = channel
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "attendance_records",
        filter: `student_id=eq.${userId}`,
      }, () => scheduleStudentAttendanceRefresh(client, userId))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "attendance_records",
        filter: `student_id=eq.${userId}`,
      }, () => scheduleStudentAttendanceRefresh(client, userId))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "academic_years",
        filter: `school_id=eq.${schoolId}`,
      }, () => scheduleStudentAttendanceRefresh(client, userId))
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "historical_academic_summaries",
        filter: `student_id=eq.${userId}`,
      }, () => scheduleStudentAttendanceRefresh(client, userId));
  }
  studentAnnouncementChannel = channel.subscribe((status, error) => {
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      console.warn("Student dashboard live updates are unavailable:", error || status);
    }
  });

  window.addEventListener("pagehide", () => {
    if (studentAnnouncementChannel) void client.removeChannel(studentAnnouncementChannel);
    studentAnnouncementChannel = null;
    studentAnnouncementChannelKey = "";
  }, { once: true });
}

function handleStudentDashboardProfileChange(userId, profile) {
  if (!profile?.id || String(profile.id) !== String(userId)) return;
  const cached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, userId);
  if (!cached?.data) return;
  const data = {
    ...cached.data,
    profile: {
      ...(cached.data.profile || {}),
      fullName: profile.full_name || cached.data.profile?.fullName || "Student",
      photoUrl: profile.photo_url || "",
    },
  };
  renderDashboardProfile(data.profile);
  void window.studentPageCache?.write(DASHBOARD_CACHE_PAGE, userId, data);
}

function handleStudentAnnouncementChange(userId, schoolId, announcement) {
  if (!announcement?.id || String(announcement.school_id) !== String(schoolId)) return;
  const id = String(announcement.id);
  studentAnnouncementRealtimeVersion += 1;
  studentAnnouncementRealtimeUpdates.set(id, announcement);

  const cached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, userId);
  const currentAnnouncements = cached?.data?.announcements || { items: [], schoolLinked: true };
  const itemsById = new Map((currentAnnouncements.items || []).map((item) => [String(item.id), item]));
  if (isStudentAnnouncement(announcement)) itemsById.set(id, announcement);
  else itemsById.delete(id);

  const updatedAnnouncements = {
    ...currentAnnouncements,
    schoolLinked: true,
    items: [...itemsById.values()].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)),
  };
  applyStudentAnnouncementsToDashboard(userId, updatedAnnouncements, cached?.data);
}

function applyStudentAnnouncementsToDashboard(userId, announcements, cachedData = null) {
  renderStudentAnnouncements(
    document.getElementById("announcementPreviewContainer"),
    announcements.items || [],
    announcements.schoolLinked !== false,
  );
  const cached = window.studentPageCache?.read(DASHBOARD_CACHE_PAGE, userId);
  const data = cachedData || cached?.data;
  if (!data) return;
  void window.studentPageCache?.write(DASHBOARD_CACHE_PAGE, userId, {
    ...data,
    announcements,
  });
}

function renderStudentAnnouncements(container, studentAnnouncements, schoolLinked = true) {
  if (!container) return;
  if (!schoolLinked) {
    container.innerHTML = '<div class="announcement-item"><p>Your student profile is not linked to a school.</p></div>';
    return;
  }

  if (!studentAnnouncements.length) {
    container.innerHTML = '<div class="announcement-item empty-state"><h4>No announcements</h4><p>There are no current announcements for students.</p></div>';
    return;
  }

  container.innerHTML = studentAnnouncements.map((item) => {
    const rawStatus = item.status || "Normal";
    const status = escapeStudentHtml(rawStatus);
    const statusTone = getAnnouncementStatusTone(rawStatus);
    const title = escapeStudentHtml(item.title || "Announcement");
    const message = escapeStudentHtml(item.message || "");
    const expiry = item.expiry_date ? `Expires ${escapeStudentHtml(item.expiry_date)}` : "No expiry date";
    return `<article class="announcement-item dashboard-announcement">
      <div class="dashboard-card-header"><h4>${title}</h4><span class="announcement-status announcement-status--${statusTone}">${status}</span></div>
      <p style="white-space: pre-wrap">${message}</p>
      <small>${expiry}</small>
    </article>`;
  }).join("");
}

function getAnnouncementStatusTone(status) {
  const value = String(status || "").trim().toLowerCase();
  if (/(urgent|critical|emergency|high|danger|red)/.test(value)) return "red";
  if (/(warning|medium|important|attention|yellow)/.test(value)) return "yellow";
  return "blue";
}

function renderAnnouncementsError(container, error) {
  if (container) {
    const message = escapeStudentHtml(
      window.getSupabaseErrorMessage?.(error, "Announcements could not be loaded. Refresh the page and try again."),
    );
    container.innerHTML = `<div class="announcement-item"><p>${message}</p></div>`;
  }
}

function escapeStudentHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
