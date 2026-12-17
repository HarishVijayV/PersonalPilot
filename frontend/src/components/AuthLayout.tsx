import Link from "next/link";
import Icon from "./Icon";
import AuthFrame from "./AuthFrame";

type AuthProps = {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
};

export default function AuthLayout(props: AuthProps) {
  return <AuthFrame><AuthPanel {...props} /></AuthFrame>;
}

export function AuthPanel({
  title,
  subtitle,
  children,
  footer,
}: AuthProps) {
  return (
    <><div className="py-3">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
            {subtitle}
          </p>
          <div className="mt-6">{children}</div>
          <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
            {footer}
          </p>
        </div>
        <p className="mt-6 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <Icon name="shield" size={13} />
          Your workspace. You approve the next step.
        </p>
        <Link
          href="/setup"
          className="mt-4 text-[10px] text-[var(--text-muted)] underline underline-offset-4"
        >
          Workspace owner setup
        </Link>
    </>
  );
}
export const fieldClass =
  "w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-page)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]";
export const labelClass =
  "mb-1.5 block text-xs font-medium text-[var(--text-secondary)]";
export const buttonClass =
  "w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50";
