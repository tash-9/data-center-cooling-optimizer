import { useEffect, useMemo, useRef, useState } from "react";
import { buildTemperatureChart } from "../lib/temperatureChart";
import { Reading } from "../types";

interface TemperatureChartProps {
  readings: Reading[];
  forecastC?: number;
  warnC?: number;
  critC?: number;
  compact?: boolean;
}

export default function TemperatureChart({
  readings,
  forecastC,
  warnC = 27,
  critC = 32,
  compact = false,
}: TemperatureChartProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: compact ? 220 : 280 });
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const update = () => {
      setSize({
        width: Math.max(280, node.clientWidth),
        height: compact ? 220 : 280,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [compact]);

  const chart = useMemo(
    () => buildTemperatureChart(readings, forecastC, warnC, critC, size.width, size.height),
    [readings, forecastC, warnC, critC, size.width, size.height],
  );

  return (
    <div ref={frame} className="relative w-full">
      <svg
        role="img"
        aria-label={chart.ariaLabel}
        width={chart.width}
        height={chart.height}
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        className="block max-w-full"
      >
        {chart.yTicks.map((tick) => (
          <g key={`${tick.label}-${tick.y}`}>
            <line
              x1={46}
              x2={chart.width - 18}
              y1={tick.y}
              y2={tick.y}
              stroke={tick.value === critC ? "#e07a7a" : tick.value === warnC ? "#b0893e" : "#243238"}
              strokeDasharray={tick.value === warnC ? "5 4" : undefined}
            />
            <text x={40} y={tick.labelY} textAnchor="end" dominantBaseline="middle" fill="#93a4a8" fontSize="11">
              {tick.label}
            </text>
          </g>
        ))}
        {chart.xTicks.map((tick) => (
          <text
            key={tick.key}
            x={tick.x}
            y={chart.height - 10}
            textAnchor="middle"
            fill="#93a4a8"
            fontSize="11"
          >
            {tick.label}
          </text>
        ))}
        {chart.hasData ? (
          <>
            <path d={chart.areaPath} fill="rgba(58, 163, 154, 0.16)" />
            <path d={chart.measuredPath} fill="none" stroke="#3aa39a" strokeWidth={2.4} />
            {chart.forecastPath ? (
              <path d={chart.forecastPath} fill="none" stroke="#3aa39a" strokeWidth={2.4} strokeDasharray="5 5" />
            ) : null}
            {chart.forecastX !== null ? (
              <g>
                <line
                  x1={chart.forecastX}
                  x2={chart.forecastX}
                  y1={16}
                  y2={chart.height - 32}
                  stroke="#3aa39a"
                  strokeDasharray="3 4"
                />
                <text x={chart.forecastX} y={14} textAnchor="end" fill="#9bb0b4" fontSize="11">
                  +15 min
                </text>
              </g>
            ) : null}
            {chart.points.map((point) => (
              <circle
                key={point.key}
                cx={point.x}
                cy={point.y}
                r={compact ? 3 : 4}
                fill={point.forecast ? "#0e1418" : "#3aa39a"}
                stroke="#3aa39a"
                tabIndex={0}
                role="img"
                aria-label={point.label}
                onMouseEnter={() => setHover(point.label)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(point.label)}
                onBlur={() => setHover(null)}
              >
                <title>{point.label}</title>
              </circle>
            ))}
          </>
        ) : (
          <text x={chart.width / 2} y={chart.height / 2} textAnchor="middle" fill="#93a4a8" fontSize="13">
            No readings in this period. Try a longer range.
          </text>
        )}
      </svg>
      {hover ? (
        <p className="pointer-events-none absolute right-3 top-3 m-0 rounded-lg bg-dc-navy px-2 py-1 text-xs text-dc-ink ring-1 ring-dc-line">
          {hover}
        </p>
      ) : null}
      <p className="mt-2 mb-0 text-[13px] text-dc-muted">
        Solid line is measured temperature. Dashed line is the 15 minute forecast. Use View as table to read every
        value.
      </p>
    </div>
  );
}
