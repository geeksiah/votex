import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNext } from "@/app/sign-in/auth-helpers";
import { SignInFlow } from "@/app/sign-in/sign-in-flow";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Judge sign in" };

// O9b · Judge sign in: the email the invite came to, then a 6-digit code.
export default async function JudgeSignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const to = next?.startsWith("/judge") ? safeNext(next) : "/judge";
  const supabase = await createClient();
  const claims = supabase ? (await supabase.auth.getClaims()).data?.claims : null;
  if (claims?.sub) redirect(to);
  return <SignInFlow next={to} linkFailed={error === "link"} variant="judge" />;
}
