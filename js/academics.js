const ACADEMICS_CACHE_PAGE = "academics";
const DEFAULT_ACADEMICS_STUDENT_PHOTO = "/icons/student-avatar-default.svg";
const DEFAULT_ACADEMICS_SCHOOL_PHOTO = "/icons/school-avatar-default.svg";
let academicsRealtimeChannel = null;
let academicsRealtimeChannelKey = "";
let academicsCurrentData = {};
let academicsRealtimePhotoUpdates = {};

function renderAcademicsLinks(container) {
  const links = [
    [
      "My Attendance",
      "Daily logs, attendance rate, and subject breakdown.",
      "my-attendance.html",
      "fa-calendar-check",
      "attendance",
    ],
    [
      "My Grades",
      "Published scores, category averages, and term standing.",
      "my-grades.html",
      "fa-chart-column",
      "grades",
    ],
    [
      "Report Cards & Grade Sheets",
      "Official published report cards and printable sheets.",
      "my-report-cards.html",
      "fa-file-lines",
      "reports",
    ],
    [
      "My Fees",
      "Fee structures, balances due, and payment receipts.",
      "my-fees.html",
      "fa-wallet",
      "fees",
    ],
    [
      "My Transfer History",
      "Archived records transferred from previous schools.",
      "my-history.html",
      "fa-right-left",
      "history",
    ],
    [
      "My Timetable",
      "Weekly schedule, class periods, breaks, and teachers.",
      "my-timetable.html",
      "fa-calendar-days",
      "timetable",
    ],
  ];

  container.innerHTML = links
    .map(([title, description, href, icon, tone]) => `
      <a class="academic-link-row academic-link-row--${tone}" href="${href}">
        <span class="academic-link-icon" aria-hidden="true">
          <i class="fa-solid ${icon}"></i>
        </span>
        <span class="academic-link-body">
          <h2>${title}</h2>
          <p>${description}</p>
        </span>
        <i class="fa-solid fa-chevron-right academic-link-arrow" aria-hidden="true"></i>
      </a>
    `)
    .join("");
}

function renderAcademicsProfile(data) {
  const studentPhoto = document.getElementById("academicsStudentPhoto");
  const schoolPhoto = document.getElementById("academicsSchoolPhoto");
  const userEmail = document.getElementById("academicsUserEmail");
  if (studentPhoto) studentPhoto.src = data.studentPhotoUrl || DEFAULT_ACADEMICS_STUDENT_PHOTO;
  if (schoolPhoto) schoolPhoto.src = data.schoolPhotoUrl || DEFAULT_ACADEMICS_SCHOOL_PHOTO;
  if (userEmail) userEmail.textContent = data.email || "";
}

function subscribeToAcademicsPhotos(client, userId, schoolId) {
  if (!client || !userId) return;
  const channelKey = `${userId}:${schoolId || "no-school"}`;
  if (academicsRealtimeChannel && academicsRealtimeChannelKey === channelKey) return;
  if (academicsRealtimeChannel) void client.removeChannel(academicsRealtimeChannel);

  let channel = client
    .channel(`academics-photos:${channelKey}`)
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "profiles",
      filter: `id=eq.${userId}`,
    }, (payload) => {
      if (!payload.new || String(payload.new.id) !== String(userId)) return;
      updateAcademicsPhotoCache(userId, { studentPhotoUrl: payload.new.photo_url || "" });
    });

  if (schoolId) {
    channel = channel.on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "schools",
      filter: `id=eq.${schoolId}`,
    }, (payload) => {
      if (!payload.new || String(payload.new.id) !== String(schoolId)) return;
      updateAcademicsPhotoCache(userId, { schoolPhotoUrl: payload.new.logo_url || "" });
    });
  }

  academicsRealtimeChannelKey = channelKey;
  academicsRealtimeChannel = channel.subscribe((status, error) => {
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      console.warn("Academics photo live updates are unavailable:", error || status);
    }
  });

  window.addEventListener("pagehide", () => {
    if (academicsRealtimeChannel) void client.removeChannel(academicsRealtimeChannel);
    academicsRealtimeChannel = null;
    academicsRealtimeChannelKey = "";
  }, { once: true });
}

function updateAcademicsPhotoCache(userId, photoUpdate) {
  academicsRealtimePhotoUpdates = { ...academicsRealtimePhotoUpdates, ...photoUpdate };
  academicsCurrentData = { ...academicsCurrentData, ...photoUpdate };
  renderAcademicsProfile(academicsCurrentData);
  void window.studentPageCache?.write(ACADEMICS_CACHE_PAGE, userId, academicsCurrentData);
}

async function loadAcademicsProfile(options = {}) {
  const refresh = options.refresh === true;
  academicsRealtimePhotoUpdates = {};
  if (refresh) window.setStudentRefreshButtonState?.("refreshAcademics", true);
  await window.studentPageCache?.ready;

  try {
    const client = window.supabaseClient;
    const authCtx = await window.getAuthContext?.(refresh);
    if (authCtx?.authError) throw authCtx.authError;
    const user = authCtx?.user || null;
    if (!user) {
      window.studentPageCache?.clearLast(ACADEMICS_CACHE_PAGE);
      window.location.replace("/index.html");
      return;
    }

    const currentUserCache = window.studentPageCache?.read(ACADEMICS_CACHE_PAGE, user.id);
    academicsCurrentData = {
      ...(currentUserCache?.data || {}),
      email: user.email || currentUserCache?.data?.email || "",
    };

    if (authCtx?.profileError) throw authCtx.profileError;
    const profile = authCtx?.profile || {};
    subscribeToAcademicsPhotos(client, user.id, profile.school_id || "");

    let schoolPhotoUrl = "";
    if (profile.school_id) {
      const { data: school, error: schoolError } = await client
        .from("schools")
        .select("logo_url")
        .eq("id", profile.school_id)
        .maybeSingle();
      if (schoolError) throw schoolError;
      schoolPhotoUrl = school?.logo_url || "";
    }

    const data = {
      email: user.email || "",
      studentPhotoUrl: profile.photo_url || "",
      schoolPhotoUrl,
      ...academicsRealtimePhotoUpdates,
    };
    academicsCurrentData = data;
    renderAcademicsProfile(data);
    await window.studentPageCache?.write(ACADEMICS_CACHE_PAGE, user.id, data);
  } catch (error) {
    console.error("Could not load the student profile on academics:", error);
    if (typeof showToast === "function") {
      showToast(
        window.getSupabaseErrorMessage?.(error, "Could not load your profile details."),
        "error",
      );
    }
  } finally {
    if (refresh) await window.finishStudentRefreshButton?.("refreshAcademics");
  }
}

async function initAcademicsPage() {
  const containerEl = document.getElementById("academicsContainer");
  if (!containerEl) return;
  renderAcademicsLinks(containerEl);

  await window.studentPageCache?.ready;
  const sessionUserId = window.getCachedSessionUserId?.();
  const cached = sessionUserId
    ? window.studentPageCache?.read(ACADEMICS_CACHE_PAGE, sessionUserId)
    : null;
  if (cached?.data) renderAcademicsProfile(cached.data);

  document
    .getElementById("refreshAcademics")
    ?.addEventListener("click", () => loadAcademicsProfile({ refresh: true }));
  await loadAcademicsProfile();
}

document.addEventListener("DOMContentLoaded", initAcademicsPage);
