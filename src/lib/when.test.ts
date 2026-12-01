import { describe, expect, it } from "vitest";
import { dateTime, dayRange, dayTime, dayYearTime, maskPayer, timeOnly } from "./when";

describe("when", () => {
  const at = "2026-12-01T09:00:00Z";
  it("formats in Ghana time", () => {
    expect(timeOnly(at)).toBe("9:00");
    expect(dayTime(at)).toBe("Tue 1 Dec, 9:00");
    expect(dayYearTime(at)).toBe("Tue 1 Dec 2026, 9:00");
    expect(dateTime("2025-12-14T22:00:00Z")).toBe("14 Dec 2025, 22:00");
    expect(dayRange(at, "2026-12-20T23:59:00Z")).toBe("Tue 1 Dec – Sun 20 Dec 2026");
  });
  it("masks voters", () => {
    expect(maskPayer("0240000318")).toBe("024 ••• 318");
    expect(maskPayer("233240000318")).toBe("024 ••• 318");
    expect(maskPayer("kobby@gmail.com")).toBe("k•••@gmail.com");
    expect(maskPayer(null)).toBe("—");
    expect(maskPayer("024 ••• 318 #9f2c41d0a7be3e15")).toBe("024 ••• 318");
  });
});
