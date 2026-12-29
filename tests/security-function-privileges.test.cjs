const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("internal SECURITY DEFINER trigger functions are not directly executable by API roles", () => {
  const migration = fs.readFileSync("drizzle/0016_restrict_internal_function_execute.sql", "utf8");
  for (const functionName of ["record_application_status_change", "rls_auto_enable"]) {
    assert.match(migration, new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${functionName}\\(\\) FROM PUBLIC, anon, authenticated`, "i"));
  }
});
