import Image from "next/image";
const services: Record<string, { file: string; name: string; mono?: boolean }> =
  {
    github: { file: "github.svg", name: "GitHub", mono: true },
    drive: { file: "google-drive.png", name: "Google Drive" },
    docs: { file: "google-docs.png", name: "Google Docs" },
    sheets: { file: "google-sheets.png", name: "Google Sheets" },
    gmail: { file: "gmail.png", name: "Gmail" },
    contacts: { file: "google-contacts.png", name: "Google Contacts" },
    calendar: { file: "google-calendar.png", name: "Google Calendar" },
    fireworks: { file: "fireworks.svg", name: "Fireworks AI" },
    openai: { file: "openai.svg", name: "OpenAI", mono: true },
  };
export default function ServiceLogo({
  service,
  size = 26,
}: {
  service: string;
  size?: number;
}) {
  const item = services[service] || services.fireworks;
  return (
    <Image
      src={`/integrations/${item.file}`}
      alt={`${item.name} logo`}
      width={size}
      height={size}
      unoptimized
      className={`shrink-0 object-contain ${item.mono ? "dark:invert" : ""}`}
    />
  );
}
