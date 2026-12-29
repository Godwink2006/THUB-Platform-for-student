// Render the calculated report snapshot without querying live academic records.
window.StudentReportSnapshot = {
  render(snapshot) {
    const getSafeImageUrl = (rawUrl) => {
      const value = String(rawUrl || "").trim();
      if (!value) return "";
      try {
        const base =
          typeof window !== "undefined" && window.location?.href
            ? window.location.href
            : "https://localhost/";
        const parsed = new URL(value, base);
        return parsed.protocol === "http:" || parsed.protocol === "https:"
          ? parsed.href
          : "";
      } catch {
        return "";
      }
    };
    const make = (tag, className = "", text = "") => {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text !== "") element.textContent = String(text);
      return element;
    };
    const article = make("article");
    const school = snapshot.school || {};
    const student = snapshot.student || {};
    const period = snapshot.period || {};
    const heading = make("header", "sheet-heading");
    const safeLogoUrl = getSafeImageUrl(school.logo_url);
    if (safeLogoUrl) {
      const logo = make("img", "sheet-logo");
      logo.src = safeLogoUrl;
      logo.alt = "School logo";
      heading.append(logo);
    }
    const schoolDetails = make("div", "sheet-school");
    schoolDetails.append(make("h2", "", school.name || "School"));
    if (school.motto) schoolDetails.append(make("p", "", school.motto));
    if (school.address) schoolDetails.append(make("p", "", school.address));
    heading.append(schoolDetails);
    article.append(heading);

    const title = make("div", "sheet-title");
    title.append(make("h3", "", snapshot.title || "Report Card"));
    title.append(
      make(
        "p",
        "",
        [
          period.year_label,
          period.term_label,
          period.assessment_label
            ? `Assessment: ${period.assessment_label}`
            : null,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    article.append(title);

    const metadata = make("section", "student-meta");
    for (const [label, value] of [
      ["Student", student.name || "Student"],
      ["Student ID", student.code || "—"],
      ["Class", student.class_name || "—"],
      ["Enrollment", student.enrollment_status || "Enrolled"],
      ["Academic year", period.year_label || "—"],
      ["Term", period.term_label || "All terms"],
    ]) {
      const field = make("div");
      field.append(
        make("strong", "", `${label}: `),
        document.createTextNode(String(value)),
      );
      metadata.append(field);
    }
    article.append(metadata, make("h4", "section-title", "Grades"));
    const columns = snapshot.columns || [];
    const subjects = snapshot.subjects || [];
    if (!columns.length || !subjects.length) {
      article.append(
        make(
          "div",
          "empty-report",
          "No submitted grades are available for this student in the selected period.",
        ),
      );
    } else {
      const wrapper = make("div", "table-wrap");
      const table = make("table", "grade-table");
      const summaryColumns = Array.isArray(snapshot.summary_columns)
        ? snapshot.summary_columns
        : [];
      const summaryCells = new Map(
        (snapshot.subject_summaries || []).map((entry) => [
          JSON.stringify([entry.subject_id, entry.key]),
          entry,
        ]),
      );
      const thead = make("thead");
      const groupRow = make("tr");
      const subjectHeading = make("th", "", "Subject");
      subjectHeading.rowSpan = 2;
      groupRow.append(subjectHeading);
      for (const group of snapshot.column_groups || []) {
        const cell = make("th", "", group.label);
        cell.colSpan = group.count;
        groupRow.append(cell);
      }
      if (summaryColumns.length) {
        const summaryHeading = make(
          "th",
          "summary-col-heading",
          snapshot.summary_group_label || "Summary",
        );
        summaryHeading.colSpan = summaryColumns.length;
        groupRow.append(summaryHeading);
      }
      const columnRow = make("tr");
      for (const column of columns)
        columnRow.append(make("th", "", column.name));
      for (const summaryColumn of summaryColumns) {
        columnRow.append(
          make("th", "summary-col-heading", summaryColumn.name),
        );
      }
      thead.append(groupRow, columnRow);
      const tbody = make("tbody");
      const cells = new Map(
        (snapshot.grades || []).map((grade) => [
          JSON.stringify([grade.subject_id, grade.column_key]),
          grade,
        ]),
      );
      for (const subject of subjects) {
        const row = make("tr");
        row.append(make("td", "", subject.name));
        for (const column of columns) {
          const grade = cells.get(JSON.stringify([subject.id, column.key]));
          const cell = make("td");
          if (!grade) {
            cell.textContent = "—";
          } else {
            cell.textContent = Number(grade.score).toLocaleString("en-US", {
              maximumFractionDigits: 2,
            });
            if (grade.maximum_marks)
              cell.append(
                make("span", "student-sub", `/ ${grade.maximum_marks}`),
              );
            if (grade.remarks?.length)
              cell.append(
                make("span", "student-sub", grade.remarks.join("; ")),
              );
          }
          row.append(cell);
        }
        for (const summaryColumn of summaryColumns) {
          const summaryCell = summaryCells.get(
            JSON.stringify([subject.id, summaryColumn.key]),
          );
          row.append(
            make(
              "td",
              "summary-avg-cell",
              Number.isFinite(summaryCell?.percentage)
                ? `${summaryCell.percentage.toFixed(1)}%`
                : "—",
            ),
          );
        }
        tbody.append(row);
      }
      const average = make("tr", "overall-average-row");
      average.append(make("th", "", "Average"));
      if (summaryColumns.length) {
        for (let i = 0; i < columns.length; i += 1) average.append(make("td"));
        summaryColumns.forEach((summaryColumn, index) => {
          const colAvg = snapshot.summary_averages?.[summaryColumn.key];
          const isLast = index === summaryColumns.length - 1;
          if (isLast) {
            const finalAvg = Number.isFinite(colAvg)
              ? colAvg
              : snapshot.overall_average;
            average.append(
              make(
                "th",
                "summary-avg-cell",
                Number.isFinite(finalAvg) ? `${finalAvg.toFixed(1)}%` : "—",
              ),
            );
          } else if (Number.isFinite(colAvg)) {
            average.append(make("th", "summary-avg-cell", `${colAvg.toFixed(1)}%`));
          } else {
            average.append(make("td"));
          }
        });
      } else {
        for (let i = 1; i < columns.length; i += 1) average.append(make("td"));
        average.append(
          make(
            "th",
            "",
            Number.isFinite(snapshot.overall_average)
              ? `${snapshot.overall_average.toFixed(1)}%`
              : "—",
          ),
        );
      }
      tbody.append(average);
      table.append(thead, tbody);
      wrapper.append(table);
      article.append(
        wrapper,
        make(
          "p",
          "report-note",
          snapshot.grade_note ||
            "Overall average is the simple average of available subject assessment percentages. No school-specific weighting or pass threshold is applied.",
        ),
      );
    }

    article.append(make("h4", "section-title", "Attendance"));
    const attendance = snapshot.attendance || {};
    if (attendance.total_marks > 0) {
      const summary = make("div", "attendance-summary");
      for (const [label, count] of [
        ["Present", attendance.present],
        ["Absent", attendance.absent],
      ]) {
        const stat = make("div", `attendance-stat attendance-${label.toLowerCase()}`);
        stat.append(
          make("b", "", count),
          make(
            "span",
            "",
            `${label} · ${((count / attendance.total_marks) * 100).toFixed(1)}%`,
          ),
        );
        summary.append(stat);
      }
      article.append(
        summary,
        make(
          "p",
          "report-note",
          "Percentages are based on all submitted attendance marks for the selected class, term, and academic year.",
        ),
      );
    } else {
      article.append(
        make(
          "div",
          "empty-report",
          "No submitted attendance is available for this student in the selected period.",
        ),
      );
    }
    const signatures = make("div", "signature-row");
    signatures.append(
      make("div", "signature-line", "Class teacher"),
      make("div", "signature-line", "Principal / school administrator"),
    );
    article.append(signatures);
    return article;
  },
};
