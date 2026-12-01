import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getJudgeCategory } from "@/lib/judge-portal";
import { JudgeSubmitView } from "../../../views";

export const metadata: Metadata = { title: "Check and submit" };
export const dynamic = "force-dynamic";

// O9b · Check and submit: every entry with this judge's weighted score; entries without a score are
// called out (score them, or mark "Did not perform"). Submitting locks the category.
export default async function JudgeSubmitPage({ params }: { params: Promise<{ judge: string; category: string }> }) {
  const { judge, category } = await params;
  const data = await getJudgeCategory(judge, category);
  if (!data) notFound();
  return <JudgeSubmitView judge={judge} category={category} data={data} />;
}
