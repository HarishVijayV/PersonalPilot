import AuthFrame from "@/components/AuthFrame";

export default function WelcomeLayout({ children }: { children: React.ReactNode }) {
  return <AuthFrame>{children}</AuthFrame>;
}
