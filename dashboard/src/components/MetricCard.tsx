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
      className={`flex flex-col gap-1 rounded-xl bg-white p-3 sm:gap-1.5 sm:p-4 ${
        warn ? "border-2 border-dc-warn-border" : "border-2 border-white"
      } ${className}`}
    >
      <span className="text-dc-muted">{label}</span>
      <span
        className={`font-mono font-medium ${
          compact ? "text-[28px] leading-tight" : "text-4xl leading-none"
        }`}
      >
        {value}
      </span>
      {hint ? (
        <span className={warn ? "font-semibold text-dc-warn-ink" : "text-dc-muted"}>{hint}</span>
      ) : null}
      {children}
    </article>
  );
}