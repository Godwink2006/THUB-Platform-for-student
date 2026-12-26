document.addEventListener("DOMContentLoaded", () => {
  const filters = [...document.querySelectorAll("[data-report-filter]")];
  const reportList = document.getElementById("publishedReportList");
  const preview = document.querySelector(".student-reports__preview");
  const status = document.getElementById("reportLoadStatus");
  const content = document.getElementById("publishedReportContent");
  const refresh = document.getElementById("refreshReports");
  const print = document.getElementById("printPublishedReport");
  let reports = [];
  let selectedId = "";
  let loading = false;
  let channel = null;
  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get("report");
  const requestedType = params.get("type");
  let activeType = ["report_card", "grade_sheet"].includes(requestedType) ? requestedType : "";

  function renderSelection() {
    const report = reports.find((item) => String(item.id) === selectedId);
    content.replaceChildren();
    content.hidden = !report?.report_data;
    preview.hidden = !report?.report_data;
    print.disabled = !report?.report_data;
    reportList.querySelectorAll("button").forEach((button) => {
      const active = button.dataset.reportId === selectedId;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    reportList.querySelectorAll(".student-reports__versions").forEach((label) => {
      const select = label.querySelector("select");
      label.hidden = ![...select.options].some((option) => option.value === selectedId);
      if (!label.hidden) select.value = selectedId;
    });
    if (report?.report_data) {
      const data = report.report_data;
      content.append(window.StudentReportSnapshot.render(data));
      status.textContent = "";
    } else {
      status.textContent = "No published reports are available for this selection.";
    }
  }

  function renderOptions(preferredId = selectedId) {
    const filtered = reports.filter((report) => !activeType || report.report_type === activeType);
    reportList.replaceChildren();
    filters.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.reportFilter === activeType)));
    selectedId = String(filtered.find((report) => String(report.id) === preferredId)?.id || filtered[0]?.id || "");
    const groups = new Map();
    for (const report of filtered) {
      const period = report.report_data?.period || {};
      const key = JSON.stringify([report.report_type, period.year_label, period.term_label, period.assessment_label]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(report);
    }
    for (const versions of groups.values()) {
      versions.sort((a, b) => Number(b.version) - Number(a.version) || new Date(b.sent_at) - new Date(a.sent_at));
      const report = versions.find((item) => String(item.id) === selectedId) || versions[0];
      const group = document.createElement("div");
      group.className = "student-reports__group";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "student-reports__item";
      button.dataset.reportId = String(report.id);
      const title = document.createElement("strong");
      title.textContent = report.report_type === "grade_sheet" ? "Grade sheet" : "Report card";
      const detail = document.createElement("small");
      const period = report.report_data?.period || {};
      detail.textContent = [period.year_label, period.term_label, period.assessment_label].filter(Boolean).join(" · ");
      const date = document.createElement("small");
      date.textContent = versions.length > 1 ? `${versions.length} versions` : `Version ${report.version} · ${new Date(report.sent_at).toLocaleDateString()}`;
      button.append(title, detail, date);
      let versionSelect = null;
      button.addEventListener("click", () => {
        selectedId = versionSelect?.value || String(report.id);
        renderSelection();
      });
      group.append(button);
      if (versions.length > 1) {
        const label = document.createElement("label");
        label.className = "student-reports__versions";
        label.hidden = true;
        const caption = document.createElement("span");
        caption.textContent = "Version";
        versionSelect = document.createElement("select");
        for (const version of versions) {
          const option = document.createElement("option");
          option.value = String(version.id);
          option.textContent = `${version.version} · ${new Date(version.sent_at).toLocaleDateString()}`;
          versionSelect.append(option);
        }
        versionSelect.value = String(report.id);
        versionSelect.addEventListener("change", () => {
          selectedId = versionSelect.value;
          renderSelection();
        });
        label.append(caption, versionSelect);
        group.append(label);
      }
      reportList.append(group);
    }
    renderSelection();
  }

  async function loadReports(options = {}) {
    if (loading) return;
    loading = true;
    const isRefresh = options.refresh === true;
    if (isRefresh) window.setStudentRefreshButtonState(refresh, true);
    else refresh.disabled = true;
    status.textContent = "Loading your reports…";
    try {
      const auth = await window.getAuthContext?.();
      if (auth?.authError || !auth?.user) throw new Error("Please sign in to view your reports.");
      if (auth.profileError) throw auth.profileError;
      const schoolId = auth.profile?.school_id;
      if (!schoolId) throw new Error("Your profile is not linked to a school.");
      const client = window.supabaseClient;
      const all = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await client.from("student_report_cards")
          .select("id,report_type,report_data,version,sent_at")
          .eq("school_id", schoolId)
          .eq("student_id", auth.user.id)
          .order("sent_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        all.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      reports = all;
      renderOptions(selectedId || requestedId);
      if (!channel) {
        channel = client.channel(`student-reports:${auth.user.id}`)
          .on("postgres_changes", {
            event: "INSERT", schema: "public", table: "student_report_cards",
            filter: `student_id=eq.${auth.user.id}`,
          }, () => void loadReports())
          .subscribe();
      }
    } catch (error) {
      reports = [];
      renderOptions("");
      status.textContent = window.getSupabaseErrorMessage?.(error, "Could not load your reports. Please refresh to try again.") || "Could not load your reports.";
    } finally {
      if (isRefresh) await window.finishStudentRefreshButton(refresh);
      else refresh.disabled = false;
      loading = false;
    }
  }

  filters.forEach((button) => button.addEventListener("click", () => {
    activeType = button.dataset.reportFilter;
    renderOptions("");
  }));
  refresh.addEventListener("click", () => void loadReports({ refresh: true }));
  print.addEventListener("click", () => { if (!content.hidden) window.print(); });
  window.addEventListener("pagehide", () => {
    if (channel) void window.supabaseClient?.removeChannel(channel);
  }, { once: true });
  void loadReports();
});
