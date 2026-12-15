import { redirect } from "next/navigation";
export default function AnalyticsPage() {
  redirect("/dashboard?insights=1#insights");
}
