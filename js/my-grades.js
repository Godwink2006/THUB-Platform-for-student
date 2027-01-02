let cachedStudentGrades = [];
let cachedStudentGradeCreators = new Map();
let studentTerms = [];
let studentEnrollments = [];
let studentEnrollmentsLoaded = false;
let activeStudentClassId = "";
const MY_GRADES_CACHE_PAGE = "my-grades";
let gradesStudentId = null;
let gradesLoading = false;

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
  restoreCachedStudentGrades();
  document.getElementById("refreshStudentGrades")?.addEventListener("click", () => {
    void loadStudentGradeData({ refresh: true });
  });
  [
    "studentAcademicYearSelect",
    "studentTermSelect",
    "studentAssessmentSelect",
    "studentClassSelect",
    "studentSubjectSelect",
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", (event) => {
      if (event.target) {
        event.target.dataset.userSelected = "true";
      }
      renderSelectedStudentGrades();
    });
  });
  void loadStudentGradeData();
});

function cachedGradesMatchSession(cachedUserId) {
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

function restoreCachedStudentGrades() {
  const cached = window.studentPageCache?.readLast(MY_GRADES_CACHE_PAGE);
  if (
    !cached?.data ||
    cached.data.filterScope !== "active_defaults" ||
    cached.data.includesHistorical !== true ||
    !Array.isArray(cached.data.grades) ||
    !Array.isArray(cached.data.terms) ||
    !Array.isArray(cached.data.creators) ||
    !cachedGradesMatchSession(cached.userId)
  ) return false;

  gradesStudentId = cached.userId;
  cachedStudentGrades = cached.data.grades;
  studentTerms = cached.data.terms;
  studentEnrollments = Array.isArray(cached.data.enrollments) ? cached.data.enrollments : [];
  studentEnrollmentsLoaded = Array.isArray(cached.data.enrollments);
  cachedStudentGradeCreators = new Map(cached.data.creators);
  activeStudentClassId = String(cached.data.activeClassId || "");
  setupStudentGradeFilters();
  renderSelectedStudentGrades();
  return true;
}

function setGradesRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshStudentGrades", isRefreshing);
}

