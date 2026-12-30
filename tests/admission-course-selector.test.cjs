const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("admission form uses one searchable course selector and submits the selected course ID", () => {
  const page = fs.readFileSync("src/app/admission/page.tsx", "utf8");

  assert.match(page, /id="course-search"/);
  assert.match(page, /list="aiit-course-suggestions"/);
  assert.match(page, /<input type="hidden" name="courseId" value=\{selectedCourse\} \/>/);
  assert.match(page, /Please choose a course from the suggestions before continuing/);
  assert.doesNotMatch(page, /id="course-select"/);
  assert.doesNotMatch(page, /courseDropdownRef/);
  assert.doesNotMatch(page, /Type to filter courses, choose a suggestion, or use the dropdown/);
});
