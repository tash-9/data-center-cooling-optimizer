import { Reading } from "../types";

const CHART_WIDTH = 800;
const PLOT_LEFT = 56;
const CHART_HEIGHT = 240;
const TEMP_MIN = 20;
const TEMP_MAX = 34;
const PAD_Y = 16;

function yForTemp(temp: number): number {
  const clamped = Math.min(TEMP_MAX, Math.max(TEMP_MIN, temp));
  const ratio = (clamped - TEMP_MIN) / (TEMP_MAX - TEMP_MIN);
  return CHART_HEIGHT - PAD_Y - ratio * (CHART_HEIGHT - PAD_Y * 2);
}

function xForIndex(index: number, count: number): number {
  if (count <= 1) return CHART_WIDTH;
  return PLOT_LEFT + (index / (count - 1)) * (CHART_WIDTH - PLOT_LEFT);
}

function buildPolyline(readings: Reading[]): string {
  if (readings.length === 0) return "";
  return readings
    .map((reading, index) => {
      const x = Math.round(xForIndex(index, readings.length));
      const y = Math.round(yForTemp(reading.temperature_c));
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join("");
}

export interface TemperatureChartModel {
  measuredPath: string;
  areaPath: string;
  forecastPath: string;
  ariaLabel: string;
  yLabels: { top: string; crit: string; warn: string; bottom: string };
  yPositions: { top: number; crit: number; warn: number; bottom: number };
  warnY: number;
  critY: number;
  hasData: boolean;
}

export function buildTemperatureChart(
  readings: Reading[],
  forecastC: number | undefined,
  warnC = 27,
  critC = 32,
): TemperatureChartModel {
  const last = readings[readings.length - 1];
  const first = readings[0];
  const measuredPath = buildPolyline(readings);
  const areaPath = measuredPath
    ? `${measuredPath}L${Math.round(xForIndex(readings.length - 1, readings.length))} ${CHART_HEIGHT - PAD_Y}L${Math.round(xForIndex(0, readings.length))} ${CHART_HEIGHT - PAD_Y}Z`
    : "";

  let forecastPath = "";
  if (last && forecastC !== undefined && readings.length > 0) {
    const startX = Math.round(xForIndex(readings.length - 1, readings.length));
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
    areaPath,
    forecastPath,
    ariaLabel,
    yLabels: {
      top: `${TEMP_MAX} °C`,
      crit: `${critC} °C`,
      warn: `${warnC} °C`,
      bottom: `${TEMP_MIN} °C`,
    },
    yPositions: {
      top: yForTemp(TEMP_MAX) / CHART_HEIGHT,
      crit: yForTemp(critC) / CHART_HEIGHT,
      warn: yForTemp(warnC) / CHART_HEIGHT,
      bottom: yForTemp(TEMP_MIN) / CHART_HEIGHT,
    },
    warnY: yForTemp(warnC),
    critY: yForTemp(critC),
    hasData: readings.length > 0,
  };
}

export const temperatureChartHeight = CHART_HEIGHT;
export const temperatureChartViewBox = `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`;
