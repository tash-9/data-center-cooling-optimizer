import { ReactNode } from "react";

interface MetricCardProps {
  label: string;
  value: string;
  hint?: string;
  warn?: boolean;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}

export default function MetricCard({
  label,
  value,
  hint,
  warn = false,
  compact = false,
  className = "",
  children,
}: MetricCardProps) {
  return (
    <article
      className={`flex flex-col gap-1.5 rounded-2xl bg-dc-card p-4 shadow-dc-card ${
        warn ? "ring-1 ring-dc-warn-border" : "ring-1 ring-dc-line"
      } ${className}`}
    >
      <span className="text-[13px] tracking-wide text-dc-muted">{label}</span>
      <span
        className={`font-mono font-medium text-dc-ink ${
          compact ? "text-[28px] leading-tight" : "text-[34px] leading-none"
        }`}
      >
        {value}
      </span>
      {hint ? (
        <span className={warn ? "text-sm font-medium text-dc-warn-ink" : "text-sm text-dc-muted"}>{hint}</span>
      ) : null}
      {children}
    </article>
  );
}
