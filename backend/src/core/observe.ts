export interface Metrics {
  requests_total: number;
  errors_total: number;
  readings_total: number;
  predictions_total: number;
  fallback_total: number;
  prediction_duration_ms_sum: number;
}

export const metrics: Metrics = {
  requests_total: 0,
  errors_total: 0,
  readings_total: 0,
  predictions_total: 0,
  fallback_total: 0,
  prediction_duration_ms_sum: 0,
};
