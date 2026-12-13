type StatusTone = "success" | "warning" | "danger" | "neutral";

const TONE_CLASSES: Record<StatusTone, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning:
    "border-[var(--kwoms-warning-border)] bg-[var(--kwoms-warning-bg)] text-[var(--kwoms-warning-text)]",
  danger: "border-red-200 bg-red-50 text-red-900",
  neutral: "border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] text-[var(--kwoms-text-muted)]",
};

interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
}

export function StatusBadge({ label, tone = "neutral" }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}