async function loadStudentGradeData(options = {}) {
  if (gradesLoading) return;
  gradesLoading = true;
  const refresh = options.refresh === true;
  if (refresh) setGradesRefreshState(true);
  const client = window.supabaseClient || supabaseClient;
  const reportContainer = document.getElementById("studentGradesReport");

  try {
    if (!client) throw new Error("The database client is unavailable.");
    const authCtx = await window.getAuthContext?.(refresh);
    const user = authCtx?.user || null;

    if (authCtx?.authError || !user) {
      throw new Error("Please sign in to view your grades.");
    }
    gradesStudentId = user.id;
    if (refresh) window.studentTransferHistoryIndex = null;
    const schoolId = authCtx?.profile?.school_id || "";

    let enrollmentQuery = client
      .from("student_enrollments")
      .select("academic_year_id, term_id, enrollment_status")
      .eq("student_id", user.id);
    if (schoolId) {
      enrollmentQuery = enrollmentQuery.eq("school_id", schoolId);
    }

    let historicalQuery = client
      .from("historical_subject_results")
      .select(`
        id,
        summary_id,
        school_id,
        student_id,
        academic_year_id,
        term_id,
        assessment_id,
        subject_id,
        score,
        maximum_marks,
        remarks,
        created_by,
        created_at,
        subjects ( id, name ),
        terms ( id, name, academic_year_id ),
        academic_years ( id, year_label, status ),
        assessments ( id, name, maximum_marks ),
        historical_academic_summaries!inner (
          id,
          class_id,
          notes,
          classes ( id, name, status, is_archived )
        )
      `)
      .eq("student_id", user.id)
      .order("created_at", { ascending: false });
    if (schoolId) {
      historicalQuery = historicalQuery.eq("school_id", schoolId);
    }

    const [
      { data: studentData },
      historyIndex,
      { data, error },
      historicalRes,
      { data: gradeCreators, error: gradeCreatorsError },
      termsRes,
      enrollmentsRes,
    ] = await Promise.all([
      client.from("students").select("class_id").eq("id", user.id).maybeSingle(),
      window.getStudentTransferHistoryIndex(client),
      client
        .from("grade_records")
        .select(`
          id,
          score,
          remarks,
          created_at,
          student_id,
          grades!inner (
            id,
            status,
            created_by,
            date_recorded,
            term_id,
            academic_year_id,
            assessment_id,
            class_id,
            subject_id,
            subjects ( id, name ),
            terms ( id, name, academic_year_id ),
            academic_years ( id, year_label, status ),
            assessments ( id, name, maximum_marks ),
            assessment_categories ( id, name, marks ),
            classes ( id, name, status, is_archived )
          )
        `)
        .eq("student_id", user.id)
        .eq("grades.status", "submitted")
        .order("created_at", { ascending: false }),
      historicalQuery,
      client.rpc("student_grade_creator_names"),
      schoolId
        ? client
            .from("terms")
            .select("id, name, academic_year_id")
            .eq("school_id", schoolId)
        : Promise.resolve({ data: null, error: null }),
      enrollmentQuery,
    ]);

    if (error) throw error;
    if (historicalRes?.error) {
      console.warn("Could not load historical subject results:", historicalRes.error);
    }
    activeStudentClassId = studentData?.class_id ? String(studentData.class_id) : "";
    const historicalGradeIds = historyIndex?.recordIds?.grade || new Set();

    const liveGrades = (data || [])
      .filter((record) => !historicalGradeIds.has(String(record.id)))
      .map((record) => ({
        ...record,
        grades: getOneRelation(record.grades),
      }))
      .filter((record) => record.grades);

    const historicalSubjectGrades = (historicalRes?.error ? [] : (historicalRes?.data || []))
      .map((row) => {
        const summary = getOneRelation(row.historical_academic_summaries);
        const assessment = getOneRelation(row.assessments);
        const maxMarks = row.maximum_marks ?? assessment?.maximum_marks ?? null;
        return {
          id: `historical:${row.id}`,
          score: row.score,
          remarks: row.remarks || summary?.notes || null,
          created_at: row.created_at,
          student_id: row.student_id,
          isHistorical: true,
          grades: {
            id: `historical-summary:${row.summary_id || row.id}`,
            status: "submitted",
            created_by: row.created_by || null,
            date_recorded: row.created_at,
            term_id: row.term_id,
            academic_year_id: row.academic_year_id,
            assessment_id: row.assessment_id,
            class_id: summary?.class_id || null,
            subject_id: row.subject_id,
            subjects: getOneRelation(row.subjects),
            terms: getOneRelation(row.terms),
            academic_years: getOneRelation(row.academic_years),
            assessments: assessment,
            assessment_categories: {
              id: "historical-summary",
              name: assessment?.name ? `${assessment.name} (Historical)` : "Historical Record",
              marks: maxMarks,
            },
            classes: getOneRelation(summary?.classes),
          },
        };
      });

    cachedStudentGrades = sortStudentGradesNewestFirst([
      ...liveGrades,
      ...historicalSubjectGrades,
    ]);

    cachedStudentGradeCreators = new Map();
    if (gradeCreatorsError) {
      console.warn("Could not load grade author names:", gradeCreatorsError);
      // Keep teacher names available on deployments before the new creator
      // lookup function has been installed.
      const gradeClassIds = [
        ...new Set(
          cachedStudentGrades
            .map((record) => record.grades.class_id)
            .filter(Boolean)
            .map(String),
        ),
      ];
      const teacherNameResults = await Promise.all(
        gradeClassIds.map((classId) =>
          client.rpc("student_timetable_teacher_names", { p_class_id: classId }),
        ),
      );
      for (const result of teacherNameResults) {
        if (result.error) {
          console.warn("Could not load assigned teacher names for grades:", result.error);
          continue;
        }
        for (const teacher of result.data || []) {
          if (teacher?.teacher_id && teacher.full_name) {
            cachedStudentGradeCreators.set(String(teacher.teacher_id), {
              full_name: teacher.full_name,
              role: "teacher",
            });
          }
        }
      }
    } else {
      for (const creator of gradeCreators || []) {
        if (creator?.creator_id && creator.full_name) {
          cachedStudentGradeCreators.set(String(creator.creator_id), {
            full_name: creator.full_name,
            role: creator.author_role || "staff",
          });
        }
      }
    }

    if (!enrollmentsRes?.error) {
      studentEnrollments = enrollmentsRes?.data || [];
      studentEnrollmentsLoaded = true;
    }

    const gradeYearIds = [
      ...new Set(
        cachedStudentGrades
          .map((record) => record.grades.academic_year_id)
          .filter(Boolean)
          .map(String),
      ),
    ];

    studentTerms = [];
    if (Array.isArray(termsRes?.data) && !termsRes?.error) {
      studentTerms = termsRes.data;
    } else if (gradeYearIds.length) {
      const { data: terms, error: termsError } = await client
        .from("terms")
        .select("id, name, academic_year_id")
        .in("academic_year_id", gradeYearIds);

      if (termsError) {
        console.error("Error loading semester labels:", termsError);
        studentTerms = cachedStudentGrades
          .map((record) => getOneRelation(record.grades.terms))
          .filter(Boolean);
      } else {
        studentTerms = terms || [];
      }
    }

    await window.studentPageCache?.write(MY_GRADES_CACHE_PAGE, user.id, {
      grades: cachedStudentGrades,
      terms: studentTerms,
      enrollments: studentEnrollments,
      creators: [...cachedStudentGradeCreators.entries()],
      activeClassId: activeStudentClassId,
      filterScope: "active_defaults",
      includesHistorical: true,
    });
    setupStudentGradeFilters();
    renderSelectedStudentGrades();
  } catch (error) {
    console.error("Error initializing My Grades:", error);
    showToast(
      window.getSupabaseErrorMessage?.(error, "Could not load your grades. Refresh the page or try again."),
      "error",
    );
    if (reportContainer) {
      if (!cachedStudentGrades.length) {
        reportContainer.innerHTML = `
          <p class="grades-state grades-state-error">
            ${escapeHTML(error.message || "Could not load your grades. Refresh the page or try again.")}
          </p>`;
      }
    }
  } finally {
    gradesLoading = false;
    if (refresh) await window.finishStudentRefreshButton?.("refreshStudentGrades");
  }
}

