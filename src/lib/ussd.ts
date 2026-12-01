// The USSD voting menu. Pure: every lookup and payment goes through `deps`, so the whole menu is tested
// without a database or a phone. Screens stay under 160 characters and use plain GSM text ("GHS", not "₵").
//
//   *800*24#            → event 24 → "Enter the contestant's code"
//   *800#               → "Enter the event code" → …
//   code → (category) → number of votes → "1. Pay with mobile money  2. Cancel" → mobile money prompt.

export type UssdEvent = {
  id: string;
  name: string;
  slug: string;
  type: string;
  status: "draft" | "scheduled" | "live" | "paused" | "closed";
  opensAt: string | null;
  closesAt: string | null;
  currency: string;
  ussd: boolean;
};

export type UssdContestant = { id: string; name: string; code: string; categories: { id: string; name: string }[] };

export type UssdState = {
  step: "event" | "contestant" | "category" | "votes" | "confirm" | "otp";
  eventId?: string;
  eventName?: string;
  currency?: string;
  contestantId?: string;
  contestantName?: string;
  categories?: { id: string; name: string }[];
  categoryId?: string;
  categoryName?: string;
  price?: number;
  votes?: number;
  reference?: string;
  tries?: number;
};

export type ChargeOutcome = { kind: "prompt" } | { kind: "otp" } | { kind: "failed"; message?: string } | { kind: "slow" };

export type UssdDeps = {
  host: string;
  findEvent(code: string): Promise<UssdEvent | null>;
  contestants(eventId: string): Promise<UssdContestant[]>;
  price(categoryId: string): Promise<number | null>;
  startOrder(o: { categoryId: string; contestantId: string; votes: number }): Promise<{ reference: string; amountMinor: number } | { error: string }>;
  charge(reference: string): Promise<ChargeOutcome>;
  submitOtp(reference: string, otp: string): Promise<ChargeOutcome>;
};

export type UssdReply = { end: boolean; text: string; state: UssdState };

const MAX_TRIES = 3;
const MAX_VOTES = 100_000;

const con = (text: string, state: UssdState): UssdReply => ({ end: false, text, state });
const end = (text: string, state: UssdState = { step: "event" }): UssdReply => ({ end: true, text, state });

/** Shortens names so a screen fits: "Akwaaba Music Awards 2026" stays; longer ones end in "...". */
export function short(s: string, max = 30): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
}

/** "GHS 12.50": GSM-safe, no currency symbols. */
export function plainMoney(minor: number, currency: string): string {
  const digits = currency === "UGX" || currency === "RWF" || currency === "XOF" ? 0 : 2;
  return `${currency} ${(minor / 10 ** digits).toFixed(digits)}`;
}

const strip = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");

/**
 * Finds contestants by what the voter typed. "AMA-12", "ama12" and "12" all find AMA-12 (letters are hard on a
 * keypad, so the digits alone work when they point to one contestant). More than one match means "be more exact".
 */
export function matchContestants(list: UssdContestant[], input: string): UssdContestant[] {
  const want = strip(input);
  if (!want) return [];
  const exact = list.filter((c) => strip(c.code) === want);
  if (exact.length) return exact;
  if (!/^\d+$/.test(want)) return [];
  const n = Number(want);
  return list.filter((c) => {
    const digits = c.code.replace(/\D/g, "");
    return digits !== "" && Number(digits) === n;
  });
}

