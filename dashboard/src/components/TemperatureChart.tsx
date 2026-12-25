import {
  buildTemperatureChart,
  temperatureChartHeight,
  temperatureChartViewBox,
} from "../lib/temperatureChart";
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
  const chart = buildTemperatureChart(readings.slice(-50), forecastC, warnC, critC);
  const height = compact ? 188 : temperatureChartHeight;

  return (
    <div>
      <svg
        role="img"
        aria-label={chart.ariaLabel}
        width="100%"
        height={height}
        viewBox={temperatureChartViewBox}
        preserveAspectRatio="none"
        className="block"
      >
        <path d="M56 224H800M56 16H800" stroke="#e1e8e6" fill="none" vectorEffect="non-scaling-stroke" />
        <path
          d={`M56 ${chart.warnY}H800`}
          stroke="#d7b27a"
          strokeDasharray="6 5"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M56 ${chart.critY}H800`}
          stroke="#c97a7a"
          strokeWidth={1.5}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        <text x="50" y={16} dominantBaseline="middle" textAnchor="end" fill="#5b6f72" fontSize="12">
          {chart.yLabels.top}
        </text>
        <text x="50" y={chart.critY} dominantBaseline="middle" textAnchor="end" fill="#9c3b3b" fontSize="12">
          {chart.yLabels.crit}
        </text>
        <text x="50" y={chart.warnY} dominantBaseline="middle" textAnchor="end" fill="#8a5a12" fontSize="12">
          {chart.yLabels.warn}
        </text>
        <text x="50" y={224} dominantBaseline="middle" textAnchor="end" fill="#5b6f72" fontSize="12">
          {chart.yLabels.bottom}
        </text>
        {chart.hasData ? (
          <>
            <path d={chart.areaPath} fill="rgba(43, 122, 120, 0.12)" stroke="none" />
            <path
              d={chart.measuredPath}
              stroke="#2b7a78"
              strokeWidth={2.5}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            {chart.forecastPath ? (
              <path
                d={chart.forecastPath}
                stroke="#2b7a78"
                strokeWidth={2.5}
                strokeDasharray="5 5"
                fill="none"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </>
        ) : null}
      </svg>
      <p className="mt-2 mb-0 text-[13px] text-dc-muted">
        Solid line is measured temperature. Dashed line is the 15 minute forecast.
      </p>
    </div>
  );
}
