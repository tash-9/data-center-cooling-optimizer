import { Reading } from "../types";

export interface ChartPoint {
  x: number;
  y: number;
  label: string;
  temperature: number;
  time: number;
  key: string;
  forecast?: boolean;
}

export interface TemperatureChartModel {
  width: number;
  height: number;
  measuredPath: string;
  areaPath: string;
  forecastPath: string;
  points: ChartPoint[];
  yTicks: Array<{ value: number; y: number; labelY: number; label: string }>;
  xTicks: Array<{ x: number; label: string; key: string }>;
  warnY: number;
  critY: number;
  forecastX: number | null;
  ariaLabel: string;
  hasData: boolean;
}

const PAD = { top: 16, right: 18, bottom: 32, left: 46 };

function niceRange(values: number[], warnC: number, critC: number): { min: number; max: number } {
  const dataMin = values.length ? Math.min(...values) : 20;
  const dataMax = values.length ? Math.max(...values) : 34;
  const min = Math.floor(Math.min(dataMin, warnC, 20) - 1);
  const max = Math.ceil(Math.max(dataMax, critC, 28) + 1);
  return { min, max: Math.max(max, min + 4) };
}

export function buildTemperatureChart(
  readings: Reading[],
  forecastC: number | undefined,
  warnC: number,
  critC: number,
  width: number,
  height: number,
): TemperatureChartModel {
  const plotW = Math.max(40, width - PAD.left - PAD.right);
  const plotH = Math.max(40, height - PAD.top - PAD.bottom);
  const temps = readings.map((item) => item.temperature_c);
  if (forecastC !== undefined) temps.push(forecastC);
  const { min, max } = niceRange(temps, warnC, critC);

  const times = readings.map((item) => new Date(item.recorded_at).getTime());
  const start = times[0] ?? Date.now();
  const lastTime = times[times.length - 1] ?? start;
  const forecastTime = lastTime + 15 * 60_000;
  const end = forecastC !== undefined ? forecastTime : lastTime;
  const span = Math.max(end - start, 60_000);

  const xFor = (time: number) => PAD.left + ((time - start) / span) * plotW;
  const yFor = (temp: number) => PAD.top + (1 - (temp - min) / (max - min)) * plotH;

  const points: ChartPoint[] = readings.map((reading, index) => ({
    x: xFor(times[index]),
    y: yFor(reading.temperature_c),
    temperature: reading.temperature_c,
    time: times[index],
    key: reading.reading_id,
    label: `${reading.temperature_c.toFixed(1)} °C · ${new Date(times[index]).toLocaleTimeString()}`,
  }));

  const measuredPath = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join("");
  const areaPath = points.length
    ? `${measuredPath}L${points[points.length - 1].x.toFixed(1)} ${(PAD.top + plotH).toFixed(1)}L${points[0].x.toFixed(1)} ${(PAD.top + plotH).toFixed(1)}Z`
    : "";

  let forecastPath = "";
  let forecastX: number | null = null;
  if (forecastC !== undefined && points.length) {
    const last = points[points.length - 1];
    forecastX = xFor(forecastTime);
    const forecastY = yFor(forecastC);
    forecastPath = `M${last.x.toFixed(1)} ${last.y.toFixed(1)}L${forecastX.toFixed(1)} ${forecastY.toFixed(1)}`;
    points.push({
      x: forecastX,
      y: forecastY,
      temperature: forecastC,
      time: forecastTime,
      forecast: true,
      key: `forecast-${lastTime}`,
      label: `Forecast ${forecastC.toFixed(1)} °C · +15 min`,
    });
  }

  const yTicks = [max, critC, warnC, min]
    .filter((value, index, all) => all.indexOf(value) === index)
    .map((value) => ({
      value,
      y: yFor(value),
      labelY: yFor(value),
      label: `${value} °C`,
    }))
    .sort((left, right) => left.y - right.y);
  for (let index = 1; index < yTicks.length; index += 1) {
    if (yTicks[index].labelY - yTicks[index - 1].labelY < 14) {
      yTicks[index].labelY = yTicks[index - 1].labelY + 14;
    }
  }

  const xTicks = [start, start + span / 2, end].map((time, index) => ({
    x: xFor(time),
    label: new Date(time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }),
    key: `tick-${index}`,
  }));

  const first = readings[0];
  const last = readings[readings.length - 1];
  return {
    width,
    height,
    measuredPath,
    areaPath,
    forecastPath,
    points,
    yTicks,
    xTicks,
    warnY: yFor(warnC),
    critY: yFor(critC),
    forecastX,
    ariaLabel:
      first && last
        ? `Temperature from ${first.temperature_c} to ${last.temperature_c} degrees${
            forecastC !== undefined ? `, forecast ${forecastC} degrees in 15 minutes` : ""
          }`
        : "Temperature trend",
    hasData: readings.length > 0,
  };
}
