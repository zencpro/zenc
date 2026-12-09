import { readFileSync } from "node:fs";

// A user inserted by hand without these leaves NULLs that the auth service cannot read: listing users
// answers 500 "Database error finding users". Accounts the service creates itself always have them.
const REQUIRED = [
  "created_at", "updated_at", "confirmation_token", "recovery_token", "email_change", "email_change_token_new", "email_change_token_current",
  "phone_change", "phone_change_token", "reauthentication_token",
];

describe.each(["supabase/seed.sql", "supabase/dev-owner.sql", "supabase/dev-professional.sql"])("%s", (file) => {
  it("fills every column the auth service reads as text or time", () => {
    const sql = readFileSync(file, "utf8").replace(/--.*$/gm, "");
    const inserts = [...sql.matchAll(/insert into auth\.users \(([^)]*)\)/g)];

    expect(inserts.length).toBeGreaterThan(0);
    for (const [, columns] of inserts) {
      const listed = columns.split(",").map((column) => column.trim());

      expect(REQUIRED.filter((column) => !listed.includes(column))).toEqual([]);
    }
  });
});
