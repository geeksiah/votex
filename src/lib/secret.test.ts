import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.BALLOT_SECRET = "test-secret";
const { keyedHash, maskContact, receiptCode, sixDigitCode } = await import("./secret");

describe("secret helpers", () => {
  it("hashes per purpose", () => {
    expect(keyedHash("123456", "code")).toHaveLength(64);
    expect(keyedHash("123456", "code")).not.toBe(keyedHash("123456", "token"));
  });
  it("makes six-digit codes and readable receipts", () => {
    for (let i = 0; i < 50; i++) {
      expect(sixDigitCode()).toMatch(/^\d{6}$/);
      expect(receiptCode()).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    }
  });
  it("masks contacts", () => {
    expect(maskContact({ email: "abena@ridgeview.edu.gh", phone: null })).toBe("a•••@ridgeview.edu.gh");
    expect(maskContact({ email: null, phone: "+233244550771" })).toBe("024 ••• 771");
  });
});