function isGradeEntityActive(entity, { checkArchived = false } = {}) {
  if (!entity) return false;
  if (checkArchived && entity.is_archived === true) return false;
  return String(entity.status || "").trim().toLowerCase() === "active";
}

function getDefaultActiveSemester(records, selectedYear, selectedClass) {
  const matchingRecords = (records || []).filter((record) => {
    const grade = record.grades;
    if (!grade) return false;
    const yearMatches = !selectedYear || (window.filterSelectionMatches?.(selectedYear, grade.academic_year_id) ?? String(grade.academic_year_id) === selectedYear);
    const classMatches = !selectedClass || (window.filterSelectionMatches?.(selectedClass, grade.class_id) ?? String(grade.class_id) === selectedClass);
    return yearMatches && classMatches;
  });

  const candidates = matchingRecords.length ? matchingRecords : (records || []);
  const sorted = [...candidates].sort((a, b) => {
    const aTime = new Date(a.grades?.date_recorded || a.created_at || 0).getTime();
    const bTime = new Date(b.grades?.date_recorded || b.created_at || 0).getTime();
    return bTime - aTime;
  });

  for (const record of sorted) {
    const grade = record.grades;
    if (!grade) continue;
    const matchedTerm = studentTerms.find((t) => String(t.id) === String(grade.term_id)) || getOneRelation(grade.terms);
    const semester = getSemesterNumber(matchedTerm?.name);
    if (semester === 1 || semester === 2) return String(semester);
  }
  return "1";
}

