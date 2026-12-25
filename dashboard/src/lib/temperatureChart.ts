import { Reading } from "../types";

const CHART_WIDTH = 800;
const CHART_HEIGHT = 240;
const TEMP_MIN = 20;
const TEMP_MAX = 34;

function yForTemp(temp: number): number {
  const clamped = Math.min(TEMP_MAX, Math.max(TEMP_MIN, temp));
  const ratio = (clamped - TEMP_MIN) / (TEMP_MAX - TEMP_MIN);
  return CHART_HEIGHT - ratio * CHART_HEIGHT;
}

function buildPolyline(readings: Reading[], lastIndex: number): string {
  if (readings.length === 0) return "";
  const slice = readings.slice(0, lastIndex + 1);
  const step = slice.length <= 1 ? CHART_WIDTH : CHART_WIDTH / (slice.length - 1);
  return slice
    .map((reading, index) => {
      const x = Math.round(index * step);
      const y = Math.round(yForTemp(reading.temperature_c));
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join("");
}

export interface TemperatureChartModel {
  measuredPath: string;
  forecastPath: string;
  ariaLabel: string;
  yLabels: { top: string; crit: string; warn: string; bottom: string };
  hasData: boolean;
}

export function buildTemperatureChart(
  readings: Reading[],
  forecastC: number | undefined,
): TemperatureChartModel {
  const last = readings[readings.length - 1];
  const first = readings[0];
  const measuredPath = buildPolyline(readings, readings.length - 1);

  let forecastPath = "";
  if (last && forecastC !== undefined && readings.length > 0) {
    const step = readings.length <= 1 ? CHART_WIDTH : CHART_WIDTH / (readings.length - 1);
    const startX = Math.round((readings.length - 1) * step);
    const startY = Math.round(yForTemp(last.temperature_c));
    const endX = CHART_WIDTH;
    const endY = Math.round(yForTemp(forecastC));
    forecastPath = `M${startX} ${startY}L${endX} ${endY}`;
  }

  const ariaLabel =
    first && last
      ? `Temperature from ${first.temperature_c} to ${last.temperature_c} degrees${
          forecastC !== undefined ? `, forecast ${forecastC} degrees` : ""
        }`
      : "Temperature trend";

  return {
    measuredPath,
    forecastPath,
    ariaLabel,
    yLabels: {
      top: `${TEMP_MAX} °C`,
      crit: "32 °C",
      warn: "27 °C",
      bottom: `${TEMP_MIN} °C`,
    },
    hasData: readings.length > 0,
  };
}

export const temperatureChartHeight = CHART_HEIGHT;
export const temperatureChartViewBox = `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`;