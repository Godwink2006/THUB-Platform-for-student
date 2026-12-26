import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../js/my-attendance.js", import.meta.url), "utf8");
const context = vm.createContext({ document: { addEventListener() {} } });
vm.runInContext(source, context);

test("attendance uses the recorder even when the session teacher differs", () => {
  assert.equal(context.getAttendanceAuthorId({ created_by: "admin", teacher_id: "teacher" }), "admin");
});

test("attendance falls back to the session teacher when created_by is null", () => {
  assert.equal(context.getAttendanceAuthorId({ created_by: null, teacher_id: "teacher" }), "teacher");
  assert.equal(context.getAttendanceAuthorId({ created_by: null, teacher_id: null }), "");
});
