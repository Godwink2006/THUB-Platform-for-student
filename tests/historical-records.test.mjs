import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("my-attendance merges live and historical period totals accurately across filters", async () => {
  const source = await readFile(path.join(projectRoot, "js", "my-attendance.js"), "utf8");
  const elements = new Map([
    ["academicYearFilter", { value: "year-1" }],
    ["termFilter", { value: "all" }],
    ["classFilter", { value: "class-1" }],
    ["subjectFilter", { value: "all" }],
    ["periodFilter", { value: "all" }],
    ["statusFilter", { value: "all" }],
    ["overallRate", { textContent: "" }],
    ["totalPresent", { textContent: "" }],
    ["totalAbsent", { textContent: "" }],
    ["subjectCardsContainer", { innerHTML: "", appendChild() {} }],
    ["attendanceHistoryTable", {
      _html: "",
      children: [],
      set innerHTML(val) {
        this._html = val;
        if (val === "") this.children = [];
      },
      get innerHTML() {
        return this._html;
      },
      appendChild(el) {
        this.children.push(el);
      },
    }],
  ]);

  const context = vm.createContext({
    document: {
      addEventListener() {},
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => ({ tag, innerHTML: "", className: "" }),
    },
    window: {
      filterSelectionMatches(selected, candidate, allValues = ["", "all"]) {
        if (allValues.includes(selected)) return true;
        return String(selected) === String(candidate);
      },
    },
    escapeHTML: (val) => String(val ?? ""),
    parseAssessmentPeriodIds: (val) => (val === "all" || !val ? [] : val.split(",")),
  });

  vm.runInContext(source, context);
  vm.runInContext(
    `allAttendanceRecords = [
      {
        status: "Present",
        attendance: {
          academic_year_id: "year-1",
          class_id: "class-1",
          subject_id: "sub-math",
          assessment_id: "ass-3",
          date: "2026-10-01",
          terms: { name: "2nd Semester" },
          assessments: { id: "ass-3", name: "3rd Period" },
          subjects: { name: "Mathematics" },
          entered_by: { full_name: "Teacher A" }
        }
      },
      {
        status: "Absent",
        attendance: {
          academic_year_id: "year-1",
          class_id: "class-1",
          subject_id: "sub-math",
          assessment_id: "ass-3",
          date: "2026-10-02",
          terms: { name: "2nd Semester" },
          assessments: { id: "ass-3", name: "3rd Period" },
          subjects: { name: "Mathematics" },
          entered_by: { full_name: "Teacher A" }
        }
      }
    ];
    allHistoricalAttendanceSummaries = [
      {
        id: "hist-1",
        academic_year_id: "year-1",
        class_id: "class-1",
        assessment_id: "ass-1",
        present_count: 17,
        absent_count: 1,
        notes: "Transferred 1st semester totals",
        terms: { name: "1st Semester" },
        assessments: { id: "ass-1", name: "1st Period" },
        entered_by: null
      }
    ];`,
    context,
  );

  context.applyFiltersAndRender();
  assert.equal(elements.get("totalPresent").textContent, 18);
  assert.equal(elements.get("totalAbsent").textContent, 2);
  assert.equal(elements.get("overallRate").textContent, "90%");
  const rows = elements.get("attendanceHistoryTable").children;
  assert.equal(rows.length, 3);
  assert.match(rows[0].innerHTML, /2 Oct 2026/);
  assert.match(rows[1].innerHTML, /1 Oct 2026/);
  assert.match(rows[2].innerHTML, /Historical summary/);
  assert.match(rows[2].innerHTML, /17 Present/);
  assert.match(rows[2].innerHTML, /1 Absent/);

  // Filtering by a specific subject excludes whole-period historical summaries
  elements.get("subjectFilter").value = "sub-math";
  context.applyFiltersAndRender();
  assert.equal(elements.get("totalPresent").textContent, 1);
  assert.equal(elements.get("totalAbsent").textContent, 1);
  assert.equal(elements.get("overallRate").textContent, "50%");
  assert.equal(elements.get("attendanceHistoryTable").children.length, 2);
});

test("student pages query historical academic tables and realtime SQL includes student channels", async () => {
  const [gradesJs, attendanceJs, dashboardJs, realtimeSql] = await Promise.all([
    readFile(path.join(projectRoot, "js", "my-grades.js"), "utf8"),
    readFile(path.join(projectRoot, "js", "my-attendance.js"), "utf8"),
    readFile(path.join(projectRoot, "js", "dashboard.js"), "utf8"),
    readFile(path.join(projectRoot, "supabase", "realtime_student_updates.sql"), "utf8"),
  ]);

  assert.match(gradesJs, /\.from\("historical_subject_results"\)/);
  assert.match(attendanceJs, /\.from\("historical_academic_summaries"\)/);
  assert.match(dashboardJs, /\.from\("historical_academic_summaries"\)/);
  assert.match(dashboardJs, /table:\s*"historical_academic_summaries"/);

  for (const table of [
    "book_borrowings",
    "student_enrollments",
    "student_report_cards",
    "historical_academic_summaries",
    "historical_subject_results",
  ]) {
    assert.match(realtimeSql, new RegExp(`'${table}'`), `realtime SQL includes ${table}`);
  }
});