/** The event code typed after the platform number: "*800*24#" with base "*800#" → "24". */
export function dialExtension(dialled: string, base: string): string {
  const d = dialled.replace(/\s/g, "").replace(/#$/, "");
  const b = base.replace(/\s/g, "").replace(/#$/, "");
  if (!d.startsWith("*")) return "";
  if (d === b) return "";
  if (d.startsWith(`${b}*`)) return d.slice(b.length + 1).split("*")[0] ?? "";
  return "";
}

/** "*800#" and event 24 → "*800*24#". */
export function dialString(base: string, code: string): string {
  return `${base.replace(/#$/, "")}*${code}#`;
}

function eventGate(e: UssdEvent | null, code: string, host: string): UssdReply | null {
  if (!e || e.status === "draft") return end(`No event uses code ${code}. Check the code and dial again.`);
  const name = short(e.name);
  if (e.type !== "paid_voting") return end(`Vote for ${name} on the web: ${host}/${e.slug}`);
  if (!e.ussd) return end(`${name} takes votes on the web: ${host}/${e.slug}`);
  if (e.status === "closed" || (e.closesAt && new Date(e.closesAt) <= new Date())) return end(`Voting for ${name} has closed. Results: ${host}/${e.slug}`);
  if (e.status === "paused") return end(`Voting for ${name} is paused. Please try again later.`);
  if (e.status !== "live" || (e.opensAt && new Date(e.opensAt) > new Date())) return end(`Voting for ${name} has not started yet. Please try again later.`);
  if (e.currency !== "GHS") return end(`Pay for ${name} votes on the web: ${host}/${e.slug}`);
  return null;
}

async function toVotes(state: UssdState, deps: UssdDeps): Promise<UssdReply> {
  const price = await deps.price(state.categoryId!);
  if (!price || price <= 0) return end("Voting is not ready for this category yet. Please try again later.");
  const next: UssdState = { ...state, step: "votes", price, tries: 0 };
  return con(`${short(state.contestantName!, 24)} - ${short(state.categoryName!, 24)}\n${plainMoney(price, state.currency!)} per vote\nHow many votes?`, next);
}

async function afterContestant(c: UssdContestant, state: UssdState, deps: UssdDeps): Promise<UssdReply> {
  const base: UssdState = { ...state, contestantId: c.id, contestantName: c.name, tries: 0 };
  if (c.categories.length === 0) return end(`${short(c.name)} is not taking votes right now.`);
  if (c.categories.length === 1) return toVotes({ ...base, categoryId: c.categories[0]!.id, categoryName: c.categories[0]!.name }, deps);
  const list = c.categories.slice(0, 6);
  const lines = list.map((k, i) => `${i + 1}. ${short(k.name, 22)}`).join("\n");
  return con(`${short(c.name, 24)}: choose a category\n${lines}`, { ...base, step: "category", categories: list });
}

async function afterEventCode(code: string, state: UssdState, deps: UssdDeps): Promise<UssdReply> {
  const clean = code.replace(/\D/g, "");
  const e = clean ? await deps.findEvent(clean) : null;
  const gate = eventGate(e, clean || code, deps.host);
  if (gate) return gate;
  return con(`${short(e!.name)}\nEnter the contestant's code`, { step: "contestant", eventId: e!.id, eventName: e!.name, currency: e!.currency, tries: 0 });
}

/**
 * One step of the menu. `input` is what the voter just typed ("" when the session opens). `opening` is the
 * event code from the dial string, if any. Returns the screen and the state to keep for the next step.
 */
export async function ussdStep(state: UssdState | null, input: string, deps: UssdDeps, opening = ""): Promise<UssdReply> {
  const text = input.trim();
  if (!state) {
    if (opening) return afterEventCode(opening, { step: "event" }, deps);
    return con("Welcome to Votex\nEnter the event code", { step: "event", tries: 0 });
  }
  const tries = (state.tries ?? 0) + 1;

  switch (state.step) {
    case "event": {
      if (!text) return tries >= MAX_TRIES ? end("No code entered. Dial again when you have it.") : con("Enter the event code", { ...state, tries });
      return afterEventCode(text, state, deps);
    }

    case "contestant": {
      const found = text ? matchContestants(await deps.contestants(state.eventId!), text) : [];
      if (found.length === 1) return afterContestant(found[0]!, state, deps);
      if (tries >= MAX_TRIES) return end("We could not find that contestant. Check the code on their poster and dial again.");
      if (found.length > 1) return con(`More than one contestant matches ${short(text, 12)}. Enter the full code, e.g. ${short(found[0]!.code, 16)}`, { ...state, tries });
      return con(`No contestant with code ${short(text, 12) || "(blank)"}.\nEnter the code again`, { ...state, tries });
    }

    case "category": {
      const i = Number(text) - 1;
      const k = Number.isInteger(i) ? state.categories?.[i] : undefined;
      if (!k) {
        if (tries >= MAX_TRIES) return end("No category chosen. Dial again to vote.");
        const lines = (state.categories ?? []).map((c, n) => `${n + 1}. ${short(c.name, 22)}`).join("\n");
        return con(`Reply with a number\n${lines}`, { ...state, tries });
      }
      return toVotes({ ...state, categoryId: k.id, categoryName: k.name, categories: undefined }, deps);
    }

    case "votes": {
      const n = /^\d{1,6}$/.test(text) ? Number(text) : NaN;
      if (!Number.isInteger(n) || n < 1 || n > MAX_VOTES) {
        if (tries >= MAX_TRIES) return end("No votes chosen. Dial again to vote.");
        return con(`Enter a number from 1 to ${MAX_VOTES.toLocaleString("en")}\nHow many votes?`, { ...state, tries });
      }
      const total = state.price! * n;
      return con(
        `${n.toLocaleString("en")} vote${n === 1 ? "" : "s"} for ${short(state.contestantName!, 24)}\nTotal ${plainMoney(total, state.currency!)}\n1. Pay with mobile money\n2. Cancel`,
        { ...state, step: "confirm", votes: n, tries: 0 },
      );
    }

    case "confirm": {
      if (text === "2") return end("Cancelled. You have not been charged.");
      if (text !== "1") {
        if (tries >= MAX_TRIES) return end("Cancelled. You have not been charged.");
        return con("Reply 1 to pay or 2 to cancel", { ...state, tries });
      }
      const order = await deps.startOrder({ categoryId: state.categoryId!, contestantId: state.contestantId!, votes: state.votes! });
      if ("error" in order) return end(short(order.error, 150));
      return paid(await deps.charge(order.reference), { ...state, reference: order.reference }, order.amountMinor);
    }

    case "otp": {
      if (!/^\d{4,8}$/.test(text)) {
        if (tries >= MAX_TRIES) return end(`Payment not finished. Ref ${state.reference}. You have not been charged.`);
        return con("Enter the code sent to your phone", { ...state, tries });
      }
      return paid(await deps.submitOtp(state.reference!, text), state, state.price! * state.votes!);
    }
  }
}

function paid(outcome: ChargeOutcome, state: UssdState, amountMinor: number): UssdReply {
  const ref = state.reference!;
  const amount = plainMoney(amountMinor, state.currency!);
  switch (outcome.kind) {
    case "prompt":
    case "slow":
      return end(`Approve the ${amount} prompt on your phone to finish. Your votes count once paid. Ref ${ref}`);
    case "otp":
      return con("Enter the code sent to your phone to approve the payment", { ...state, step: "otp", tries: 0 });
    case "failed":
      return end(`Payment did not go through${outcome.message ? `: ${short(outcome.message, 60)}` : ""}. You have not been charged. Ref ${ref}`);
  }
}
