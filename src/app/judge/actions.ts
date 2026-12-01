"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Judge portal writes. Every check (own category, not submitted, round open, 0–10) is in the database.

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const friendly = (m: string) => (m.length < 90 && !/violates|syntax|column|relation|function|policy|permission/i.test(m) ? m : "Not saved. Check your connection and try again.");

export async function saveScore(judgeId: string, categoryId: string, contestantId: string, criterionId: string, score: number | null): Promise<{ error?: string; savedAt?: string }> {
  if (![judgeId, categoryId, contestantId, criterionId].every(isId)) return { error: "Not found" };
  if (score !== null && (!Number.isInteger(score) || score < 0 || score > 10)) return { error: "Score 0 to 10" };
  const supabase = await createClient();
  if (!supabase) return { error: "Not set up yet" };
  const { data, error } = await supabase.rpc("save_judge_score", { p_judge: judgeId, p_category: categoryId, p_contestant: contestantId, p_criterion: criterionId, p_score: score });
  if (error) return { error: friendly(error.message) };
  return { savedAt: (data as string | null) ?? new Date().toISOString() };
}

export async function setDidNotPerform(judgeId: string, categoryId: string, contestantId: string, skip: boolean): Promise<{ error?: string }> {
  if (![judgeId, categoryId, contestantId].every(isId)) return { error: "Not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Not set up yet" };
  const { error } = await supabase.rpc("set_judge_skip", { p_judge: judgeId, p_category: categoryId, p_contestant: contestantId, p_skip: skip });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/judge/${judgeId}/${categoryId}`);
  return {};
}

export async function submitCategory(judgeId: string, categoryId: string): Promise<{ error?: string }> {
  if (![judgeId, categoryId].every(isId)) return { error: "Not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Not set up yet" };
  const { error } = await supabase.rpc("submit_judge_category", { p_judge: judgeId, p_category: categoryId });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/judge", "layout");
  return {};
}
