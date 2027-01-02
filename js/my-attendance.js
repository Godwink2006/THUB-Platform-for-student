let allAttendanceRecords = [];
let allHistoricalAttendanceSummaries = [];
let attendanceLoadContext = null;
let attendanceAcademicYears = [];
let attendanceYearCache = new Map();
let attendanceHistoricalYearCache = new Map();
let attendanceYearRequestId = 0;
let cachedAttendanceYearId = "";
const MY_ATTENDANCE_CACHE_PAGE = "my-attendance-v2";
let attendanceLoading = false;
let attendanceCacheRestored = false;
let attendanceCachedUserId = "";

function getOneRelation(value) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function getSemesterNumber(termName) {
  const name = String(termName || "");
  if (/\b(?:1(?:st)?|first|term\s*1|semester\s*1|one|i)\b/i.test(name)) {
    return 1;
  }
  if (/\b(?:2(?:nd)?|second|term\s*2|semester\s*2|two|ii)\b/i.test(name)) {
    return 2;
  }
  return null;
}

document.addEventListener("DOMContentLoaded", async () => {
  await window.studentPageCache?.ready;
  const hasCachedAttendance = restoreCachedAttendance();
  if (!hasCachedAttendance) {
    const tableBody = document.getElementById("attendanceHistoryTable");
    if (tableBody) {
      tableBody.innerHTML = '<tr><td colspan="5" class="attendance-empty-state">Loading your attendance...</td></tr>';
    }
  }
  document.getElementById("refreshStudentAttendance")?.addEventListener("click", () => {
    void loadStudentAttendanceData({ refresh: true });
  });
  ["academicYearFilter", "termFilter", "classFilter", "subjectFilter", "periodFilter", "statusFilter"]
    .forEach((id) => {
      document.getElementById(id)?.addEventListener("change", (event) => {
        if (event.target) {
          event.target.dataset.userSelected = "true";
        }
        if (id === "academicYearFilter") {
          if (attendanceLoadContext) {
            void loadAttendanceYear(event.target?.value || "", { persist: true });
          } else {
            void loadStudentAttendanceData({ academicYearId: event.target?.value || "" });
          }
        } else {
          applyFiltersAndRender();
        }
      });
    });
  void loadStudentAttendanceData();
});

