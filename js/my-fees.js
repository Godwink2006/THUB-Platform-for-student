let cachedStudentFees = [];
let cachedStudentTransactions = [];
let activeStudentClassId = "";
const MY_FEES_CACHE_PAGE = "my-fees";
let feeAccessLoading = false;
let feesRestoredFromCache = false;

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
function getOneRelation(value) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function cachedFeesMatchSession(cachedUserId) {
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

function restoreCachedStudentFees() {
  const cached = window.studentPageCache?.readLast(MY_FEES_CACHE_PAGE);
  if (
    !cached?.data ||
    cached.data.filterScope !== "active_defaults" ||
    !Array.isArray(cached.data.fees) ||
    !Array.isArray(cached.data.transactions) ||
    !cachedFeesMatchSession(cached.userId)
  ) return false;

  cachedStudentFees = cached.data.fees;
  cachedStudentTransactions = cached.data.transactions;
  activeStudentClassId = String(cached.data.activeClassId || "");
  feesRestoredFromCache = true;
  setupFeeFilters();
  renderSelectedStudentFees();
  return true;
}

function setFeeRefreshState(isRefreshing) {
  window.setStudentRefreshButtonState?.("refreshStudentFees", isRefreshing);
}

document.addEventListener("DOMContentLoaded", async () => {
  await window.studentPageCache?.ready;
  restoreCachedStudentFees();
  document.getElementById("refreshStudentFees")?.addEventListener("click", () => {
    void loadStudentFees({ refresh: true });
  });
  ["filterAcademicYear", "filterClass", "filterTerm"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", (event) => {
      if (event.target) {
        event.target.dataset.userSelected = "true";
      }
      renderSelectedStudentFees();
    });
  });
  void loadStudentFees();
});

async function loadStudentFees(options = {}) {
  if (feeAccessLoading) return;
  feeAccessLoading = true;
  const refresh = options.refresh === true;
  if (refresh) setFeeRefreshState(true);
  const client = window.supabaseClient;

  try {
    if (!client) throw new Error("The database client is unavailable.");
    const authCtx = await window.getAuthContext?.(refresh);
    if (authCtx?.authError) throw authCtx.authError;
    const user = authCtx?.user || null;
    if (!user) {
      window.studentPageCache?.clearLast(MY_FEES_CACHE_PAGE);
      window.location.href = "login.html";
      return;
    }

    if (refresh) window.studentTransferHistoryIndex = null;
    const [
      { data: studentData },
      historyIndex,
      { data: fees, error: feesError },
    ] = await Promise.all([
      client.from("students").select("class_id").eq("id", user.id).maybeSingle(),
      window.getStudentTransferHistoryIndex(client),
      client
        .from("student_fees")
        .select(`
          id, currency_code, total_fees, total_paid, balance, status,
          fee_breakdown, created_at, class_id, academic_year_id, term_id,
          academic_years ( id, year_label, status ), classes ( id, name, status, is_archived ), terms ( id, name )
        `)
        .eq("student_id", user.id)
        .order("created_at", { ascending: false }),
    ]);
    if (feesError) throw feesError;
    activeStudentClassId = studentData?.class_id ? String(studentData.class_id) : "";

    const historicalFeeIds = historyIndex?.recordIds?.fee || new Set();
    cachedStudentFees = (fees || [])
      .filter((fee) => !historicalFeeIds.has(String(fee.id)))
      .map((fee) => ({
        ...fee,
        academic_years: getOneRelation(fee.academic_years),
        classes: getOneRelation(fee.classes),
        terms: getOneRelation(fee.terms),
      }));

    const feeIds = cachedStudentFees.map((fee) => fee.id);
    if (feeIds.length) {
      const { data: transactions, error: txError } = await client
        .from("payment_transactions")
        .select(`
          id, amount, payment_method, reference_number, notes, created_at,
          student_fee_id,
          payment_allocations ( id, item_name, amount, fee_item_id )
        `)
        .eq("student_id", user.id)
        .in("student_fee_id", feeIds)
        .order("created_at", { ascending: false });
      if (txError) throw txError;
      cachedStudentTransactions = transactions || [];
    } else {
      cachedStudentTransactions = [];
    }

    setupFeeFilters();
    await window.studentPageCache?.write(MY_FEES_CACHE_PAGE, user.id, {
      fees: cachedStudentFees,
      transactions: cachedStudentTransactions,
      activeClassId: activeStudentClassId,
      filterScope: "active_defaults",
    });
    feesRestoredFromCache = true;
    renderSelectedStudentFees();
  } catch (error) {
    console.error("Could not load student fees:", error);
    if (!feesRestoredFromCache) window.studentPageCache?.clearLast(MY_FEES_CACHE_PAGE);
    const feesContainer = document.getElementById("studentFeesContainer");
    const txContainer = document.getElementById("paymentTransactionsContainer");
    const message = escapeHTML(window.getSupabaseErrorMessage?.(error, "Fees could not be loaded. Refresh the page or contact your school administrator."));
    if (!feesRestoredFromCache) {
      if (feesContainer) feesContainer.innerHTML = `<div class="empty-state">${message}</div>`;
      if (txContainer) txContainer.innerHTML = `<div class="empty-state">${message}</div>`;
    }
  } finally {
    feeAccessLoading = false;
    if (refresh) await window.finishStudentRefreshButton?.("refreshStudentFees");
  }
}

