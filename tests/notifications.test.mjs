import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("student notifications categorize library due, timetable changes, and fee reminders with deep links and urgency styling", async () => {
  const notificationsJs = await readFile(
    path.join(projectRoot, "js", "notifications.js"),
    "utf8",
  );
  const notificationsCss = await readFile(
    path.join(projectRoot, "css", "notifications.css"),
    "utf8",
  );
  const myTimetableJs = await readFile(
    path.join(projectRoot, "js", "my-timetable.js"),
    "utf8",
  );

  const metaFnMatch = notificationsJs.match(
    /function getStudentNotificationMeta\(item\)\s*\{[\s\S]*?\r?\n\s{2}\}/,
  );
  assert.ok(metaFnMatch, "getStudentNotificationMeta should exist in js/notifications.js");

  const context = vm.createContext({});
  vm.runInContext(
    `${metaFnMatch[0]}\nglobalThis.getStudentNotificationMeta = getStudentNotificationMeta;`,
    context,
  );

  const libDueSoon = context.getStudentNotificationMeta({
    type: "student_library_due_alert",
    title: "Library Book Due Tomorrow",
    message: '"Physics 101" is due tomorrow.',
  });
  assert.equal(libDueSoon.urgent, true);
  assert.equal(libDueSoon.label, "Library due");
  assert.equal(libDueSoon.href, "/html/books.html");
  assert.equal(libDueSoon.actionLabel, "Open Library");

  const libOverdue = context.getStudentNotificationMeta({
    type: "student_library_due_alert",
    title: "Overdue Library Book",
    message: '"Physics 101" is 3 days overdue.',
  });
  assert.equal(libOverdue.urgent, true);
  assert.equal(libOverdue.label, "Overdue book");
  assert.equal(libOverdue.href, "/html/books.html");

  const timetableChanged = context.getStudentNotificationMeta({
    type: "student_timetable_update",
    title: "Class Timetable Updated",
    message: "Your class timetable was updated.",
  });
  assert.equal(timetableChanged.label, "Timetable");
  assert.equal(timetableChanged.href, "/html/my-timetable.html?refresh=1");
  assert.equal(timetableChanged.actionLabel, "View Timetable");

  const examFee = context.getStudentNotificationMeta({
    type: "student_fee_due_reminder",
    title: "Exam Clearance Fee Reminder",
    message: "Clear balance before Final Exams.",
  });
  assert.equal(examFee.urgent, true);
  assert.equal(examFee.label, "Exam clearance");
  assert.equal(examFee.href, "/html/my-fees.html");
  assert.equal(examFee.actionLabel, "View Fees");

  const reportCard = context.getStudentNotificationMeta({
    type: "report_card",
    title: "Report Card Ready",
    message: "Term 1 Report Card is available.",
  });
  assert.equal(reportCard.href, "/html/my-report-cards.html?type=report_card");
  assert.equal(reportCard.actionLabel, "View report cards");

  // Preserve escaping, realtime delete handling, and forced timetable cache bypass
  assert.match(notificationsJs, /escapeHTML\(item\.title \|\| ""\)/);
  assert.match(notificationsJs, /escapeHTML\(item\.message \|\| ""\)/);
  assert.match(notificationsJs, /event:\s*"DELETE"/);
  assert.match(notificationsJs, /notif-type-badge/);
  assert.match(myTimetableJs, /new URLSearchParams\(window\.location\.search\)\.get\("refresh"\) === "1"/);
  assert.match(notificationsCss, /\.notif-type-badge\.is-urgent/);
  assert.match(notificationsCss, /body\.app-dark \.notif-item\.is-unread\.is-urgent/);
});