function cachedAttendanceMatchesSession(cachedUserId) {
  if (!cachedUserId) return false;
  try {
    return Object.keys(localStorage).some((key) => {
      if (!key.startsWith("sb-") || !key.endsWith("-auth-token")) return false;
      try {
        return JSON.parse(localStorage.getItem(key) || "null")?.user?.id === cachedUserId;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function restoreCachedAttendance() {
  const cached = window.studentPageCache?.readLast(MY_ATTENDANCE_CACHE_PAGE);
  if (
    !cached?.data ||
    !["selected_year", "active_defaults"].includes(cached.data.filterScope) ||
    cached.data.includesHistorical !== true ||
    !Array.isArray(cached.data.records) ||
    !Array.isArray(cached.data.historicalSummaries) ||
    !cachedAttendanceMatchesSession(cached.userId)
  ) return false;

  attendanceCacheRestored = true;
  attendanceCachedUserId = cached.userId;
  const cachedRecords = cached.data.records;
  const cachedHistorical = cached.data.historicalSummaries;
  cachedAttendanceYearId = String(
    cached.data.academicYearId ||
    cachedRecords.find((record) => isAttendanceEntityActive(record.attendance?.academic_years))?.attendance?.academic_year_id ||
    cachedHistorical.find((summary) => isAttendanceEntityActive(summary.academic_years))?.academic_year_id ||
    cachedRecords[0]?.attendance?.academic_year_id ||
    cachedHistorical[0]?.academic_year_id ||
    "",
  );
  attendanceAcademicYears = Array.isArray(cached.data.academicYears)
    ? cached.data.academicYears
    : [...new Map([
        ...cachedRecords.map((record) => getOneRelation(record.attendance?.academic_years)),
        ...cachedHistorical.map((summary) => getOneRelation(summary.academic_years)),
      ]
        .filter((year) => year?.id)
        .map((year) => [String(year.id), year])).values()];
  allAttendanceRecords = cached.data.filterScope === "active_defaults" && cachedAttendanceYearId
    ? cachedRecords.filter((record) => String(record.attendance?.academic_year_id) === cachedAttendanceYearId)
    : cachedRecords;
  allHistoricalAttendanceSummaries = cached.data.filterScope === "active_defaults" && cachedAttendanceYearId
    ? cachedHistorical.filter((summary) => String(summary.academic_year_id) === cachedAttendanceYearId)
    : cachedHistorical;
  populateAcademicYearFilter();
  const yearFilter = document.getElementById("academicYearFilter");
  if (yearFilter && cachedAttendanceYearId) yearFilter.value = cachedAttendanceYearId;
  populateDropdownFilters(allAttendanceRecords, allHistoricalAttendanceSummaries);
  applyFiltersAndRender();
  return true;
}

function setAttendanceRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshStudentAttendance", isRefreshing);
}

async function loadStudentAttendanceData(options = {}) {
  if (attendanceLoading) return;
  attendanceLoading = true;
  const refresh = options.refresh === true;
  if (refresh) setAttendanceRefreshState(true);
  const client = window.supabaseClient || supabaseClient;
  const tableBody = document.getElementById("attendanceHistoryTable");

  try {
    if (!client) throw new Error("Supabase client is not available.");
    const authCtx = await window.getAuthContext?.(refresh);
    if (authCtx?.authError) throw authCtx.authError;
    const user = authCtx?.user || null;
    if (!user) {
      window.studentPageCache?.clearLast(MY_ATTENDANCE_CACHE_PAGE);
      window.location.href = "login.html";
      return;
    }
    const yearFilterBeforeLoad = document.getElementById("academicYearFilter");
    const requestedCachedYear = String(
      options.academicYearId ||
      (yearFilterBeforeLoad?.dataset.userSelected === "true" ? yearFilterBeforeLoad.value : cachedAttendanceYearId) ||
      "",
    );
    const cacheMatchesRequestedYear =
      attendanceCacheRestored &&
      attendanceCachedUserId === user.id &&
      requestedCachedYear === cachedAttendanceYearId;
    if (!refresh && cacheMatchesRequestedYear) return;

    if (refresh) {
      window.studentTransferHistoryIndex = null;
      attendanceYearCache.clear();
      attendanceHistoricalYearCache.clear();
      attendanceLoadContext = null;
    }
    await prepareStudentAttendanceData(user.id, authCtx?.profile?.school_id, client);
    populateAcademicYearFilter();
    const yearFilter = document.getElementById("academicYearFilter");
    const requestedYear = options.academicYearId || (yearFilter?.dataset.userSelected === "true"
      ? yearFilter.value
      : cachedAttendanceYearId);
    const selectedYear = attendanceAcademicYears.some((year) => String(year.id) === String(requestedYear))
      ? String(requestedYear)
      : String(attendanceAcademicYears.find((year) => isAttendanceEntityActive(year))?.id || attendanceAcademicYears[0]?.id || "");
    if (yearFilter && selectedYear) yearFilter.value = selectedYear;
    await loadAttendanceYear(selectedYear, { persist: true, background: refresh });
  } catch (error) {
    console.error("Error loading student attendance:", error);
    if (!allAttendanceRecords.length && !allHistoricalAttendanceSummaries.length && tableBody) {
      tableBody.innerHTML = `
        <tr><td colspan="5" class="attendance-state attendance-state-error">
          ${escapeHTML(error.message || "Could not load attendance records. Refresh the page or try again.")}
        </td></tr>`;
      calculateOverviewStats([], []);
      renderSubjectCards([], []);
    }
    showToast(
      window.getSupabaseErrorMessage?.(error, "Could not load attendance records."),
      "error",
    );
  } finally {
    attendanceLoading = false;
    if (refresh) await window.finishStudentRefreshButton?.("refreshStudentAttendance");
  }
}

async function prepareStudentAttendanceData(userId, profileSchoolId, client) {
  const [
    historyIndex,
    { data: attendanceCreators, error: attendanceCreatorsError },
    studentRes,
  ] = await Promise.all([
    window.getStudentTransferHistoryIndex(client),
    client.rpc("student_attendance_creator_names"),
    client
      .from("students")
      .select("class_id, school_id")
      .eq("id", userId)
      .maybeSingle(),
  ]);

  const teacherNameMap = new Map();
  if (attendanceCreatorsError) {
    console.warn("Could not load attendance author names:", attendanceCreatorsError);
  } else {
    for (const creator of attendanceCreators || []) {
      if (creator?.creator_id && creator.full_name) {
        teacherNameMap.set(String(creator.creator_id), creator);
      }
    }
  }

  const schoolId = studentRes?.data?.school_id || profileSchoolId || "";
  const { data: academicYears, error: yearsError } = await (() => {
    let query = client.from("academic_years").select("id, year_label, status");
    if (schoolId) query = query.eq("school_id", schoolId);
    return query;
  })();
  if (yearsError) throw yearsError;

  attendanceAcademicYears = academicYears || [];
  attendanceLoadContext = {
    userId,
    client,
    schoolId,
    teacherNameLookupFailed: Boolean(attendanceCreatorsError),
    historicalAttendanceIds: historyIndex?.recordIds?.attendance || new Set(),
    currentClassId: !studentRes?.error && studentRes?.data?.class_id
      ? String(studentRes.data.class_id)
      : "",
    teacherNameMap,
  };
}

function getSortableTime(value) {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function getAssessmentSortNumber(name) {
  const match = String(name || "").match(/\b([1-6])(?:st|nd|rd|th)?\b/i);
  return match ? Number(match[1]) : 0;
}

function sortAttendanceRecordsNewestFirst(records) {
  return [...(records || [])].sort((a, b) => {
    const aDate = getSortableTime(a?.attendance?.date || a?.created_at);
    const bDate = getSortableTime(b?.attendance?.date || b?.created_at);
    if (bDate !== aDate) return bDate - aDate;

    const aCreated = getSortableTime(a?.created_at);
    const bCreated = getSortableTime(b?.created_at);
    if (bCreated !== aCreated) return bCreated - aCreated;

    return String(b?.id || "").localeCompare(String(a?.id || ""), undefined, {
      numeric: true,
    });
  });
}

function sortHistoricalAttendanceNewestFirst(summaries) {
  return [...(summaries || [])].sort((a, b) => {
    const aCreated = getSortableTime(a?.created_at);
    const bCreated = getSortableTime(b?.created_at);
    if (bCreated !== aCreated) return bCreated - aCreated;

    const aSem = getSemesterNumber(a?.terms?.name) || 0;
    const bSem = getSemesterNumber(b?.terms?.name) || 0;
    if (bSem !== aSem) return bSem - aSem;

    const aPeriod = getAssessmentSortNumber(a?.assessments?.name);
    const bPeriod = getAssessmentSortNumber(b?.assessments?.name);
    if (bPeriod !== aPeriod) return bPeriod - aPeriod;

    return String(b?.id || "").localeCompare(String(a?.id || ""), undefined, {
      numeric: true,
    });
  });
}

function populateAcademicYearFilter() {
  const yearFilter = document.getElementById("academicYearFilter");
  if (!yearFilter) return;
  const years = new Map(
    attendanceAcademicYears.map((year) => [String(year.id), year.year_label || "Academic year"]),
  );
  const activeIds = new Set(
    attendanceAcademicYears
      .filter((year) => isAttendanceEntityActive(year))
      .map((year) => String(year.id)),
  );
  fillAttendanceFilter(yearFilter, "Academic Year", years, {
    includeAllOption: false,
    activeIds,
    sortDesc: true,
  });
}

async function loadAttendanceYear(yearId, options = {}) {
  if (!attendanceLoadContext || !yearId) return;
  const requestId = ++attendanceYearRequestId;
  const cacheKey = String(yearId);
  const tableBody = document.getElementById("attendanceHistoryTable");
  if (!options.background && !attendanceYearCache.has(cacheKey) && tableBody) {
    tableBody.innerHTML = '<tr><td colspan="5" class="attendance-empty-state">Loading attendance for this academic year...</td></tr>';
  }

  try {
    let records = attendanceYearCache.get(cacheKey);
    let historicalSummaries = attendanceHistoricalYearCache.get(cacheKey);
    if (!records || !historicalSummaries) {
      const {
        userId,
        client,
        schoolId,
        currentClassId,
        teacherNameMap,
        teacherNameLookupFailed,
        historicalAttendanceIds,
      } = attendanceLoadContext;
      let query = client
        .from("attendance_records")
        .select(`
          id,
          status,
          created_at,
          student_id,
          attendance_id,
          attendance!inner (
            id,
            date,
            term_id,
            academic_year_id,
            class_id,
            teacher_id,
            created_by,
            subject_id,
            assessment_id,
            periods ( id, name ),
            assessments ( id, name ),
            terms ( id, name ),
            academic_years ( id, year_label, status ),
            classes ( id, name, status, is_archived ),
            subjects ( id, name )
          )
        `)
        .eq("student_id", userId)
        .eq("attendance.academic_year_id", cacheKey)
        .order("created_at", { ascending: false });
      if (schoolId) query = query.eq("school_id", schoolId);

      let historicalQuery = client
        .from("historical_academic_summaries")
        .select(`
          id,
          school_id,
          student_id,
          class_id,
          academic_year_id,
          term_id,
          assessment_id,
          present_count,
          absent_count,
          notes,
          created_by,
          created_at,
          classes ( id, name, status, is_archived ),
          terms ( id, name ),
          academic_years ( id, year_label, status ),
          assessments ( id, name )
        `)
        .eq("student_id", userId)
        .eq("academic_year_id", cacheKey)
        .order("created_at", { ascending: false });
      if (schoolId) historicalQuery = historicalQuery.eq("school_id", schoolId);

      const [{ data: attendanceRecords, error }, historicalRes] = await Promise.all([
        query,
        historicalQuery,
      ]);
      if (error) throw error;
      if (historicalRes?.error) {
        console.warn("Could not load historical attendance summaries:", historicalRes.error);
      }

      records = sortAttendanceRecordsNewestFirst((attendanceRecords || [])
        .filter((record) => !historicalAttendanceIds.has(String(record.id)))
        .map((record) => {
          const rawAttendance = getOneRelation(record.attendance);
          if (!rawAttendance) return null;
          const attendance = {
            ...rawAttendance,
            periods: getOneRelation(rawAttendance.periods),
            assessments: getOneRelation(rawAttendance.assessments),
            terms: getOneRelation(rawAttendance.terms),
            academic_years: getOneRelation(rawAttendance.academic_years),
            classes: getOneRelation(rawAttendance.classes),
            subjects: getOneRelation(rawAttendance.subjects),
          };
          const classId = attendance.class_id ? String(attendance.class_id) : "";
          return {
            ...record,
            attendance: {
              ...attendance,
              entered_by: teacherNameMap.get(getAttendanceAuthorId(attendance)) || null,
              classes: attendance.classes
                ? {
                    ...attendance.classes,
                    is_current_student_class: Boolean(currentClassId && classId === currentClassId),
                  }
                : attendance.classes,
            },
          };
        })
        .filter(Boolean));

      historicalSummaries = sortHistoricalAttendanceNewestFirst((historicalRes?.error ? [] : (historicalRes?.data || []))
        .map((summary) => {
          const classes = getOneRelation(summary.classes);
          const classId = summary.class_id ? String(summary.class_id) : "";
          return {
            ...summary,
            terms: getOneRelation(summary.terms),
            academic_years: getOneRelation(summary.academic_years),
            assessments: getOneRelation(summary.assessments),
            entered_by: summary.created_by ? (teacherNameMap.get(String(summary.created_by)) || null) : null,
            classes: classes
              ? {
                  ...classes,
                  is_current_student_class: Boolean(currentClassId && classId === currentClassId),
                }
              : classes,
          };
        }));

      attendanceYearCache.set(cacheKey, records);
      attendanceHistoricalYearCache.set(cacheKey, historicalSummaries);
    }

    if (requestId !== attendanceYearRequestId) return;
    cachedAttendanceYearId = cacheKey;
    allAttendanceRecords = records;
    allHistoricalAttendanceSummaries = historicalSummaries;
    populateDropdownFilters(allAttendanceRecords, allHistoricalAttendanceSummaries);
    populateAcademicYearFilter();
    const yearFilter = document.getElementById("academicYearFilter");
    if (yearFilter) yearFilter.value = cacheKey;
    applyFiltersAndRender();

    if (options.persist) {
      await window.studentPageCache?.write(MY_ATTENDANCE_CACHE_PAGE, attendanceLoadContext.userId, {
        records: allAttendanceRecords,
        historicalSummaries: allHistoricalAttendanceSummaries,
        academicYearId: cacheKey,
        academicYears: attendanceAcademicYears,
        filterScope: "active_defaults",
        includesHistorical: true,
      });
      attendanceCacheRestored = true;
      attendanceCachedUserId = attendanceLoadContext.userId;
    }
  } catch (error) {
    if (requestId !== attendanceYearRequestId) return;
    console.error("Error loading attendance year:", error);
    showToast(
      window.getSupabaseErrorMessage?.(error, "Could not load attendance for this academic year."),
      "error",
    );
  }
}

function isAttendanceEntityActive(entity, { checkArchived = false } = {}) {
  if (!entity) return false;
  if (checkArchived && entity.is_archived === true) return false;
  return String(entity.status || "").trim().toLowerCase() === "active";
}

function getDefaultActiveSemester(records, selectedYear, selectedClass) {
  const matchingRecords = (records || []).filter((record) => {
    const attendance = record.attendance;
    if (!attendance) return false;
    const yearMatches = !selectedYear || (window.filterSelectionMatches?.(selectedYear, attendance.academic_year_id, ["all"]) ?? String(attendance.academic_year_id) === selectedYear);
    const classMatches = !selectedClass || (window.filterSelectionMatches?.(selectedClass, attendance.class_id, ["all"]) ?? String(attendance.class_id) === selectedClass);
    return yearMatches && classMatches;
  });

  const candidates = matchingRecords.length ? matchingRecords : (records || []);
  const sorted = [...candidates].sort((a, b) => {
    const aTime = new Date(a.attendance?.date || a.created_at || 0).getTime();
    const bTime = new Date(b.attendance?.date || b.created_at || 0).getTime();
    return bTime - aTime;
  });

  for (const record of sorted) {
    const semester = getSemesterNumber(record.attendance?.terms?.name);
    if (semester === 1 || semester === 2) return String(semester);
  }
  return "1";
}

function fillAttendanceFilter(select, placeholder, values, optionsConfig = {}) {
  if (!select) return;
  const { includeAllOption = true, activeIds = new Set(), sortDesc = false } = optionsConfig;
  const selectedValue = select.value;
  const options = window.buildUniqueFilterOptions?.(values) || [];

  const isOptionActive = (option) => {
    const ids = option.ids || [option.value];
    return ids.some((id) => activeIds.has(String(id)));
  };

  options.sort((a, b) => {
    const aActive = isOptionActive(a);
    const bActive = isOptionActive(b);
    if (aActive !== bActive) return aActive ? -1 : 1;
    const compare = String(a.label).localeCompare(String(b.label), undefined, {
      numeric: true,
      sensitivity: "base",
    });
    return sortDesc ? -compare : compare;
  });

  select.replaceChildren();
  if (includeAllOption) {
    const placeholderOption = document.createElement("option");
    placeholderOption.value = "all";
    placeholderOption.textContent = placeholder;
    select.appendChild(placeholderOption);
  } else if (!options.length && placeholder) {
    const emptyOption = document.createElement("option");
    emptyOption.value = "";
    emptyOption.textContent = placeholder;
    select.appendChild(emptyOption);
  }

  options.forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });

  const hasUserSelected = select.dataset.userSelected === "true";
  if (hasUserSelected && selectedValue && [...select.options].some((option) => option.value === selectedValue)) {
    select.value = selectedValue;
  } else if (!includeAllOption && options.length) {
    const activeOption = options.find((option) => isOptionActive(option));
    select.value = (activeOption || options[0]).value;
  } else if (selectedValue && [...select.options].some((option) => option.value === selectedValue)) {
    select.value = selectedValue;
  } else if (includeAllOption) {
    select.value = "all";
  }
}

function populateDropdownFilters(records, historicalSummaries = []) {
  const subjectFilter = document.getElementById("subjectFilter");
  const termFilter = document.getElementById("termFilter");
  const classFilter = document.getElementById("classFilter");
  const periodFilter = document.getElementById("periodFilter");

  const subjects = new Map();
  const classes = new Map();
  const currentStudentClassIds = new Set();
  const fallbackActiveClassIds = new Set();
  const assessments = [];

  records.forEach((record) => {
    const attendance = record.attendance;
    if (attendance.subject_id) {
      subjects.set(String(attendance.subject_id), attendance.subjects?.name || "Subject");
    }
    if (attendance.class_id) {
      const classId = String(attendance.class_id);
      classes.set(classId, attendance.classes?.name || "Class");
      if (attendance.classes?.is_current_student_class) {
        currentStudentClassIds.add(classId);
      } else if (isAttendanceEntityActive(attendance.classes, { checkArchived: true })) {
        fallbackActiveClassIds.add(classId);
      }
    }
    const assessmentId = attendance.assessment_id || attendance.assessments?.id;
    if (assessmentId && attendance.assessments?.name) {
      assessments.push({ id: assessmentId, name: attendance.assessments.name });
    }
  });

  historicalSummaries.forEach((summary) => {
    if (summary.class_id) {
      const classId = String(summary.class_id);
      classes.set(classId, summary.classes?.name || "Class");
      if (summary.classes?.is_current_student_class) {
        currentStudentClassIds.add(classId);
      } else if (isAttendanceEntityActive(summary.classes, { checkArchived: true })) {
        fallbackActiveClassIds.add(classId);
      }
    }
    const assessmentId = summary.assessment_id || summary.assessments?.id;
    if (assessmentId && summary.assessments?.name) {
      assessments.push({ id: assessmentId, name: summary.assessments.name });
    }
  });

  fillAttendanceFilter(subjectFilter, "All Subjects", subjects, { includeAllOption: true });
  const activeClassIds = currentStudentClassIds.size
    ? currentStudentClassIds
    : fallbackActiveClassIds;
  fillAttendanceFilter(classFilter, "Class", classes, {
    includeAllOption: false,
    activeIds: activeClassIds,
  });
  setAssessmentPeriodOptions(
    periodFilter,
    assessments,
    "All Assessment Periods",
    "all",
  );

  if (termFilter) {
    const selectedTerm = termFilter.value;
    const hasUserSelectedTerm = termFilter.dataset.userSelected === "true";
    termFilter.innerHTML = `
      <option value="all">All Semesters</option>
      <option value="1">1st Semester</option>
      <option value="2">2nd Semester</option>`;
    if (hasUserSelectedTerm && (selectedTerm === "all" || selectedTerm === "1" || selectedTerm === "2")) {
      termFilter.value = selectedTerm;
    } else {
      termFilter.value = "all";
    }
  }
}

function getAttendanceAuthorId(attendance) {
  const id = attendance?.created_by ?? attendance?.teacher_id;
  return id == null ? "" : String(id);
}

function renderAttendanceAuthor(profile) {
  return escapeHTML(profile?.full_name || "Unknown");
}

function renderAttendanceHistory(records, historicalSummaries = [], selectedStatus = "all") {
  const tbody = document.getElementById("attendanceHistoryTable");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!records?.length && !historicalSummaries?.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="attendance-empty-state">
          ${allAttendanceRecords.length || allHistoricalAttendanceSummaries.length ? "No matching attendance records found for these filters." : "No attendance records are available yet."}
        </td>
      </tr>`;
    return;
  }

  records.forEach((record) => {
    const attendance = record.attendance;
    const dateStr = attendance?.date
      ? new Date(attendance.date).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "-";
    const status = record.status || "-";
    const statusClass = status.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${escapeHTML(dateStr)}</td>
      <td>${escapeHTML(attendance?.subjects?.name || "-")}</td>
      <td>${renderAttendanceAuthor(attendance?.entered_by)}</td>
      <td>${escapeHTML(attendance?.assessments?.name || "-")}</td>
      <td><span class="status-tag ${statusClass}">${escapeHTML(status)}</span></td>
    `;
    tbody.appendChild(tr);
  });

  historicalSummaries.forEach((summary) => {
    const presentCount = Math.max(0, Number(summary.present_count) || 0);
    const absentCount = Math.max(0, Number(summary.absent_count) || 0);
    const normalizedStatus = String(selectedStatus || "all").toLowerCase();
    const badges = [];
    if (normalizedStatus !== "absent" && presentCount > 0) {
      badges.push(`<span class="status-tag present">${presentCount} Present</span>`);
    }
    if (normalizedStatus !== "present" && absentCount > 0) {
      badges.push(`<span class="status-tag absent">${absentCount} Absent</span>`);
    }
    if (!badges.length) return;

    const termName = summary.terms?.name ? `${summary.terms.name} · ` : "";
    const assessmentLabel = `${termName}${summary.assessments?.name || "Historical period"}`;
    const subjectLabel = summary.notes
      ? `All Subjects (${summary.notes})`
      : "All Subjects (Period total)";
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>Historical summary</td>
      <td>${escapeHTML(subjectLabel)}</td>
      <td>${escapeHTML(summary.entered_by?.full_name || "Historical Record")}</td>
      <td>${escapeHTML(assessmentLabel)}</td>
      <td>${badges.join(" ")}</td>
    `;
    tbody.appendChild(tr);
  });
}

function calculateOverviewStats(records, historicalSummaries = [], selectedStatus = "all") {
  let present = 0;
  let absent = 0;

  records.forEach((record) => {
    const status = String(record.status || "").toLowerCase();
    if (status === "present") present++;
    else if (status === "absent") absent++;
  });

  const normalizedStatus = String(selectedStatus || "all").toLowerCase();
  historicalSummaries.forEach((summary) => {
    if (normalizedStatus !== "absent") {
      present += Math.max(0, Number(summary.present_count) || 0);
    }
    if (normalizedStatus !== "present") {
      absent += Math.max(0, Number(summary.absent_count) || 0);
    }
  });

  const total = present + absent;
  const rate = total ? Math.round((present / total) * 100) : 0;
  const rateElement = document.getElementById("overallRate");
  const presentElement = document.getElementById("totalPresent");
  const absentElement = document.getElementById("totalAbsent");
  if (rateElement) rateElement.textContent = `${rate}%`;
  if (presentElement) presentElement.textContent = present;
  if (absentElement) absentElement.textContent = absent;
}

function renderSubjectCards(records, historicalSummaries = []) {
  const container = document.getElementById("subjectCardsContainer");
  if (!container) return;
  container.innerHTML = "";

  const subjectsMap = new Map();
  records.forEach((record) => {
    const subjectName = record.attendance?.subjects?.name || "General";
    if (!subjectsMap.has(subjectName)) subjectsMap.set(subjectName, { total: 0, present: 0 });
    const stat = subjectsMap.get(subjectName);
    stat.total++;
    if (String(record.status || "").toLowerCase() === "present") stat.present++;
  });

  if (!subjectsMap.size) {
    const emptyMessage = historicalSummaries.length
      ? "Historical attendance is recorded as period totals below (no per-subject breakdown)."
      : allAttendanceRecords.length
        ? "No subject data for this filter selection."
        : "No subject attendance is available yet.";
    container.innerHTML = `<p class="attendance-empty-state">${emptyMessage}</p>`;
    return;
  }

  subjectsMap.forEach((stat, subjectName) => {
    const percentage = stat.total ? Math.round((stat.present / stat.total) * 100) : 0;
    const card = document.createElement("div");
    card.className = "subject-card";
    card.innerHTML = `
      <div class="subject-card-header">
        <span class="subject-name">${escapeHTML(subjectName)}</span>
        <span class="subject-badge">${percentage}%</span>
      </div>
      <div class="progress-bar-bg">
        <div class="progress-bar-fill" style="width:${percentage}%"></div>
      </div>
      <div class="subject-details">
        <span>Attended: ${stat.present}/${stat.total}</span>
        <span>Classes</span>
      </div>`;
    container.appendChild(card);
  });
}

function applyFiltersAndRender() {
  const selectedYear = document.getElementById("academicYearFilter")?.value || "";
  const selectedSemester = document.getElementById("termFilter")?.value || "all";
  const selectedClass = document.getElementById("classFilter")?.value || "";
  const selectedSubject = document.getElementById("subjectFilter")?.value || "all";
  const selectedPeriod = document.getElementById("periodFilter")?.value || "all";
  const selectedStatus = document.getElementById("statusFilter")?.value || "all";
  const selectedAssessmentIds = parseAssessmentPeriodIds(selectedPeriod);

  const filteredRecords = allAttendanceRecords.filter((record) => {
    const attendance = record.attendance;
    const status = String(record.status || "").toLowerCase();
    return (
      (window.filterSelectionMatches?.(selectedYear, attendance.academic_year_id, ["all"]) ?? (Boolean(selectedYear) && String(attendance.academic_year_id) === selectedYear)) &&
      (selectedSemester === "all" || getSemesterNumber(attendance.terms?.name) === Number(selectedSemester)) &&
      (window.filterSelectionMatches?.(selectedClass, attendance.class_id, ["all"]) ?? (Boolean(selectedClass) && String(attendance.class_id) === selectedClass)) &&
      (window.filterSelectionMatches?.(selectedSubject, attendance.subject_id) ?? (selectedSubject === "all" || String(attendance.subject_id) === selectedSubject)) &&
      (selectedPeriod === "all" || selectedAssessmentIds.includes(String(attendance.assessment_id || attendance.assessments?.id))) &&
      (selectedStatus === "all" || status === selectedStatus.toLowerCase())
    );
  });

  const filteredHistoricalSummaries = allHistoricalAttendanceSummaries.filter((summary) => {
    if (selectedSubject !== "all") return false;
    const matchesYear = window.filterSelectionMatches?.(selectedYear, summary.academic_year_id, ["all"]) ?? (Boolean(selectedYear) && String(summary.academic_year_id) === selectedYear);
    const matchesSemester = selectedSemester === "all" || getSemesterNumber(summary.terms?.name) === Number(selectedSemester);
    const matchesClass = window.filterSelectionMatches?.(selectedClass, summary.class_id, ["all"]) ?? (Boolean(selectedClass) && String(summary.class_id) === selectedClass);
    const matchesPeriod = selectedPeriod === "all" || selectedAssessmentIds.includes(String(summary.assessment_id || summary.assessments?.id));
    if (!matchesYear || !matchesSemester || !matchesClass || !matchesPeriod) return false;
    const presentCount = Math.max(0, Number(summary.present_count) || 0);
    const absentCount = Math.max(0, Number(summary.absent_count) || 0);
    if (selectedStatus === "present") return presentCount > 0;
    if (selectedStatus === "absent") return absentCount > 0;
    return presentCount > 0 || absentCount > 0;
  });

  const sortedRecords = sortAttendanceRecordsNewestFirst(filteredRecords);
  const sortedHistoricalSummaries = sortHistoricalAttendanceNewestFirst(filteredHistoricalSummaries);

  calculateOverviewStats(sortedRecords, sortedHistoricalSummaries, selectedStatus);
  renderSubjectCards(sortedRecords, sortedHistoricalSummaries);
  renderAttendanceHistory(sortedRecords, sortedHistoricalSummaries, selectedStatus);
}