function setupStudentGradeFilters() {
  const yearSelect = document.getElementById("studentAcademicYearSelect");
  const assessmentSelect = document.getElementById("studentAssessmentSelect");
  const classSelect = document.getElementById("studentClassSelect");
  const subjectSelect = document.getElementById("studentSubjectSelect");
  const years = new Map();
  const activeYearIds = new Set();
  const assessments = new Map();
  const classes = new Map();
  const currentStudentClassIds = new Set();
  const fallbackActiveClassIds = new Set();
  const subjects = new Map();

  cachedStudentGrades.forEach((record) => {
    const grade = record.grades;
    const year = getOneRelation(grade.academic_years);
    const assessment = getOneRelation(grade.assessments);
    const schoolClass = getOneRelation(grade.classes);
    const subject = getOneRelation(grade.subjects);
    if (year?.id) {
      const yearId = String(year.id);
      years.set(yearId, year.year_label || "Academic year");
      if (isGradeEntityActive(year)) activeYearIds.add(yearId);
    }
    if (assessment?.id) assessments.set(String(assessment.id), assessment.name || "Assessment");
    if (schoolClass?.id) {
      const classId = String(schoolClass.id);
      classes.set(classId, schoolClass.name || "Class");
      if (activeStudentClassId && classId === String(activeStudentClassId)) {
        currentStudentClassIds.add(classId);
      } else if (isGradeEntityActive(schoolClass, { checkArchived: true })) {
        fallbackActiveClassIds.add(classId);
      }
    }
    if (subject?.id) subjects.set(String(subject.id), subject.name || "Subject");
  });

  fillFilterSelect(yearSelect, "Academic Year", years, {
    includeAllOption: false,
    activeIds: activeYearIds,
    sortDesc: true,
  });
  setAssessmentPeriodOptions(assessmentSelect, [...assessments.entries()].map(([id, name]) => ({ id, name })), "All Assessment Periods");
  fillFilterSelect(classSelect, "Class", classes, {
    includeAllOption: false,
    activeIds: currentStudentClassIds.size ? currentStudentClassIds : fallbackActiveClassIds,
  });
  fillFilterSelect(subjectSelect, "All Subjects", subjects, { includeAllOption: true });
  const termSelect = document.getElementById("studentTermSelect");
  if (termSelect) {
    const selectedTerm = termSelect.value;
    const hasUserSelectedTerm = termSelect.dataset.userSelected === "true";
    termSelect.innerHTML = '<option value="">All Semesters</option><option value="1">1st Semester</option><option value="2">2nd Semester</option>';
    if (hasUserSelectedTerm && (selectedTerm === "" || selectedTerm === "1" || selectedTerm === "2")) {
      termSelect.value = selectedTerm;
    } else {
      termSelect.value = "";
    }
  }
}

function fillFilterSelect(select, placeholder, values, optionsConfig = {}) {
  if (!select) return;
  const { includeAllOption = true, activeIds = new Set(), sortDesc = false } = optionsConfig;
  const selectedValue = select.value;
  const hasUserSelected = select.dataset.userSelected === "true";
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
    placeholderOption.value = "";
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

  if (hasUserSelected && (selectedValue === "" ? includeAllOption : options.some((option) => option.value === selectedValue))) {
    select.value = selectedValue;
  } else if (!includeAllOption && options.length) {
    const activeOption = options.find((option) => isOptionActive(option));
    select.value = (activeOption || options[0]).value;
  } else if (includeAllOption && options.some((option) => option.value === selectedValue)) {
    select.value = selectedValue;
  } else if (includeAllOption) {
    select.value = "";
  }
}