function isFeeEntityActive(entity, { checkArchived = false } = {}) {
  if (!entity) return false;
  if (checkArchived && entity.is_archived === true) return false;
  return String(entity.status || "").trim().toLowerCase() === "active";
}

function setupFeeFilters() {
  const yearSelect = document.getElementById("filterAcademicYear");
  const classSelect = document.getElementById("filterClass");
  const years = new Map();
  const activeYearIds = new Set();
  const classes = new Map();
  const currentStudentClassIds = new Set();
  const fallbackActiveClassIds = new Set();

  cachedStudentFees.forEach((fee) => {
    if (fee.academic_years?.id) {
      const yearId = String(fee.academic_years.id);
      years.set(yearId, fee.academic_years.year_label || "Academic year");
      if (isFeeEntityActive(fee.academic_years)) activeYearIds.add(yearId);
    }
    if (fee.classes?.id) {
      const classId = String(fee.classes.id);
      classes.set(classId, fee.classes.name || "Class");
      if (activeStudentClassId && classId === String(activeStudentClassId)) {
        currentStudentClassIds.add(classId);
      } else if (isFeeEntityActive(fee.classes, { checkArchived: true })) {
        fallbackActiveClassIds.add(classId);
      }
    }
  });

  fillFeeFilter(yearSelect, "Academic Year", years, {
    includeAllOption: false,
    activeIds: activeYearIds,
    sortDesc: true,
  });
  fillFeeFilter(classSelect, "Class", classes, {
    includeAllOption: false,
    activeIds: currentStudentClassIds.size ? currentStudentClassIds : fallbackActiveClassIds,
  });

  const termSelect = document.getElementById("filterTerm");
  if (termSelect) {
    const selectedTerm = termSelect.value;
    termSelect.innerHTML = '<option value="">All Semesters</option><option value="1">1st Semester</option><option value="2">2nd Semester</option>';
    termSelect.value = selectedTerm;
  }
}

