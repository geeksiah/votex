import { describe, expect, it } from "vitest";
import { intlDigits, maskPhone, networkOf } from "./phone";

describe("phone", () => {
  it("normalises Ghana numbers", () => {
    expect(intlDigits("0244 123 456")).toBe("233244123456");
    expect(intlDigits("+233 24 412 3456")).toBe("233244123456");
    expect(intlDigits("233244123456")).toBe("233244123456");
    expect(intlDigits("244123456")).toBe("233244123456");
    expect(intlDigits("12")).toBeNull();
  });
  it("masks", () => expect(maskPhone("233244123318")).toBe("024 ••• 318"));
  it("finds the network from the gateway, then the prefix", () => {
    expect(networkOf("233244123456")).toBe("mtn");
    expect(networkOf("233204123456")).toBe("vod");
    expect(networkOf("233574123456")).toBe("atl");
    expect(networkOf("233244123456", "VODAFONE")).toBe("vod");
    expect(networkOf("233244123456", "AirtelTigo")).toBe("atl");
    expect(networkOf("254712345678")).toBeNull();
  });
});
