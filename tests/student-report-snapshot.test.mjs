import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tag, text = "") {
    this.tag = tag;
    this.textContent = text;
    this.children = [];
  }
  append(...children) {
    this.children.push(...children);
  }
}

function render(snapshot) {
  const window = { location: { href: "https://example.com/html/my-report-cards.html" } };
  const document = {
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new Element("#text", text),
  };
  const source = readFileSync(new URL("../js/student-report-snapshot.js", import.meta.url), "utf8");
  vm.runInNewContext(source, { window, document, URL });
  return window.StudentReportSnapshot.render(snapshot);
}

function find(node, tag) {
  return [...(node.tag === tag ? [node] : []), ...node.children.flatMap((child) => find(child, tag))];
}

test("renders saved grades, averages and attendance from the snapshot", () => {
  const report = render({
    school: { name: "Example School", logo_url: "https://example.com/logo.png" },
    student: { name: "Alex" },
    columns: [{ key: "a", name: "Assessment" }],
    column_groups: [{ label: "Term", count: 1 }],
    subjects: [{ id: "math", name: "Mathematics" }],
    grades: [{ subject_id: "math", column_key: "a", score: 80, maximum_marks: 100 }],
    overall_average: 80,
    attendance: { present: 8, absent: 2, total_marks: 10 },
  });
  assert.equal(find(report, "table").length, 1);
  assert.equal(find(report, "img")[0]?.src, "https://example.com/logo.png");
  assert.ok(find(report, "th").some((cell) => cell.textContent === "80.0%"));
  assert.ok(find(report, "span").some((cell) => cell.textContent === "Present · 80.0%"));
  assert.ok(find(report, "div").some((node) => node.className === "attendance-stat attendance-present"));
});

test("renders multi-period summary columns, summary averages, and custom grade notes", () => {
  const report = render({
    school: { name: "Example School" },
    student: { name: "Mary" },
    columns: [
      { key: "p1", name: "1st Period" },
      { key: "p2", name: "2nd Period" },
    ],
    column_groups: [{ label: "1st Semester", count: 2 }],
    summary_group_label: "Semesters & Annual",
    summary_columns: [
      { key: "sem1", name: "1st Sem Avg" },
      { key: "annual", name: "Annual Avg" },
    ],
    subjects: [{ id: "eng", name: "English" }],
    grades: [
      { subject_id: "eng", column_key: "p1", score: 80, maximum_marks: 100 },
      { subject_id: "eng", column_key: "p2", score: 90, maximum_marks: 100 },
    ],
    subject_summaries: [
      { subject_id: "eng", key: "sem1", percentage: 85 },
      { subject_id: "eng", key: "annual", percentage: 85 },
    ],
    summary_averages: { sem1: 85, annual: 85 },
    overall_average: 85,
    grade_note: "Includes historical records from 1st Semester.",
  });

  const headers = find(report, "th").map((cell) => cell.textContent);
  assert.ok(headers.includes("Semesters & Annual"));
  assert.ok(headers.includes("1st Sem Avg"));
  assert.ok(headers.includes("Annual Avg"));
  assert.ok(find(report, "td").some((cell) => cell.className === "summary-avg-cell" && cell.textContent === "85.0%"));
  assert.ok(find(report, "p").some((p) => p.textContent === "Includes historical records from 1st Semester."));
});

test("ignores unsafe school logo protocols in saved report snapshots", () => {
  const report = render({
    school: { name: "Example School", logo_url: "javascript:alert(1)" },
  });
  assert.equal(find(report, "img").length, 0);
});

test("renders empty states when no grades or attendance exist", () => {
  const report = render({});
  assert.equal(find(report, "table").length, 0);
  assert.ok(find(report, "div").some((node) => node.textContent.includes("No submitted attendance")));
});

test("student report cards page loads snapshot renderer and styles summary columns", () => {
  const html = readFileSync(new URL("../html/my-report-cards.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../css/my-report-cards.css", import.meta.url), "utf8");
  const js = readFileSync(new URL("../js/my-report-cards.js", import.meta.url), "utf8");

  assert.match(html, /<script[^>]+src="\/js\/student-report-snapshot\.js"/);
  assert.match(html, /<script[^>]+src="\/js\/my-report-cards\.js"/);
  assert.match(js, /StudentReportSnapshot\.render/);
  assert.match(css, /\.summary-col-heading/);
  assert.match(css, /\.summary-avg-cell/);
});
