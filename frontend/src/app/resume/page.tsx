import { redirect } from "next/navigation";
import { RESUME_WORKSPACE_ENABLED } from "@/lib/features";

export default async function ResumePage() {
  if (!RESUME_WORKSPACE_ENABLED) redirect("/profile");
  const { default: ResumeWorkspace } = await import("@/components/ResumeWorkspace");
  return <ResumeWorkspace />;
}
