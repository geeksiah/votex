// O19 Activity: one audit entry as a plain sentence ("Paused voting"), who did it and when.
// Built on the server for the page and the CSV export; the client only uses the CSV writer.
import type { IconName } from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import { dateOnly, dayTime, sameDay, timeOnly } from "@/lib/when";

export type ActivityKind = "voting" | "money" | "changes";
export type ActivityFilter = "all" | ActivityKind;

export type ActivityEntry = {
  id: string;
  kind: ActivityKind;
  icon: IconName;
  text: string;
  detail: string | null;
  reason: string | null;
  /** "You", a team member's email, "Votex" for the system, or "A former team member". */
  who: string;
  /** Day heading: "Today", "Yesterday", "Sat 21 Nov". */
  day: string;
  /** "20:30" today, else "21 Nov, 20:30". */
  when: string;
  /** Time only, for rows under a day heading on wide screens. */
  time: string;
  /** For the CSV. */
  date: string;
};

export type RawEntry = {
  id: number | string;
  created_at: string;
  actor_id: string | null;
  action: string;
  kind: string;
  target_type: string | null;
  target_id: string | null;
  reason: string | null;
  data: Record<string, unknown> | null;
};

export type DescribeContext = {
  userId: string;
  team: Map<string, string>;
  categories: Map<string, string>;
  currency: string;
  tz: string;
  now: Date;
};

export function readActivityFilter(v: string | undefined | null): ActivityFilter {
  return v === "voting" || v === "money" || v === "changes" ? v : "all";
}

const fmtDay = (iso: string | Date, tz: string, withYear: boolean) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: tz })
    .format(new Date(iso))
    .replace(",", "");

const year = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: tz }).format(new Date(iso));

const asNumber = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);

export function describe(e: RawEntry, ctx: DescribeContext): ActivityEntry {
  const { tz, now } = ctx;
  const data = e.data ?? {};
  const money = (minor: number | null, currency = ctx.currency) => (minor === null ? "" : formatMoney({ minor, currency: currency.trim() || ctx.currency }));
  const kind: ActivityKind = e.kind === "voting" || e.kind === "money" ? e.kind : "changes";

  let icon: IconName = "settings";
  let text: string;
  let detail: string | null = null;

  switch (e.action) {
    case "event.published":
      icon = "check";
      text = data.to === "live" ? "Published the event and opened voting" : "Published the event";
      break;
    case "event.paused":
      icon = "pause";
      text = "Paused voting";
      break;
    case "event.opened":
      icon = "play";
      text = data.from === "paused" ? "Opened voting again" : data.from === "scheduled" ? "Opened voting early" : "Opened voting";
      break;
    case "event.closed":
      icon = "lock";
      text = "Closed voting";
      break;
    case "category.price_changed": {
      icon = "wallet";
      const ids = Array.isArray(data.categories) ? (data.categories as unknown[]).map(String) : e.target_type === "category" && e.target_id ? [e.target_id] : [];
      const to = "price_minor" in data ? asNumber(data.price_minor) : asNumber(data.to);
      const from = asNumber(data.from);
      const what = ids.length === 1 ? (ctx.categories.get(ids[0]!) ?? "a category") : `${ids.length} categories`;
      text = to === null ? `Set ${what} back to the event price` : `Changed the price of ${what} to ${money(to)}`;
      if (e.target_type === "category") detail = from === null ? "Was the event price" : `Was ${money(from)}`;
      break;
    }
    case "event.settings_changed": {
      const s = settingSentence(data, money, tz);
      icon = s.icon;
      text = s.text;
      detail = s.detail;
      break;
    }
    case "payment.mismatch": {
      icon = "alert";
      text = `Stopped payment ${e.target_id ?? ""}`.trim();
      const cur = typeof data.currency === "string" ? data.currency.toUpperCase() : ctx.currency;
      const got = asNumber(data.got);
      const expected = asNumber(data.expected);
      detail =
        got !== null && expected !== null
          ? `Paid ${money(got, cur)} instead of ${money(expected, ctx.currency)}. No votes were added.`
          : "The amount did not match. No votes were added.";
      break;
    }
    case "offline.added":
    case "offline.approved":
    case "offline.rejected": {
      icon = e.action === "offline.rejected" ? "close" : e.action === "offline.approved" ? "check" : "plus";
      const n = asNumber(data.votes) ?? 0;
      const verb = e.action === "offline.added" ? "Added" : e.action === "offline.approved" ? "Approved" : "Rejected";
      text = `${verb} ${n.toLocaleString("en-GH")} offline ${n === 1 ? "vote" : "votes"}`;
      const amount = asNumber(data.amount_minor);
      detail = e.action === "offline.added" ? `${amount ? `${money(amount)} · ` : ""}waiting for a second approval` : e.reason ? `Reason: ${e.reason}` : null;
      break;
    }
    case "judge.submitted":
      icon = "check";
      text = `${typeof data.judge === "string" ? data.judge : "A judge"} submitted their scores`;
      detail = typeof data.category_id === "string" ? (ctx.categories.get(data.category_id) ?? null) : null;
      break;
    case "round.scores_released":
      icon = "chart";
      text = "Released the judges' scores";
      detail = e.reason ? `Reason: ${e.reason}` : null;
      break;
    case "flag.held":
    case "flag.released":
    case "flag.fine":
      icon = e.action === "flag.held" ? "pause" : "check";
      text = `${e.action === "flag.held" ? "Held the votes on" : e.action === "flag.released" ? "Released the votes on" : "Marked as fine:"} "${typeof data.title === "string" ? data.title : "a flag"}"`;
      detail = [typeof data.summary === "string" ? data.summary : null, e.reason ? `Note: ${e.reason}` : null].filter(Boolean).join(" · ") || null;
      break;
    case "event.duplicated":
      icon = "copy";
      text = "Made this event as a copy";
      break;
    default: {
      // Actions added later read as "Category: hidden" until they get their own sentence.
      const [thing, ...rest] = e.action.split(".");
      const verb = rest.join(" ").replace(/_/g, " ");
      text = `${(thing ?? "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}${verb ? `: ${verb}` : ""}`;
      if (kind === "money") icon = "wallet";
      else if (kind === "voting") icon = "chart";
    }
  }

  const who = e.actor_id === null ? "Votex" : e.actor_id === ctx.userId ? "You" : (ctx.team.get(e.actor_id) ?? "A former team member");
  const yesterday = new Date(now.getTime() - 86_400_000);
  const today = sameDay(e.created_at, now, tz);
  const time = timeOnly(e.created_at, tz);
  const otherYear = year(e.created_at, tz) !== year(now, tz);
  const day = today ? "Today" : sameDay(e.created_at, yesterday, tz) ? "Yesterday" : fmtDay(e.created_at, tz, otherYear);
  const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(otherYear ? { year: "numeric" } : {}), timeZone: tz }).format(new Date(e.created_at));

  return {
    id: String(e.id),
    kind,
    icon,
    text,
    detail,
    reason: e.reason?.trim() || null,
    who,
    day,
    when: today ? time : `${short}, ${time}`,
    time,
    date: dateOnly(e.created_at, tz),
  };
}

