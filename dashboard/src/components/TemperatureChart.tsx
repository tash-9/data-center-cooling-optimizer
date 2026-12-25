import {
  buildTemperatureChart,
  temperatureChartHeight,
  temperatureChartViewBox,
} from "../lib/temperatureChart";
import { Reading } from "../types";

interface TemperatureChartProps {
  readings: Reading[];
  forecastC?: number;
  compact?: boolean;
}

export default function TemperatureChart({
  readings,
  forecastC,
  compact = false,
}: TemperatureChartProps) {
  const chart = buildTemperatureChart(readings.slice(-50), forecastC);
  const height = compact ? 180 : temperatureChartHeight;

  return (
    <div className={compact ? "" : "relative ml-11"}>
      <svg
        role="img"
        aria-label={chart.ariaLabel}
        width="100%"
        height={height}
        viewBox={temperatureChartViewBox}
        preserveAspectRatio="none"
        className="block"
      >
        <path d="M0 240H800M0 176H800M0 16H800" stroke="#dde3ea" fill="none" vectorEffect="non-scaling-stroke" />
        <path
          d="M0 128H800"
          stroke="#b45f06"
          strokeDasharray="6 4"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M0 48H800"
          stroke="#9c1c1c"
          strokeWidth={2}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        {chart.hasData ? (
          <>
            <path
              d={chart.measuredPath}
              stroke="#1550a8"
              strokeWidth={3}
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {chart.forecastPath ? (
              <path
                d={chart.forecastPath}
                stroke="#1550a8"
                strokeWidth={3}
                strokeDasharray="4 5"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </>
        ) : null}
      </svg>
      {!compact ? (
        <>
          <span className="absolute -left-11 top-2 text-xs text-dc-muted">{chart.yLabels.top}</span>
          <span className="absolute -left-11 top-10 text-xs text-dc-crit">{chart.yLabels.crit}</span>
          <span className="absolute -left-11 top-[7.5rem] text-xs text-dc-warn-ink">{chart.yLabels.warn}</span>
          <span className="absolute -left-11 top-[14rem] text-xs text-dc-muted">{chart.yLabels.bottom}</span>
        </>
      ) : (
        <span className="mt-1 block text-[13px] text-dc-muted">
          Lines: critical 32 °C (solid), warning 27 °C (dashed)
        </span>
      )}
    </div>
  );
}