async function loadStudentStatusForTerm(studentId, academicYearId, termId) {
  const badge = document.getElementById("studentStatusBadge");
  if (!badge) return;

  if (!termId) {
    badge.textContent = "No term";
    badge.className = "status-badge normal";
    return;
  }

  if (studentEnrollmentsLoaded) {
    const matched = studentEnrollments.find(
      (enrollment) =>
        (window.filterSelectionMatches?.(academicYearId, enrollment.academic_year_id, []) ??
          String(enrollment.academic_year_id) === String(academicYearId)) &&
        String(enrollment.term_id) === String(termId),
    );
    const status = matched?.enrollment_status || "Normal";
    badge.textContent = status;
    badge.className = `status-badge ${String(status).toLowerCase()}`;
    return;
  }

  try {
    const client = window.supabaseClient || supabaseClient;
    const { data, error } = await client
      .from("student_enrollments")
      .select("enrollment_status")
      .eq("student_id", studentId)
      .eq("academic_year_id", academicYearId)
      .eq("term_id", termId)
      .maybeSingle();

    if (error) throw error;

    const status = data?.enrollment_status || "Normal";
    badge.textContent = status;
    badge.className = `status-badge ${String(status).toLowerCase()}`;
  } catch (error) {
    console.error("Error loading term status:", error);
    const message = window.getSupabaseErrorMessage?.(error, "Unavailable");
    badge.textContent = "Error";
    badge.title = message;
    badge.className = "status-badge status-error";
    showToast(message, "error");
  }
}

