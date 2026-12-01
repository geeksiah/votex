import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getJudgeCategory } from "@/lib/judge-portal";
import { JudgeScoring } from "./scoring";

export const metadata: Metadata = { title: "Scoring" };
export const dynamic = "force-dynamic";

// O9b · Judge scoring: the category's entries with search and filters; tablet and desktop show the list and
// scoring side by side, phones open one entry at a time.
export default async function JudgeCategoryPage({ params }: { params: Promise<{ judge: string; category: string }> }) {
  const { judge, category } = await params;
  const data = await getJudgeCategory(judge, category);
  if (!data) notFound();
  if (data.locked) redirect(`/judge/${judge}/${category}/submit`);
  const a = data.assignment;
  return (
    <JudgeScoring
      judgeId={judge}
      categoryId={category}
      judgeName={a.judgeName}
      context={`${a.eventName} · ${data.roundLabel}`}
      categoryName={a.categoryName}
      criteria={data.criteria}
      entries={data.entries}
    />
  );
}
