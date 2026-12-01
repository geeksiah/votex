import { describe, expect, it } from "vitest";
import { checkRegister, guessRegisterField, normalisePhone, readRegister } from "./register";

describe("voter register files", () => {
  it("guesses columns from headings", () => {
    expect(["Student ID", "Full name", "College", "School email", "Phone number", "Notes"].map(guessRegisterField)).toEqual(["member_id", "name", "group", "email", "phone", "skip"]);
    expect(guessRegisterField("Index No")).toBe("member_id");
  });

  it("normalises Ghana numbers", () => {
    expect(normalisePhone("024 455 0771")).toBe("+233244550771");
    expect(normalisePhone("+234 803 000 1111")).toBe("+2348030001111");
    expect(normalisePhone("12")).toBeNull();
  });

  it("counts what is ready, twice, or cannot get a code", () => {
    const csv = "Student ID,Name,College,Email\nA1,Abena,Eng,abena@x.edu\na1,Twin,Eng,t@x.edu\nA2,Kofi,Sci,\n,Nobody,Sci,n@x.edu\nA3,Esi,Sci,not-an-email\n";
    const r = readRegister(csv);
    const c = checkRegister(r.table, r.fields, r.hasHeader);
    expect(c.total).toBe(5);
    expect(c.rows.map((x) => x.member_id)).toEqual(["A1", "A2", "A3"]);
    expect(c.duplicates).toEqual([3]);
    expect(c.missing).toEqual([5]);
    expect(c.noContact).toEqual([4, 6]);
    expect(c.badEmail).toEqual([6]);
  });
});
