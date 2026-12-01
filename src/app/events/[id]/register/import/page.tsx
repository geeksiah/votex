import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { emailReady } from "@/lib/email";
import { RegisterImport } from "./register-import";

export const metadata: Metadata = { title: "Import the voter register" };
export const dynamic = "force-dynamic";

// O10 · Import: choose a file, check it, import. Locked once voting opens.
export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, role, organiser, event } = await requireEvent(id, `/events/${id}/register/import`);
  if (event.type !== "election") notFound();
  if (!(role === "owner" || role === "admin") || !["draft", "scheduled"].includes(event.status)) redirect(`/events/${id}/register`);
  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="register" bare="touch">
      <RegisterImport eventId={id} emailReady={emailReady()} />
    </EventShell>
  );
}
