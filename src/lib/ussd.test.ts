import { describe, expect, it } from "vitest";
import { dialExtension, matchContestants, ussdStep, type ChargeOutcome, type UssdContestant, type UssdDeps, type UssdEvent, type UssdReply } from "./ussd";

const EVENT: UssdEvent = { id: "e1", name: "Akwaaba Music Awards", slug: "ama", type: "paid_voting", status: "live", opensAt: null, closesAt: null, currency: "GHS", ussd: true };
const PEOPLE: UssdContestant[] = [
  { id: "c1", name: "Kobby Ansah", code: "AMA-12", categories: [{ id: "k1", name: "Best Song" }] },
  { id: "c2", name: "Efua Mensah", code: "AMA-07", categories: [{ id: "k1", name: "Best Song" }, { id: "k2", name: "Best Video" }] },
  { id: "c3", name: "Yaw Boateng", code: "GH-12", categories: [] },
];

function deps(over: Partial<UssdDeps> & { event?: UssdEvent | null; outcome?: ChargeOutcome } = {}): UssdDeps & { orders: unknown[] } {
  const orders: unknown[] = [];
  return {
    host: "vote.example.com",
    findEvent: async (code) => (code === "24" ? (over.event === undefined ? EVENT : over.event) : null),
    contestants: async () => PEOPLE,
    price: async () => 100,
    startOrder: async (o) => {
      orders.push(o);
      return { reference: "VX-ABCD2345", amountMinor: 100 * o.votes };
    },
    charge: async () => over.outcome ?? { kind: "prompt" },
    submitOtp: async () => ({ kind: "prompt" }),
    orders,
    ...over,
  };
}

async function run(d: UssdDeps, inputs: string[], opening = ""): Promise<UssdReply[]> {
  const out: UssdReply[] = [];
  let r = await ussdStep(null, "", d, opening);
  out.push(r);
  for (const i of inputs) {
    if (r.end) break;
    r = await ussdStep(r.state, i, d);
    out.push(r);
  }
  return out;
}

describe("ussd menu", () => {
  it("dial code → contestant → votes → pay", async () => {
    const d = deps();
    const s = await run(d, ["ama12", "10", "1"], "24");
    expect(s.map((r) => r.text)).toEqual([
      "Akwaaba Music Awards\nEnter the contestant's code",
      "Kobby Ansah - Best Song\nGHS 1.00 per vote\nHow many votes?",
      "10 votes for Kobby Ansah\nTotal GHS 10.00\n1. Pay with mobile money\n2. Cancel",
      "Approve the GHS 10.00 prompt on your phone to finish. Your votes count once paid. Ref VX-ABCD2345",
    ]);
    expect(s.at(-1)!.end).toBe(true);
    expect(d.orders).toEqual([{ categoryId: "k1", contestantId: "c1", votes: 10 }]);
    for (const r of s) expect(r.text.length).toBeLessThanOrEqual(160);
  });

  it("asks for the event code when the platform number is dialled alone", async () => {
    const s = await run(deps(), ["24"]);
    expect(s[0]!.text).toBe("Welcome to Votex\nEnter the event code");
    expect(s[1]!.text).toContain("Enter the contestant's code");
  });

  it("digits alone are ambiguous across events, so the full code is asked for", async () => {
    const s = await run(deps(), ["12"], "24");
    // AMA-12 and GH-12 both end in 12 → AMA-12 is not exact → both match
    expect(s[1]!.text).toMatch(/More than one contestant matches 12/);
  });

  it("chooses a category when a contestant is in two", async () => {
    const s = await run(deps(), ["ama07", "2", "1", "2"], "24");
    expect(s[1]!.text).toBe("Efua Mensah: choose a category\n1. Best Song\n2. Best Video");
    expect(s[2]!.text).toMatch(/^Efua Mensah - Best Video/);
    expect(s.at(-1)!.text).toBe("Cancelled. You have not been charged.");
  });

  it("explains closed, paused, web-only and unknown events", async () => {
    expect((await run(deps({ event: null }), [], "24"))[0]!.text).toBe("No event uses code 24. Check the code and dial again.");
    expect((await run(deps({ event: { ...EVENT, status: "paused" } }), [], "24"))[0]!.text).toMatch(/is paused/);
    expect((await run(deps({ event: { ...EVENT, status: "closed" } }), [], "24"))[0]!.text).toBe("Voting for Akwaaba Music Awards has closed. Results: vote.example.com/ama");
    expect((await run(deps({ event: { ...EVENT, type: "free_poll" } }), [], "24"))[0]!.text).toBe("Vote for Akwaaba Music Awards on the web: vote.example.com/ama");
    expect((await run(deps({ event: { ...EVENT, status: "scheduled" } }), [], "24"))[0]!.text).toMatch(/has not started/);
  });

  it("gives three tries, then ends", async () => {
    const s = await run(deps(), ["99", "98", "97"], "24");
    expect(s[1]!.text).toBe("No contestant with code 99.\nEnter the code again");
    expect(s[3]!.end).toBe(true);
    const v = await run(deps(), ["AMA-12", "0", "abc", "200000"], "24");
    expect(v[2]!.text).toMatch(/^Enter a number from 1 to 100,000/);
    expect(v.at(-1)!.end).toBe(true);
  });

  it("asks for the network code when the payment needs one", async () => {
    const d = deps({ outcome: { kind: "otp" } });
    const s = await run(d, ["AMA-12", "5", "1", "123456"], "24");
    expect(s[3]!.text).toBe("Enter the code sent to your phone to approve the payment");
    expect(s[4]!.text).toMatch(/^Approve the GHS 5.00 prompt/);
  });

  it("reports a failed payment and order errors", async () => {
    expect((await run(deps({ outcome: { kind: "failed", message: "Insufficient funds" } }), ["AMA-12", "5", "1"], "24")).at(-1)!.text).toBe(
      "Payment did not go through: Insufficient funds. You have not been charged. Ref VX-ABCD2345",
    );
    expect((await run(deps({ startOrder: async () => ({ error: "Voting is paused. Back soon." }) }), ["AMA-12", "5", "1"], "24")).at(-1)!.text).toBe("Voting is paused. Back soon.");
  });

  it("matches codes loosely", () => {
    expect(matchContestants(PEOPLE, "ama 12").map((c) => c.id)).toEqual(["c1"]);
    expect(matchContestants(PEOPLE, "7").map((c) => c.id)).toEqual(["c2"]);
    expect(matchContestants(PEOPLE, "x")).toEqual([]);
  });

  it("reads the event code from the dial string", () => {
    expect(dialExtension("*800*24#", "*800#")).toBe("24");
    expect(dialExtension("*800#", "*800#")).toBe("");
    expect(dialExtension("*928*01*24#", "*928*01#")).toBe("24");
    expect(dialExtension("24", "*800#")).toBe("");
  });
});
