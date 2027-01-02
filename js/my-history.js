let myTransferHistory = [];
let myHistoryRows = [];
const MY_HISTORY_CACHE_PAGE = "my-history";
let historyAccessLoading = false;

document.addEventListener("DOMContentLoaded", async () => {
  await window.studentPageCache?.ready;
  restoreCachedTransferHistory();
  document.getElementById("refreshTransferHistory")?.addEventListener("click", () => {
    void loadMyTransferHistory({ refresh: true });
  });
  void loadMyTransferHistory();
});

const HISTORY_TYPE_ORDER = ["attendance", "grade", "fee", "payment"];

const HISTORY_TYPE_LABELS = {
  attendance: "Attendance",
  grade: "Grades",
  fee: "Fees",
  payment: "Payments",
};

function cachedHistoryMatchesSession(cachedUserId) {
  if (!cachedUserId) return false;
  try {
    return Object.keys(localStorage).some((key) => {
      if (!key.startsWith("sb-") || !key.endsWith("-auth-token")) return false;
      try {
        const session = JSON.parse(localStorage.getItem(key) || "null");
        return session?.user?.id === cachedUserId;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function restoreCachedTransferHistory() {
  const cached = window.studentPageCache?.readLast(MY_HISTORY_CACHE_PAGE);
  if (
    !cached?.data ||
    !Array.isArray(cached.data.transfers) ||
    !cachedHistoryMatchesSession(cached.userId)
  ) return false;

  myTransferHistory = cached.data.transfers;
  myHistoryRows = flattenHistoryRows(myTransferHistory);
  bindHistoryFilters();
  buildHistoryFilters();
  renderHistoryTables();
  return true;
}

function setHistoryRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshTransferHistory", isRefreshing);
}

async function loadMyTransferHistory(options = {}) {
  if (historyAccessLoading) return;
  const refresh = options.refresh === true;
  historyAccessLoading = true;
  if (refresh) setHistoryRefreshState(true);

  const container = document.getElementById("transferHistoryList");
  const client = window.supabaseClient;
  if (!container || !client) {
    historyAccessLoading = false;
    if (refresh) setHistoryRefreshState(false);
    return;
  }

  try {
    if (refresh) window.studentTransferHistoryIndex = null;
    const historyIndex = await window.getStudentTransferHistoryIndex(client);
    const userId = historyIndex.userId;
    const transfers = historyIndex.transfers.filter(
      (transfer) => String(transfer.source_school_id || "").toLowerCase() !== historyIndex.currentSchoolId,
    );
    myTransferHistory = await enrichStudentHistory(transfers, client);
    myHistoryRows = flattenHistoryRows(myTransferHistory);
    bindHistoryFilters();
    buildHistoryFilters();
    await window.studentPageCache?.write(MY_HISTORY_CACHE_PAGE, userId, {
      transfers: myTransferHistory,
    });
    renderHistoryTables();
  } catch (error) {
    console.error("Could not load transfer history:", error);
    window.studentPageCache?.clearLast(MY_HISTORY_CACHE_PAGE);
    myTransferHistory = [];
    myHistoryRows = [];
    const message = escapeHistoryHtml(window.getSupabaseErrorMessage?.(error, "History could not be loaded. Refresh the page or contact your school administrator."));
    container.innerHTML =
      `<div class="history-empty history-error"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i><h2>History could not be loaded</h2><p>${message}</p></div>`;
  } finally {
    historyAccessLoading = false;
    if (refresh) await window.finishStudentRefreshButton?.("refreshTransferHistory");
  }
}

function historyRecordNeedsEnrichment(type, record) {
  const snapshot =
    record?.record_snapshot && typeof record.record_snapshot === "object"
      ? record.record_snapshot
      : {};
  const hasClass = Boolean(snapshot.history_class_name || snapshot.class_name);
  const hasYear = Boolean(snapshot.history_academic_year || snapshot.academic_year || snapshot.year_label);
  const hasTerm = Boolean(snapshot.history_term_name || snapshot.term_name || snapshot.term);

  if (type === "grade") {
    return !hasClass || !hasYear || !hasTerm || !snapshot.subject_name || !snapshot.assessment_name;
  }
  if (type === "attendance") {
    const hasPeriodTime = Boolean(
      snapshot.period_time ||
        snapshot.period_start_time ||
        snapshot.period_end_time ||
        snapshot.start_time ||
        snapshot.end_time,
    );
    return (
      !hasClass ||
      !hasYear ||
      !hasTerm ||
      !snapshot.subject_name ||
      (!hasPeriodTime && Boolean(snapshot.period_name || snapshot.period_id))
    );
  }
  if (type === "fee") {
    return !hasClass || !hasYear || !hasTerm;
  }
  return false;
}

async function enrichStudentHistory(transfers, client) {
  const records = transfers.flatMap((transfer) => Array.isArray(transfer.records) ? transfer.records : []);
  const idsByType = new Map();
  for (const record of records) {
    const type = normalizeRecordType(record.record_type);
    if (!historyRecordNeedsEnrichment(type, record)) continue;
    const id = record.record_snapshot?.id || record.source_record_id;
    if (id) {
      if (!idsByType.has(type)) idsByType.set(type, []);
      idsByType.get(type).push(String(id));
    }
  }

  if (!idsByType.size) return transfers;

  const lookups = await Promise.all([
    loadHistoryLookup(client, "grade", idsByType.get("grade"), `id, student_id, score, created_at, grades!inner(id, status, school_id, academic_year_id, term_id, class_id, subject_id, assessment_id, date_recorded, created_by, classes(id, name), subjects(id, name), terms(id, name), schools:school_id(id, school_name), academic_years(id, year_label), assessments(id, name, maximum_marks), assessment_categories(id, name, marks))`),
    loadHistoryLookup(client, "attendance", idsByType.get("attendance"), `id, status, created_at, student_id, attendance_id, attendance!inner(id, date, school_id, academic_year_id, term_id, class_id, subject_id, period_id, teacher_id, classes(name), academic_years(id, year_label), terms(id, name), subjects(name), periods(name, start_time, end_time), schools:school_id(id, school_name), profiles:teacher_id(full_name, role, teachers(staff_id)))`),
    loadHistoryLookup(client, "fee", idsByType.get("fee"), `id, student_id, school_id, total_fees, total_paid, balance, currency_code, status, fee_breakdown, created_at, class_id, academic_year_id, term_id, classes(id, name), academic_years(id, year_label), terms(id, name)`),
  ]);

  const byType = new Map(lookups.map(({ type, rows }) => [type, new Map(rows.map((row) => [String(row.id), row]))]));
  return transfers.map((transfer) => ({
    ...transfer,
    records: (transfer.records || []).map((record) => {
      const type = normalizeRecordType(record.record_type);
      const id = record.record_snapshot?.id || record.source_record_id;
      const live = byType.get(type)?.get(String(id));
      if (!live) return record;
      const liveLabels = Object.fromEntries(
        Object.entries(historyLabels(type, live)).filter(([, value]) => value !== undefined && value !== null && value !== ""),
      );
      return {
        ...record,
        record_snapshot: { ...record.record_snapshot, ...liveLabels },
      };
    }),
  }));
}

async function loadHistoryLookup(client, type, ids, selection) {
  if (!ids?.length) return { type, rows: [] };
  const table = type === "grade" ? "grade_records" : type === "attendance" ? "attendance_records" : "student_fees";
  const { data, error } = await client.from(table).select(selection).in("id", [...new Set(ids)]);
  if (error) {
    console.warn(`[v0] Could not enrich ${type} history records:`, error.message);
    return { type, rows: [] };
  }
  return { type, rows: data || [] };
}

function historyLabels(type, row) {
  if (type === "grade") return {
    score: row.score, created_at: row.created_at,
    school_name: row.grades?.schools?.school_name, class_name: row.grades?.classes?.name,
    subject_name: row.grades?.subjects?.name, assessment_name: row.grades?.assessments?.name,
    max_marks: row.grades?.assessments?.maximum_marks ?? row.grades?.assessments?.max_marks,
    maximum_marks: row.grades?.assessments?.maximum_marks ?? row.grades?.assessments?.max_marks,
    assessment_category: row.grades?.assessment_categories?.name ?? row.grades?.assessment_categories?.category_name,
    category_name: row.grades?.assessment_categories?.name ?? row.grades?.assessment_categories?.category_name,
    term_name: row.grades?.terms?.name, academic_year: row.grades?.academic_years?.year_label,
  };
  if (type === "attendance") {
    const periodObj = row.attendance?.periods ?? row.attendance?.period ?? null;
    return {
      status: row.status, created_at: row.created_at, date: row.attendance?.date,
      school_name: row.attendance?.schools?.school_name, subject_name: row.attendance?.subjects?.name,
      period_name: periodObj?.name,
      period_start_time: periodObj?.start_time,
      period_end_time: periodObj?.end_time,
      term_name: row.attendance?.terms?.name,
      academic_year: row.attendance?.academic_years?.year_label, class_name: row.attendance?.classes?.name,
      teacher_name: row.attendance?.profiles?.full_name,
    };
  }
  return {
    total_fees: row.total_fees, total_paid: row.total_paid, balance: row.balance, currency_code: row.currency_code, status: row.status,
    fee_breakdown: row.fee_breakdown, class_name: row.classes?.name,
    term_name: row.terms?.name, academic_year: row.academic_years?.year_label,
  };
}

function renderTransfer(transfer) {
  const records = Array.isArray(transfer.records) ? transfer.records : [];
  const recordGroups = new Map();
  for (const record of records) {
    const type = normalizeRecordType(record.record_type);
    if (!recordGroups.has(type)) recordGroups.set(type, []);
    recordGroups.get(type).push(record);
  }

  const recordSections = [...recordGroups.entries()].map(([type, items]) => {
    const definition = HISTORY_RECORDS[type] || {
      title: humanize(type),
      icon: "fa-file-lines",
    };
    return `
      <section class="history-group" aria-label="${escapeHistoryHtml(definition.title)} records">
        <h3><i class="fa-solid ${definition.icon}" aria-hidden="true"></i>${escapeHistoryHtml(definition.title)} <span>${items.length}</span></h3>
        <div class="history-record-list">${items.map((item) => renderRecord(item, type)).join("")}</div>
      </section>
    `;
  }).join("");

  return `
    <article class="transfer-history-card">
      <div class="transfer-card-heading">
        <div>
          <span class="history-eyebrow">Previous school</span>
          <h2>${escapeHistoryHtml(transfer.source_school_name || "School name unavailable")}</h2>
        </div>
        <span class="history-date"><i class="fa-regular fa-calendar" aria-hidden="true"></i>${escapeHistoryHtml(formatHistoryDate(transfer.completed_at, { dateOnly: true }))}</span>
      </div>
      <p class="transfer-source">Transfer completed ${escapeHistoryHtml(formatHistoryDate(transfer.completed_at))}${transfer.source_student_code ? ` · Student ID ${escapeHistoryHtml(transfer.source_student_code)}` : ""}</p>
      ${recordSections || '<p class="history-state">No source records were captured for this transfer.</p>'}
    </article>
  `;
}

function flattenHistoryRows(transfers) {
  const rows = [];
  for (const transfer of transfers) {
    const transferRecords = Array.isArray(transfer.records)
      ? transfer.records
      : [];
    const feeSnapshotById = new Map(
      transferRecords
        .filter((record) => normalizeRecordType(record.record_type) === "fee")
        .map((record) => {
          const snapshot = record.record_snapshot || {};
          const feeId = snapshot.id || record.source_record_id;
          return [String(feeId || ""), snapshot];
        })
        .filter(([feeId]) => Boolean(feeId)),
    );
    const schoolId = String(
      transfer.source_school_id || transfer.source_school_name || "",
    );
    const schoolName = transfer.source_school_name || "Previous school";
    const transferDate = transfer.completed_at || null;
    const studentCode = transfer.source_student_code || "";

    for (const record of transferRecords) {
      const type = normalizeRecordType(record.record_type);
      let snapshot =
        record.record_snapshot && typeof record.record_snapshot === "object"
          ? record.record_snapshot
          : {};
      const linkedFee =
        type === "payment" && snapshot.student_fee_id
          ? feeSnapshotById.get(String(snapshot.student_fee_id)) || null
          : null;
      if (linkedFee) {
        snapshot = {
          ...snapshot,
          currency_code: snapshot.currency_code || linkedFee.currency_code || null,
          history_academic_year_id:
            snapshot.history_academic_year_id || linkedFee.history_academic_year_id || "",
          academic_year_id:
            snapshot.academic_year_id || linkedFee.academic_year_id || "",
          history_academic_year:
            snapshot.history_academic_year || linkedFee.history_academic_year || "",
          academic_year:
            snapshot.academic_year || linkedFee.academic_year || linkedFee.year_label || "",
          history_class_id:
            snapshot.history_class_id || linkedFee.history_class_id || "",
          class_id: snapshot.class_id || linkedFee.class_id || "",
          history_class_name:
            snapshot.history_class_name || linkedFee.history_class_name || "",
          class_name: snapshot.class_name || linkedFee.class_name || "",
          history_term_id:
            snapshot.history_term_id || linkedFee.history_term_id || "",
          term_id: snapshot.term_id || linkedFee.term_id || "",
          history_term_name:
            snapshot.history_term_name || linkedFee.history_term_name || "",
          term_name: snapshot.term_name || linkedFee.term_name || linkedFee.term || "",
        };
      }
      const ctx = getHistoryContext(snapshot, schoolId, schoolName);
      const subjectName = pick(snapshot, ["subject_name", "subject"]);
      const assessmentName = pick(snapshot, [
        "assessment_name",
        "assessment",
        "assessment_period",
      ]);
      const statusLabel =
        type === "attendance"
          ? pick(snapshot, ["status", "attendance_status"])
          : type === "fee"
            ? pick(snapshot, ["status"])
            : type === "payment"
              ? pick(linkedFee || snapshot, ["status"])
              : "";

      rows.push({
        type,
        transfer,
        record,
        snapshot,
        schoolId: ctx.schoolId,
        schoolName: ctx.schoolName,
        yearId: ctx.yearId,
        yearName: ctx.yearName,
        classId: ctx.classId,
        className: ctx.className,
        termId: ctx.termId,
        termName: ctx.termName,
        subjectName,
        subjectKey: subjectName ? subjectName.trim().toLowerCase() : "",
        assessmentName,
        assessmentKey: assessmentName ? assessmentName.trim().toLowerCase() : "",
        statusLabel,
        statusKey: statusLabel ? statusLabel.trim().toLowerCase() : "",
        transferDate,
        studentCode,
        capturedAt: record.captured_at || null,
      });
    }
  }
  return rows;
}

function getHistoryContext(snapshot, schoolId, schoolName) {
  return {
    schoolId: schoolId || "",
    schoolName: schoolName || "Previous school",
    yearId: String(
      snapshot.history_academic_year_id || snapshot.academic_year_id || "",
    ),
    yearName: String(
      snapshot.history_academic_year ||
        snapshot.academic_year ||
        snapshot.year_label ||
        "",
    ),
    classId: String(snapshot.history_class_id || snapshot.class_id || ""),
    className: String(snapshot.history_class_name || snapshot.class_name || ""),
    termId: String(snapshot.history_term_id || snapshot.term_id || ""),
    termName: String(
      snapshot.history_term_name || snapshot.term_name || snapshot.term || "",
    ),
  };
}

function handleHistoryFilterChange() {
  buildHistoryFilters();
  renderHistoryTables();
}

function bindHistoryFilters() {
  [
    "historySearch",
    "historySchoolFilter",
    "historyYearFilter",
    "historyClassFilter",
    "historyTermFilter",
    "historyTypeFilter",
    "historySubjectFilter",
    "historyAssessmentFilter",
    "historyStatusFilter",
  ].forEach((id) => {
    const control = document.getElementById(id);
    if (!control || control.dataset.bound === "1") return;
    control.dataset.bound = "1";
    control.addEventListener(
      id === "historySearch" ? "input" : "change",
      id === "historySearch" ? renderHistoryTables : handleHistoryFilterChange,
    );
  });
}

function clearHistoryFilters() {
  [
    "historySchoolFilter",
    "historyYearFilter",
    "historyClassFilter",
    "historyTermFilter",
    "historySubjectFilter",
    "historyAssessmentFilter",
    "historyStatusFilter",
  ].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    const keepFirst =
      select.options[0]?.outerHTML || '<option value="">All</option>';
    select.innerHTML = keepFirst;
  });
  const count = document.getElementById("historyResultCount");
  if (count) count.textContent = "";
}

function syncRecordTypeSpecificFilterVisibility(selectedType) {
  const subjectGroup = document.getElementById("historySubjectFilterGroup");
  const assessmentGroup = document.getElementById("historyAssessmentFilterGroup");
  const statusGroup = document.getElementById("historyStatusFilterGroup");
  const subjectSelect = document.getElementById("historySubjectFilter");
  const assessmentSelect = document.getElementById("historyAssessmentFilter");
  const statusSelect = document.getElementById("historyStatusFilter");

  const showSubject = selectedType === "attendance" || selectedType === "grade";
  const showAssessment = selectedType === "grade";
  const showStatus =
    selectedType === "attendance" || selectedType === "fee_payment";

  if (subjectGroup) subjectGroup.hidden = !showSubject;
  if (assessmentGroup) assessmentGroup.hidden = !showAssessment;
  if (statusGroup) statusGroup.hidden = !showStatus;

  if (!showSubject && subjectSelect) subjectSelect.value = "";
  if (!showAssessment && assessmentSelect) assessmentSelect.value = "";
  if (!showStatus && statusSelect) statusSelect.value = "";

  return { showSubject, showAssessment, showStatus };
}

function buildHistoryFilters() {
  const selectedType = document.getElementById("historyTypeFilter")?.value || "";
  const { showSubject, showAssessment, showStatus } =
    syncRecordTypeSpecificFilterVisibility(selectedType);

  let filters = getHistoryFilterValues();

  const populateDependentFilters = () => {
    const schoolRows = myHistoryRows.filter((row) =>
      rowMatchesFilters(row, filters, "school"),
    );
    fillHistorySelect(
      "historySchoolFilter",
      collectOptions(schoolRows, "schoolId", "schoolName"),
      "All schools",
      filters.schoolId,
    );

    const yearRows = myHistoryRows.filter((row) =>
      rowMatchesFilters(row, filters, "year"),
    );
    fillHistorySelect(
      "historyYearFilter",
      collectOptions(yearRows, "yearId", "yearName"),
      "All academic years",
      filters.yearId,
      { sortDesc: true },
    );

    const classRows = myHistoryRows.filter((row) =>
      rowMatchesFilters(row, filters, "class"),
    );
    fillHistorySelect(
      "historyClassFilter",
      collectOptions(classRows, "classId", "className"),
      "All classes",
      filters.classId,
    );

    const termSelect = document.getElementById("historyTermFilter");
    if (termSelect) {
      const termRows = myHistoryRows.filter((row) =>
        rowMatchesFilters(row, filters, "term"),
      );
      const availableSemesters = new Set(
        termRows
          .map((row) => getSemesterNumber(row.termName))
          .filter((n) => n === 1 || n === 2),
      );
      const prevSemester = filters.semesterNumber ? String(filters.semesterNumber) : "";
      const semesterOptions = [
        '<option value="">All semesters</option>',
        availableSemesters.has(1) ? '<option value="1">1st Semester</option>' : "",
        availableSemesters.has(2) ? '<option value="2">2nd Semester</option>' : "",
      ].join("");
      termSelect.innerHTML = semesterOptions;
      termSelect.value =
        prevSemester && availableSemesters.has(Number(prevSemester))
          ? prevSemester
          : "";
    }

    const typeSelect = document.getElementById("historyTypeFilter");
    if (typeSelect) {
      const typeRows = myHistoryRows.filter((row) =>
        rowMatchesFilters(row, filters, "type"),
      );
      const availableTypes = new Set(typeRows.map((row) => row.type));
      const hasFeePayment =
        availableTypes.has("fee") || availableTypes.has("payment");
      const options = [
        '<option value="">All records</option>',
        hasFeePayment || filters.type === "fee_payment"
          ? '<option value="fee_payment">Fees &amp; Payments</option>'
          : "",
        availableTypes.has("attendance") || filters.type === "attendance"
          ? '<option value="attendance">Attendance</option>'
          : "",
        availableTypes.has("grade") || filters.type === "grade"
          ? '<option value="grade">Grades</option>'
          : "",
      ].join("");
      typeSelect.innerHTML = options;
      typeSelect.value = filters.type;
    }

    if (showSubject) {
      const subjectRows = myHistoryRows.filter((row) =>
        rowMatchesFilters(row, filters, "subject"),
      );
      fillHistorySelect(
        "historySubjectFilter",
        collectOptions(subjectRows, "subjectKey", "subjectName"),
        "All subjects",
        filters.subject,
      );
    }

    if (showAssessment) {
      const assessmentRows = myHistoryRows.filter((row) =>
        rowMatchesFilters(row, filters, "assessment"),
      );
      fillHistorySelect(
        "historyAssessmentFilter",
        collectOptions(assessmentRows, "assessmentKey", "assessmentName"),
        "All assessment periods",
        filters.assessment,
      );
    }

    if (showStatus) {
      const statusRows = myHistoryRows.filter((row) =>
        rowMatchesFilters(row, filters, "status"),
      );
      fillHistorySelect(
        "historyStatusFilter",
        collectOptions(statusRows, "statusKey", "statusLabel"),
        "All statuses",
        filters.status,
      );
    }
  };

  populateDependentFilters();
  const nextFilters = getHistoryFilterValues();
  if (
    nextFilters.schoolId !== filters.schoolId ||
    nextFilters.yearId !== filters.yearId ||
    nextFilters.classId !== filters.classId ||
    nextFilters.semesterNumber !== filters.semesterNumber ||
    nextFilters.subject !== filters.subject ||
    nextFilters.assessment !== filters.assessment ||
    nextFilters.status !== filters.status
  ) {
    filters = nextFilters;
    populateDependentFilters();
  }
}

function collectOptions(rows, idKey, labelKey) {
  const map = new Map();
  for (const row of rows) {
    const id = row[idKey];
    if (!id) continue;
    const label = row[labelKey] || String(id).slice(0, 8);
    if (!map.has(id)) map.set(id, label);
  }
  return map;
}

function fillHistorySelect(id, options, placeholder, selectedValue, config = {}) {
  const { sortDesc = false } = config;
  const select = document.getElementById(id);
  if (!select) return;
  const selected = selectedValue || "";
  const uniqueOptions = window.buildUniqueFilterOptions?.(options) || [];
  select.innerHTML =
    `<option value="">${escapeHistoryHtml(placeholder)}</option>` +
    uniqueOptions
      .sort((a, b) => {
        const compare = String(a.label).localeCompare(String(b.label), undefined, {
          sensitivity: "base",
          numeric: true,
        });
        return sortDesc ? -compare : compare;
      })
      .map(
        ({ value, label }) =>
          `<option value="${escapeHistoryHtml(value)}">${escapeHistoryHtml(label)}</option>`,
      )
      .join("");
  if (uniqueOptions.some((option) => option.value === selected)) select.value = selected;
  else select.value = "";
}

function getHistoryFilterValues() {
  return {
    search:
      document.getElementById("historySearch")?.value.trim().toLowerCase() ||
      "",
    schoolId: document.getElementById("historySchoolFilter")?.value || "",
    yearId: document.getElementById("historyYearFilter")?.value || "",
    classId: document.getElementById("historyClassFilter")?.value || "",
    semesterNumber: Number(document.getElementById("historyTermFilter")?.value || 0),
    type: document.getElementById("historyTypeFilter")?.value || "",
    subject: document.getElementById("historySubjectFilter")?.value || "",
    assessment: document.getElementById("historyAssessmentFilter")?.value || "",
    status: document.getElementById("historyStatusFilter")?.value || "",
  };
}

function getSemesterNumber(termName) {
  const name = String(termName || "");
  if (/\b(?:1(?:st)?|first|term\s*1|semester\s*1|one|i)\b/i.test(name)) return 1;
  if (/\b(?:2(?:nd)?|second|term\s*2|semester\s*2|two|ii)\b/i.test(name)) return 2;
  return null;
}

function rowMatchesTypeFilter(rowType, selectedType) {
  if (!selectedType) return true;
  if (selectedType === "fee_payment") {
    return rowType === "fee" || rowType === "payment";
  }
  return rowType === selectedType;
}

function rowMatchesFilters(row, filters, ignoreKey = "") {
  if (
    ignoreKey !== "school" &&
    !(window.filterSelectionMatches?.(filters.schoolId, row.schoolId) ??
      (!filters.schoolId || row.schoolId === filters.schoolId))
  ) return false;
  if (
    ignoreKey !== "year" &&
    !(window.filterSelectionMatches?.(filters.yearId, row.yearId) ??
      (!filters.yearId || row.yearId === filters.yearId))
  ) return false;
  if (
    ignoreKey !== "class" &&
    !(window.filterSelectionMatches?.(filters.classId, row.classId) ??
      (!filters.classId || row.classId === filters.classId))
  ) return false;
  if (
    ignoreKey !== "term" &&
    filters.semesterNumber &&
    getSemesterNumber(row.termName) !== filters.semesterNumber
  ) return false;
  if (ignoreKey !== "type" && !rowMatchesTypeFilter(row.type, filters.type)) {
    return false;
  }
  if (
    ignoreKey !== "subject" &&
    filters.subject &&
    !(window.filterSelectionMatches?.(filters.subject, row.subjectKey) ??
      (row.subjectKey === filters.subject))
  ) return false;
  if (
    ignoreKey !== "assessment" &&
    filters.assessment &&
    !(window.filterSelectionMatches?.(filters.assessment, row.assessmentKey) ??
      (row.assessmentKey === filters.assessment))
  ) return false;
  if (
    ignoreKey !== "status" &&
    filters.status &&
    !(window.filterSelectionMatches?.(filters.status, row.statusKey) ??
      (row.statusKey === filters.status))
  ) return false;

  if (filters.search) {
    const snap = row.snapshot || {};
    const haystack = [
      row.schoolName,
      row.yearName,
      row.className,
      row.termName,
      row.studentCode,
      row.type,
      ...Object.values(snap).map((v) =>
        typeof v === "object" && v !== null ? JSON.stringify(v) : v,
      ),
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(filters.search)) return false;
  }
  return true;
}

function getHistoryTimestamp(row) {
  const s = row?.snapshot || {};
  const raw =
    s.attendance_date ||
    s.date ||
    s.date_recorded ||
    s.created_at ||
    row?.capturedAt ||
    row?.transferDate ||
    0;
  const timestamp = new Date(raw).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function sortHistoryRowsNewestFirst(rows) {
  return [...(rows || [])].sort((a, b) => {
    const timeDiff = getHistoryTimestamp(b) - getHistoryTimestamp(a);
    if (timeDiff !== 0) return timeDiff;

    const yearDiff = String(b?.yearName || "").localeCompare(
      String(a?.yearName || ""),
      undefined,
      { numeric: true, sensitivity: "base" },
    );
    if (yearDiff !== 0) return yearDiff;

    return (getSemesterNumber(b?.termName) || 0) - (getSemesterNumber(a?.termName) || 0);
  });
}

function getVisibleHistoryRows() {
  const filters = getHistoryFilterValues();
  return sortHistoryRowsNewestFirst(
    myHistoryRows.filter((row) => rowMatchesFilters(row, filters)),
  );
}

function renderHistoryTables() {
  const container = document.getElementById("transferHistoryList");
  if (!container) return;

  const visible = getVisibleHistoryRows();
  const count = document.getElementById("historyResultCount");
  if (count) {
    count.textContent = `${visible.length} record${visible.length === 1 ? "" : "s"}`;
  }

  if (myTransferHistory.length === 0) {
    container.innerHTML = '<div class="history-empty"><i class="fa-regular fa-folder-open" aria-hidden="true"></i><h2>No transfer history yet</h2><p>Records from a previous school will appear here after a transfer is completed.</p></div>';
    return;
  }

  if (!visible.length) {
    container.innerHTML =
      '<div class="history-empty"><i class="fa-regular fa-folder-open" aria-hidden="true"></i><h2>No matching history</h2><p>Try changing or clearing your filters.</p></div>';
    return;
  }

  const byType = new Map();
  for (const row of visible) {
    if (!byType.has(row.type)) byType.set(row.type, []);
    byType.get(row.type).push(row);
  }

  const sections = HISTORY_TYPE_ORDER.filter((t) => byType.has(t))
    .concat([...byType.keys()].filter((t) => !HISTORY_TYPE_ORDER.includes(t)))
    .map((type) => renderHistoryTypeSection(type, byType.get(type)))
    .join("");

  container.innerHTML = sections;
}

function renderHistoryTypeSection(type, rows) {
  const title = HISTORY_TYPE_LABELS[type] || humanize(type);
  let tableHtml = "";
  if (type === "attendance") tableHtml = renderAttendanceTable(rows);
  else if (type === "grade") tableHtml = renderGradeTable(rows);
  else if (type === "fee") tableHtml = renderFeeTable(rows);
  else if (type === "payment") tableHtml = renderPaymentTable(rows);
  else tableHtml = renderGenericTable(rows);

  return `
    <section class="history-group card-section">
      <h2>${escapeHistoryHtml(title)} <span class="history-count-pill">${rows.length}</span></h2>
      <div class="history-table-wrap">${tableHtml}</div>
    </section>
  `;
}

function formatHistoryPeriodClock(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  if (match) return `${match[1].padStart(2, "0")}:${match[2]}`;
  return text;
}

function formatAttendancePeriodTime(snapshot) {
  const s = snapshot && typeof snapshot === "object" ? snapshot : {};
  const explicitTime = pick(s, ["period_time", "time_slot"]);
  if (explicitTime && typeof explicitTime !== "object") {
    return String(explicitTime).trim();
  }

  const nestedPeriod =
    s.period && typeof s.period === "object"
      ? s.period
      : s.periods && typeof s.periods === "object"
        ? s.periods
        : null;
  const startRaw =
    pick(s, ["period_start_time", "start_time"]) || nestedPeriod?.start_time || "";
  const endRaw =
    pick(s, ["period_end_time", "end_time"]) || nestedPeriod?.end_time || "";
  const start = formatHistoryPeriodClock(startRaw);
  const end = formatHistoryPeriodClock(endRaw);

  if (start && end) return `${start} - ${end}`;
  if (start || end) return start || end;

  const fallbackName =
    pick(s, ["period_name"]) ||
    (typeof s.period === "string" ? s.period.trim() : "") ||
    nestedPeriod?.name ||
    "";
  return fallbackName ? String(fallbackName) : "—";
}

function renderAttendanceTable(rows) {
  const body = rows
    .map((row) => {
      const s = row.snapshot;
      const date =
        s.attendance_date || s.date || s.created_at || row.capturedAt;
      const status = s.status || s.attendance_status || "—";
      return `<tr>
        <td data-label="Date">${escapeHistoryHtml(formatHistoryDate(date, { dateOnly: true }))}</td>
        <td data-label="School">${escapeHistoryHtml(row.schoolName || "—")}</td>
        <td data-label="Academic year">${escapeHistoryHtml(row.yearName || "—")}</td>
        <td data-label="Semester">${escapeHistoryHtml(row.termName || "—")}</td>
        <td data-label="Class">${escapeHistoryHtml(row.className || "—")}</td>
        <td data-label="Subject">${escapeHistoryHtml(pick(s, ["subject_name", "subject"]) || "—")}</td>
        <td data-label="Period">${escapeHistoryHtml(formatAttendancePeriodTime(s))}</td>
        <td data-label="Status"><span class="status-pill ${statusClass(status)}">${escapeHistoryHtml(status)}</span></td>
      </tr>`;
    })
    .join("");

  return `<table class="history-table history-table--attendance">
    <thead><tr>
      <th>Date</th><th>School</th><th>Academic year</th><th>Semester</th>
      <th>Class</th><th>Subject</th><th>Period</th><th>Status</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function renderGradeTable(rows) {
  const body = rows
    .map((row) => {
      const s = row.snapshot;
      const date = s.date_recorded || s.created_at || row.capturedAt;
      const score = s.score ?? s.marks ?? "—";
      const max = s.max_marks ?? s.maximum_marks ?? "—";
      return `<tr>
        <td data-label="Date">${escapeHistoryHtml(formatHistoryDate(date, { dateOnly: true }))}</td>
        <td data-label="School">${escapeHistoryHtml(row.schoolName || "—")}</td>
        <td data-label="Academic year">${escapeHistoryHtml(row.yearName || "—")}</td>
        <td data-label="Semester">${escapeHistoryHtml(row.termName || "—")}</td>
        <td data-label="Class">${escapeHistoryHtml(row.className || "—")}</td>
        <td data-label="Subject">${escapeHistoryHtml(pick(s, ["subject_name", "subject"]) || "—")}</td>
        <td data-label="Assessment">${escapeHistoryHtml(pick(s, ["assessment_name", "assessment", "assessment_period"]) || "—")}</td>
        <td data-label="Category">${escapeHistoryHtml(pick(s, ["assessment_category", "category_name", "category"]) || "—")}</td>
        <td data-label="Score" class="numeric">${escapeHistoryHtml(formatHistoryValue("score", score))}</td>
        <td data-label="Maximum" class="numeric">${escapeHistoryHtml(formatHistoryValue("max_marks", max))}</td>
      </tr>`;
    })
    .join("");

  return `<table class="history-table history-table--grade">
    <thead><tr>
      <th>Date</th><th>School</th><th>Academic year</th><th>Semester</th>
      <th>Class</th><th>Subject</th><th>Assessment</th><th>Category</th>
      <th>Score</th><th>Maximum</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function renderFeeTable(rows) {
  const body = rows
    .map((row) => {
      const s = row.snapshot;
      const items = renderFeeItemsInline(s.fee_breakdown, s.currency_code);
      return `<tr>
        <td data-label="School">${escapeHistoryHtml(row.schoolName || "—")}</td>
        <td data-label="Academic year">${escapeHistoryHtml(row.yearName || pick(s, ["academic_year", "year_label"]) || "—")}</td>
        <td data-label="Class">${escapeHistoryHtml(row.className || "—")}</td>
        <td data-label="Semester">${escapeHistoryHtml(row.termName || pick(s, ["term_name", "term"]) || "—")}</td>
        <td data-label="Fee items" class="history-block-cell">${items || "—"}</td>
        <td data-label="Total" class="money">${escapeHistoryHtml(formatMoney(s.total_fees, s.currency_code))}</td>
        <td data-label="Paid" class="money">${escapeHistoryHtml(formatMoney(s.total_paid, s.currency_code))}</td>
        <td data-label="Balance" class="money">${escapeHistoryHtml(formatMoney(s.balance, s.currency_code))}</td>
        <td data-label="Status"><span class="status-pill ${statusClass(s.status)}">${escapeHistoryHtml(s.status || "—")}</span></td>
      </tr>`;
    })
    .join("");

  return `<table class="history-table history-table--fee">
    <thead><tr>
      <th>School</th><th>Academic year</th><th>Class</th><th>Semester</th>
      <th>Fee items</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function renderPaymentTable(rows) {
  const body = rows
    .map((row) => {
      const s = row.snapshot;
      return `<tr>
        <td data-label="Date">${escapeHistoryHtml(formatHistoryDate(s.created_at || row.capturedAt))}</td>
        <td data-label="School">${escapeHistoryHtml(row.schoolName || "—")}</td>
        <td data-label="Method">${escapeHistoryHtml(s.payment_method || "—")}</td>
        <td data-label="Reference">${s.reference_number ? `<code>${escapeHistoryHtml(s.reference_number)}</code>` : "—"}</td>
        <td data-label="Note" class="history-block-cell">${escapeHistoryHtml(s.notes || "—")}</td>
        <td data-label="Amount" class="money">${escapeHistoryHtml(formatMoney(s.amount, s.currency_code))}</td>
      </tr>`;
    })
    .join("");

  return `<table class="history-table history-table--payment">
    <thead><tr>
      <th>Date</th><th>School</th><th>Method</th><th>Reference</th><th>Note</th><th>Amount</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function renderGenericTable(rows) {
  const body = rows
    .map((row) => {
      const fields = selectDisplayFields(row.snapshot, []);
      const cells = fields
        .slice(0, 8)
        .map(
          (f) =>
            `<td data-label="${escapeHistoryHtml(humanize(f.key))}"><span class="generic-cell-value">${escapeHistoryHtml(formatHistoryValue(f.key, f.value))}</span></td>`,
        )
        .join("");
      return `<tr>
        <td data-label="School">${escapeHistoryHtml(row.schoolName || "—")}</td>
        <td data-label="Academic year">${escapeHistoryHtml(row.yearName || "—")}</td>
        <td data-label="Class">${escapeHistoryHtml(row.className || "—")}</td>
        ${cells}
      </tr>`;
    })
    .join("");
  return `<table class="history-table history-table--generic"><tbody>${body}</tbody></table>`;
}

function renderFeeItemsInline(value, currencyCode) {
  let items = value;
  if (typeof value === "string") {
    try {
      items = JSON.parse(value);
    } catch {
      return "";
    }
  }
  if (!Array.isArray(items) || !items.length) return "";
  return `<ul class="fee-item-list">${items
    .map((item) => {
      if (!item || typeof item !== "object") return "";
      const name = item.fee_name || item.name || "Fee item";
      return `<li>${escapeHistoryHtml(name)}: <strong>${escapeHistoryHtml(formatMoney(item.amount, currencyCode))}</strong></li>`;
    })
    .join("")}</ul>`;
}

function selectDisplayFields(snapshot, preferredFields) {
  const HIDDEN = new Set([
    "id",
    "student_id",
    "school_id",
    "source_school_id",
    "target_school_id",
    "attendance_id",
    "grade_id",
    "class_id",
    "subject_id",
    "term_id",
    "academic_year_id",
    "assessment_id",
    "assessment_category_id",
    "fee_structure_id",
    "student_fee_id",
    "payment_transaction_id",
    "history_class_id",
    "history_academic_year_id",
    "history_term_id",
    "created_by",
    "updated_by",
    "deleted_at",
    "updated_at",
    "fee_breakdown",
  ]);
  const keys = [...preferredFields, ...Object.keys(snapshot || {})];
  const seen = new Set();
  const fields = [];
  for (const key of keys) {
    if (seen.has(key) || HIDDEN.has(key)) continue;
    seen.add(key);
    const value = snapshot[key];
    if (value === null || value === undefined || typeof value === "object")
      continue;
    const text = String(value).trim();
    if (!text) continue;
    fields.push({ key, value });
  }
  return fields;
}

function pick(obj, keys) {
  for (const key of keys) {
    if (obj[key] != null && String(obj[key]).trim() !== "") return obj[key];
  }
  return "";
}

function normalizeRecordType(value) {
  return String(value || "record").toLowerCase();
}

function humanize(value) {
  return String(value || "Details")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatHistoryValue(key, value) {
  if (value === null || value === undefined || value === "") return "—";
  if (
    [
      "created_at",
      "attendance_date",
      "date",
      "assessment_date",
      "date_recorded",
    ].includes(key)
  ) {
    return formatHistoryDate(value);
  }
  if (
    [
      "amount",
      "total_fees",
      "total_paid",
      "balance",
      "max_marks",
      "score",
      "marks",
    ].includes(key) &&
    Number.isFinite(Number(value))
  ) {
    return new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 2,
    }).format(Number(value));
  }
  return String(value);
}

function formatMoney(value, currencyCode) {
  return window.formatSchoolMoney(value, currencyCode);
}

function formatHistoryDate(value, options = {}) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(
    undefined,
    options.dateOnly
      ? { day: "numeric", month: "short", year: "numeric" }
      : {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        },
  ).format(date);
}

function statusClass(status) {
  const n = String(status || "")
    .trim()
    .toLowerCase();
  if (["paid", "present", "completed"].includes(n)) return "status-success";
  if (["unpaid", "absent", "overdue"].includes(n)) return "status-danger";
  if (n.includes("partial") || ["late", "pending"].includes(n)) return "status-warning";
  return "status-neutral";
}

function escapeHistoryHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