function getGradeRecordTime(value) {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function getGradeAssessmentOrder(name) {
  const match = String(name || "").match(/\b([1-6])(?:st|nd|rd|th)?\b/i);
  return match ? Number(match[1]) : 0;
}

function sortStudentGradesNewestFirst(records) {
  return [...(records || [])].sort((a, b) => {
    const aRecorded = getGradeRecordTime(a?.grades?.date_recorded || a?.created_at);
    const bRecorded = getGradeRecordTime(b?.grades?.date_recorded || b?.created_at);
    if (bRecorded !== aRecorded) return bRecorded - aRecorded;

    const aCreated = getGradeRecordTime(a?.created_at);
    const bCreated = getGradeRecordTime(b?.created_at);
    if (bCreated !== aCreated) return bCreated - aCreated;

    const periodDiff =
      getGradeAssessmentOrder(getOneRelation(b?.grades?.assessments)?.name) -
      getGradeAssessmentOrder(getOneRelation(a?.grades?.assessments)?.name);
    if (periodDiff !== 0) return periodDiff;

    return String(b?.id || "").localeCompare(String(a?.id || ""), undefined, {
      numeric: true,
    });
  });
}

async function renderSelectedStudentGrades() {
  const reportContainer = document.getElementById("studentGradesReport");
  const yearId = document.getElementById("studentAcademicYearSelect")?.value || "";
  const semesterValue = document.getElementById("studentTermSelect")?.value || "";
  const semesterNumber = Number(semesterValue);
  const assessmentId = document.getElementById("studentAssessmentSelect")?.value || "";
  const assessmentIds = parseAssessmentPeriodIds(assessmentId);
  const classId = document.getElementById("studentClassSelect")?.value || "";
  const subjectId = document.getElementById("studentSubjectSelect")?.value || "";

  if (!reportContainer) return;

  try {
    const records = sortStudentGradesNewestFirst(
      cachedStudentGrades.filter((record) => {
        const grade = record.grades;
        const term = getOneRelation(grade.terms);
        const matchesYear = window.filterSelectionMatches?.(yearId, grade.academic_year_id) ?? (!yearId || String(grade.academic_year_id) === String(yearId));
        const matchesSemester = ![1, 2].includes(semesterNumber) || getSemesterNumber(term?.name) === semesterNumber;
        const matchesAssessment = !assessmentIds.length || assessmentIds.includes(String(grade.assessment_id));
        const matchesClass = window.filterSelectionMatches?.(classId, grade.class_id) ?? (!classId || String(grade.class_id) === String(classId));
        const matchesSubject = window.filterSelectionMatches?.(subjectId, grade.subject_id) ?? (!subjectId || String(grade.subject_id) === String(subjectId));

        return (
          matchesYear &&
          matchesSemester &&
          matchesAssessment &&
          matchesClass &&
          matchesSubject
        );
      }),
    );

    if (!records.length) {
      reportContainer.innerHTML = `
        <p class="grades-state">
          ${cachedStudentGrades.length ? "No published grades match the selected filters." : "No published grades are available yet."}
        </p>`;
    } else {
      const grouped = new Map();
      records.forEach((record) => {
        const grade = record.grades;
        const subject = getOneRelation(grade.subjects);
        const category = getOneRelation(grade.assessment_categories);
        const subjectName = subject?.name || "General Subject";
        const categoryName = category?.name || "Assessment";

        if (!grouped.has(subjectName)) grouped.set(subjectName, []);
        grouped.get(subjectName).push({
          categoryName,
          score: record.score,
          weight: category?.marks ?? "-",
          creatorId: grade.created_by ? String(grade.created_by) : null,
          isHistorical: Boolean(record.isHistorical),
        });
      });

      let html = renderStudentGradesStats(records);
      grouped.forEach((items, subjectName) => {
        let subjectScoreTotal = 0;
        let subjectMaxTotal = 0;
        let hasNumericScores = false;
        items.forEach((item) => {
          const scoreNum = Number(item.score);
          const weightNum = Number(item.weight);
          if (Number.isFinite(scoreNum) && Number.isFinite(weightNum) && weightNum > 0) {
            subjectScoreTotal += scoreNum;
            subjectMaxTotal += weightNum;
            hasNumericScores = true;
          }
        });
        const subjectSummaryText = hasNumericScores
          ? `${Number(subjectScoreTotal.toFixed(2))} / ${Number(subjectMaxTotal.toFixed(2))}`
          : `${items.length} ${items.length === 1 ? "grade" : "grades"}`;

        html += `
          <div class="card grade-subject-card">
            <div class="grade-subject-header">
              <h3>${escapeHTML(subjectName)}</h3>
              <span class="grade-subject-badge">${escapeHTML(subjectSummaryText)}</span>
            </div>
            <div class="table-responsive">
              <table class="table">
                <thead>
                  <tr><th>Category</th><th>Score</th><th>Max Marks</th><th>Entered by</th></tr>
                </thead>
                <tbody>
                  ${items.map((item) => `
                    <tr>
                      <td>${escapeHTML(item.categoryName)}</td>
                      <td><strong>${item.score ?? "N/A"}</strong></td>
                      <td>${item.weight}</td>
                      <td>${renderStudentGradeAuthor(cachedStudentGradeCreators.get(item.creatorId), item.creatorId, item.isHistorical)}</td>
                    </tr>`).join("")}
                </tbody>
              </table>
            </div>
          </div>
        `;
      });

      reportContainer.innerHTML = html;
    }

    if (yearId && [1, 2].includes(semesterNumber) && gradesStudentId) {
      const selectedTerm = studentTerms.find(
        (term) =>
          window.filterSelectionMatches?.(yearId, term.academic_year_id) &&
          getSemesterNumber(term.name) === semesterNumber,
      );
      void loadStudentStatusForTerm(
        gradesStudentId,
        selectedTerm?.academic_year_id || yearId,
        selectedTerm?.id,
      );
    } else {
      const badge = document.getElementById("studentStatusBadge");
      if (badge) {
        badge.textContent = "Multiple periods";
        badge.className = "status-badge normal";
      }
    }
  } catch (error) {
    console.error("Error loading student grades:", error);
    showToast(
      window.getSupabaseErrorMessage?.(error, "Could not load grades."),
      "error",
    );
    reportContainer.innerHTML = `
      <p class="grades-state grades-state-error">
        Failed to load grades: ${escapeHTML(error.message || "Unknown error")}
      </p>`;
  }
}

function renderStudentGradeAuthor(profile, profileId, isHistorical = false) {
  if (!profile) {
    if (isHistorical) {
      return `<span><strong>Historical Record</strong><small class="grade-author-meta">Prior assessment entry</small></span>`;
    }
    return `<span class="table-muted">${profileId ? "Name unavailable" : "Unknown"}</span>`;
  }

  const name = escapeHTML(profile.full_name || "Unknown");
  const role = profile.role
    ? escapeHTML(String(profile.role).charAt(0).toUpperCase() + String(profile.role).slice(1).toLowerCase())
    : "";
  const staffId = profile.teachers?.staff_id
    ? escapeHTML(profile.teachers.staff_id)
    : "";
  const details = [role, staffId].filter(Boolean).join(" · ");

  return `<span><strong>${name}</strong>${details ? `<small class="grade-author-meta">${details}</small>` : ""}</span>`;
}

function renderStudentGradesStats(records) {
  let totalScore = 0;
  let totalMax = 0;
  let validCount = 0;
  let passedCount = 0;
  let sumPercentages = 0;

  records.forEach((rec) => {
    const grade = rec.grades || {};
    const category = getOneRelation(grade.assessment_categories) || {};
    const score = Number(rec.score);
    const categoryMax = Number(category.marks);

    if (Number.isFinite(score)) {
      totalScore += score;
    }
    if (Number.isFinite(categoryMax) && categoryMax > 0) {
      totalMax += categoryMax;
      if (Number.isFinite(score)) {
        const percentage = (score / categoryMax) * 100;
        sumPercentages += percentage;
        validCount++;
        if (percentage >= 70) passedCount++;
      }
    }
  });

  const avgPct = validCount
    ? totalMax > 0
      ? (totalScore / totalMax) * 100
      : sumPercentages / validCount
    : 0;

  const letterGrade =
    avgPct >= 90
      ? "A"
      : avgPct >= 80
        ? "B"
        : avgPct >= 70
          ? "C"
          : avgPct >= 60
            ? "D"
            : "F";

  const gradeClass =
    avgPct >= 80 ? "text-green" : avgPct >= 70 ? "text-amber" : "text-red";

  return `
    <div class="stats-grid">
      <div class="stat-card stat-card--avg">
        <div class="stat-card-top">
          <span class="stat-label">Average Category Score</span>
          <span class="stat-icon stat-icon--avg" aria-hidden="true">
            <i class="fa-solid fa-chart-line"></i>
          </span>
        </div>
        <span class="stat-value ${gradeClass}">${validCount > 0 ? avgPct.toFixed(1) + "%" : "-"}</span>
        <span class="stat-sub">${validCount > 0 ? `Grade ${letterGrade} performance` : "No scores yet"}</span>
      </div>
      <div class="stat-card stat-card--points">
        <div class="stat-card-top">
          <span class="stat-label">Total Points</span>
          <span class="stat-icon stat-icon--points" aria-hidden="true">
            <i class="fa-solid fa-star"></i>
          </span>
        </div>
        <span class="stat-value text-blue">${Number(totalScore.toFixed(2))}${totalMax > 0 ? ` <small class="stat-max-sub">/ ${Number(totalMax.toFixed(2))}</small>` : ""}</span>
        <span class="stat-sub">Cumulative marks scored</span>
      </div>
      <div class="stat-card stat-card--count">
        <div class="stat-card-top">
          <span class="stat-label">Assessment Categories</span>
          <span class="stat-icon stat-icon--count" aria-hidden="true">
            <i class="fa-solid fa-list-check"></i>
          </span>
        </div>
        <span class="stat-value">${validCount}</span>
        <span class="stat-sub">${validCount > 0 ? `${passedCount} of ${validCount} passed (≥70%)` : "Recorded grades"}</span>
      </div>
    </div>
  `;
}