function fillFeeFilter(select, placeholder, values, optionsConfig = {}) {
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
function renderFeesSummary(fees) {
  const summaryGrid = document.getElementById("feesSummaryGrid");
  if (!summaryGrid) return;

  if (!Array.isArray(fees) || !fees.length) {
    summaryGrid.hidden = true;
    summaryGrid.innerHTML = "";
    return;
  }

  const currencies = [...new Set(fees.map((fee) => String(fee.currency_code || "").trim().toUpperCase()))];
  if (currencies.length !== 1) {
    summaryGrid.hidden = true;
    summaryGrid.innerHTML = "";
    return;
  }

  const currencyCode = fees[0].currency_code;
  let totalFees = 0;
  let totalPaid = 0;
  let totalBalance = 0;

  fees.forEach((fee) => {
    const fTotal = Number(fee.total_fees);
    const fPaid = Number(fee.total_paid);
    const fBal = Number(fee.balance);
    if (Number.isFinite(fTotal)) totalFees += fTotal;
    if (Number.isFinite(fPaid)) totalPaid += fPaid;
    if (Number.isFinite(fBal)) totalBalance += fBal;
  });

  const balanceClass = totalBalance > 0 ? "amount-balance" : "amount-paid";
  summaryGrid.innerHTML = `
    <div class="stat-card stat-card--balance">
      <div class="stat-card-top">
        <span class="stat-label">Balance Due</span>
        <span class="stat-icon ${totalBalance > 0 ? "stat-icon--balance" : "stat-icon--paid"}" aria-hidden="true">
          <i class="fa-solid fa-wallet"></i>
        </span>
      </div>
      <div class="stat-value ${balanceClass}">${escapeHTML(window.formatSchoolMoney(totalBalance, currencyCode))}</div>
      <span class="stat-sub">${totalBalance > 0 ? "Remaining balance for selection" : "Cleared for this selection"}</span>
    </div>
    <div class="stat-card stat-card--total">
      <div class="stat-card-top">
        <span class="stat-label">Total Fees</span>
        <span class="stat-icon stat-icon--total" aria-hidden="true">
          <i class="fa-solid fa-file-invoice-dollar"></i>
        </span>
      </div>
      <div class="stat-value">${escapeHTML(window.formatSchoolMoney(totalFees, currencyCode))}</div>
      <span class="stat-sub">${fees.length} ${fees.length === 1 ? "fee record" : "fee records"}</span>
    </div>
    <div class="stat-card stat-card--paid">
      <div class="stat-card-top">
        <span class="stat-label">Total Paid</span>
        <span class="stat-icon stat-icon--paid" aria-hidden="true">
          <i class="fa-solid fa-circle-check"></i>
        </span>
      </div>
      <div class="stat-value amount-paid">${escapeHTML(window.formatSchoolMoney(totalPaid, currencyCode))}</div>
      <span class="stat-sub">Confirmed payments applied</span>
    </div>
  `;
  summaryGrid.hidden = false;
}

function renderFeesTable(fees, container) {
  let html = `
    <div class="table-responsive">
      <table class="fees-table">
        <thead>
          <tr>
            <th>Academic Period</th>
            <th>Class</th>
            <th>Fee Items Breakdown</th>
            <th>Total</th>
            <th>Paid</th>
            <th>Balance</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
  `;

  fees.forEach((fee) => {
    const yearLabel = fee.academic_years?.year_label || "-";
    const termName = fee.terms?.name || "-";
    const className = fee.classes?.name || "-";

    let breakdownHtml = `<span class="fee-empty-items">No items specified</span>`;
    if (fee.fee_breakdown) {
      try {
        const items =
          typeof fee.fee_breakdown === "string"
            ? JSON.parse(fee.fee_breakdown)
            : fee.fee_breakdown;
        if (Array.isArray(items) && items.length > 0) {
          breakdownHtml = `<ul class="breakdown-list">`;
          items.forEach((item) => {
            const itemName = item.fee_name || "Fee Item";
            const itemAmount = item.amount || 0;
            breakdownHtml += `<li>${escapeHTML(itemName)}: <strong>${window.formatSchoolMoney(itemAmount, fee.currency_code)}</strong></li>`;
          });
          breakdownHtml += `</ul>`;
        }
      } catch (e) {
        console.error("Error parsing fee breakdown JSON:", e);
      }
    }

    const statusDisplay = String(fee.status || "Unpaid");
    const normalizedStatus = statusDisplay.trim().toLowerCase();
    const statusClass = normalizedStatus.includes("partial")
      ? "partial"
      : ["paid", "unpaid"].includes(normalizedStatus)
        ? normalizedStatus
        : "unknown";

    html += `
      <tr>
        <td><strong class="fee-year-title">${escapeHTML(yearLabel)}</strong><span class="fee-term-sub">${escapeHTML(termName)}</span></td>
        <td>${escapeHTML(className)}</td>
        <td>${breakdownHtml}</td>
        <td class="amount-bold">${window.formatSchoolMoney(fee.total_fees, fee.currency_code)}</td>
        <td class="amount-paid">${window.formatSchoolMoney(fee.total_paid, fee.currency_code)}</td>
        <td class="amount-balance">${window.formatSchoolMoney(fee.balance, fee.currency_code)}</td>
        <td><span class="badge ${statusClass}">${escapeHTML(statusDisplay)}</span></td>
      </tr>
    `;
  });

  html += `</tbody></table></div>`;
  container.innerHTML = html;
}

function getFeeTime(value) {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function sortStudentFeesNewestFirst(fees) {
  return [...(fees || [])].sort((a, b) => {
    const yearCompare = String(b?.academic_years?.year_label || "").localeCompare(
      String(a?.academic_years?.year_label || ""),
      undefined,
      { numeric: true, sensitivity: "base" },
    );
    if (yearCompare !== 0) return yearCompare;

    const semDiff = (getSemesterNumber(b?.terms?.name) || 0) - (getSemesterNumber(a?.terms?.name) || 0);
    if (semDiff !== 0) return semDiff;

    const createdDiff = getFeeTime(b?.created_at) - getFeeTime(a?.created_at);
    if (createdDiff !== 0) return createdDiff;

    return String(b?.id || "").localeCompare(String(a?.id || ""), undefined, {
      numeric: true,
    });
  });
}

function sortStudentTransactionsNewestFirst(transactions) {
  return [...(transactions || [])].sort((a, b) => {
    const createdDiff = getFeeTime(b?.created_at) - getFeeTime(a?.created_at);
    if (createdDiff !== 0) return createdDiff;
    return String(b?.id || "").localeCompare(String(a?.id || ""), undefined, {
      numeric: true,
    });
  });
}

function renderSelectedStudentFees() {
  const feesContainer = document.getElementById("studentFeesContainer");
  const txContainer = document.getElementById("paymentTransactionsContainer");
  if (!feesContainer || !txContainer) return;

  const filters = {
    academic_year_id: document.getElementById("filterAcademicYear")?.value || "",
    class_id: document.getElementById("filterClass")?.value || "",
    semester_number: document.getElementById("filterTerm")?.value || "",
  };
  const semesterNumber = Number(filters.semester_number || 0);
  const fees = sortStudentFeesNewestFirst(
    cachedStudentFees.filter((fee) =>
      (window.filterSelectionMatches?.(filters.academic_year_id, fee.academic_year_id) ?? (!filters.academic_year_id || String(fee.academic_year_id) === String(filters.academic_year_id))) &&
      (window.filterSelectionMatches?.(filters.class_id, fee.class_id) ?? (!filters.class_id || String(fee.class_id) === String(filters.class_id))) &&
      (!semesterNumber || getSemesterNumber(fee.terms?.name) === semesterNumber),
    ),
  );

  if (!cachedStudentFees.length) {
    renderFeesSummary([]);
    feesContainer.innerHTML = '<div class="empty-state">No fee records found.</div>';
    txContainer.innerHTML = '<div class="empty-state">No payment transaction records found.</div>';
    return;
  }

  if (!fees.length) {
    renderFeesSummary([]);
    feesContainer.innerHTML = '<div class="empty-state">No fee records match the selected filters.</div>';
    txContainer.innerHTML = '<div class="empty-state">No payment transaction records match the selected fees.</div>';
    return;
  }

  renderFeesSummary(fees);
  renderFeesTable(fees, feesContainer);
  renderStudentTransactions(fees, txContainer);
}

function renderStudentTransactions(fees, txContainer) {
  const feeIds = new Set(fees.map((fee) => String(fee.id)));
  const currencyByFeeId = new Map(fees.map((fee) => [String(fee.id), fee.currency_code]));
  const transactions = sortStudentTransactionsNewestFirst(
    cachedStudentTransactions.filter((tx) => feeIds.has(String(tx.student_fee_id))),
  );

  if (!transactions.length) {
    txContainer.innerHTML = '<div class="empty-state">No payment transaction records found for this period.</div>';
    return;
  }

  const rows = transactions.map((tx) => {
    const dateStr = new Date(tx.created_at).toLocaleDateString("en-US", {
      year: "numeric", month: "short", day: "numeric",
    });
    const allocations = Array.isArray(tx.payment_allocations) ? tx.payment_allocations : [];
    const allocationsHtml = allocations.length
      ? `<ul class="breakdown-list">${allocations.map((allocation) =>
          `<li>${escapeHTML(allocation.item_name || "Fee Item")}: <strong>${window.formatSchoolMoney(allocation.amount || 0, currencyByFeeId.get(String(tx.student_fee_id)))}</strong></li>`,
        ).join("")}</ul>`
      : '<span class="general-payment">General payment</span>';
    return `<tr>
      <td>${escapeHTML(dateStr)}</td>
      <td>${escapeHTML(tx.payment_method || "Cash / Other")}</td>
      <td><code>${escapeHTML(tx.reference_number || "-")}</code></td>
      <td>${allocationsHtml}</td>
      <td class="amount-paid">${window.formatSchoolMoney(tx.amount, currencyByFeeId.get(String(tx.student_fee_id)))}</td>
    </tr>`;
  }).join("");

  txContainer.innerHTML = `<div class="table-responsive"><table class="transactions-table">
    <thead><tr><th>Date</th><th>Payment Method</th><th>Reference No.</th><th>Allocated Items</th><th>Total Paid</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