/** One locked setting changed after voting opened: data { field, from, to }. */
function settingSentence(data: Record<string, unknown>, money: (m: number | null) => string, tz: string): { icon: IconName; text: string; detail: string | null } {
  const { field, from, to } = data;
  const when = (v: unknown) => (typeof v === "string" && v ? dayTime(v, tz) : null);
  const picks = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : null);
  switch (field) {
    case "price_minor":
      return { icon: "wallet", text: to === null ? "Removed the vote price" : `Changed the vote price to ${money(asNumber(to))}`, detail: asNumber(from) === null ? null : `Was ${money(asNumber(from))}` };
    case "quick_picks":
      return { icon: "settings", text: `Changed the vote choices to ${picks(to) ?? "none"}`, detail: picks(from) ? `Were ${picks(from)}` : null };
    case "opens_at":
      return { icon: "calendar", text: when(to) ? `Moved the opening time to ${when(to)}` : "Removed the opening time", detail: when(from) ? `Was ${when(from)}` : null };
    case "closes_at":
      return { icon: "calendar", text: when(to) ? `Moved the closing time to ${when(to)}` : "Removed the closing time", detail: when(from) ? `Was ${when(from)}` : null };
    case "show_live_results":
      return { icon: "eye", text: to ? "Showed live results" : "Hid live results", detail: null };
    case "hide_results_last_hours": {
      const h = asNumber(to);
      return { icon: "eye", text: h === null ? "Stopped hiding results near the close" : `Hid results for the last ${h} ${h === 1 ? "hour" : "hours"}`, detail: null };
    }
    case "flag_unusual":
      return { icon: "alert", text: to ? "Turned on flags for unusual voting" : "Turned off flags for unusual voting", detail: null };
    case "poll_limit": {
      const n = asNumber(to);
      return { icon: "settings", text: `Set ${n ?? 1} free ${n === 1 ? "vote" : "votes"} per person in each category`, detail: asNumber(from) !== null ? `Was ${asNumber(from)}` : null };
    }
    case "max_votes_per_phone": {
      const n = asNumber(to);
      return { icon: "phone", text: n === null ? "Removed the vote limit per phone" : `Set a limit of ${n.toLocaleString("en-GH")} votes per phone`, detail: null };
    }
    default:
      return { icon: "settings", text: "Changed the event settings", detail: null };
  }
}

const kindLabel: Record<ActivityKind, string> = { voting: "Voting", money: "Money", changes: "Changes" };

/** CSV with a byte-order mark so Excel reads "GH₵" correctly. */
export function activityCsv(rows: ActivityEntry[]): string {
  const esc = (v: string) => {
    let s = v;
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Date", "Time", "Who", "What", "Details", "Reason", "Type"];
  const lines = rows.map((r) => [r.date, r.time, r.who, r.text, r.detail ?? "", r.reason ?? "", kindLabel[r.kind]].map(esc).join(","));
  return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
