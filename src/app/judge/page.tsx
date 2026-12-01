import type { Metadata } from "next";
import { requireJudge } from "@/lib/judge-portal";
import { JudgeHomeView } from "./views";

export const metadata: Metadata = { title: "Judge" };
export const dynamic = "force-dynamic";

// O9b · Judge home: "Akwaaba, {name}", the categories this judge was given with progress and status.
export default async function JudgeHomePage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const { email, assignments } = await requireJudge("/judge");
  return <JudgeHomeView email={email} assignments={assignments} done={done} />;
}
