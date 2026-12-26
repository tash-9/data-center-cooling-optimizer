import {
  AlertItem,
  AlertsResponse,
  ReadingsResponse,
  ReportResponse,
  Session,
  Thresholds,
} from "../types";

const TOKEN_KEY = "dc_token";
const ROLE_KEY = "dc_role";
const USER_KEY = "dc_user";
export const SESSION_EXPIRED_EVENT = "dc-session-expired";

export function getSession(): Session {
  return {
    token: localStorage.getItem(TOKEN_KEY),
    role: localStorage.getItem(ROLE_KEY),
    username: localStorage.getItem(USER_KEY),
  };
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const session = getSession();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Cannot reach the server");
    }
    throw new Error("Cannot reach the server");
  } finally {
    window.clearTimeout(timer);
  }
  const data = (await response.json().catch(() => ({}))) as { detail?: string };
  if (response.status === 401 && !path.startsWith("/auth/login")) {
    clearSession();
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    const error = new Error("Session expired") as Error & { status?: number };
    error.status = 401;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(data.detail || "request failed") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data as T;
}

export async function login(username: string, password: string): Promise<Session> {
  const data = await request<{ token: string; role: string; username: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  localStorage.setItem(TOKEN_KEY, data.token);
  localStorage.setItem(ROLE_KEY, data.role);
  localStorage.setItem(USER_KEY, data.username);
  return data;
}

function readingsQuery(nodeId?: string, hours?: number): string {
  const params = new URLSearchParams();
  if (nodeId) params.set("node_id", nodeId);
  if (hours) params.set("hours", String(hours));
  const query = params.toString();
  return query ? `/readings?${query}` : "/readings";
}

export const api = {
  readings: (nodeId?: string, hours?: number) => request<ReadingsResponse>(readingsQuery(nodeId, hours)),
  alerts: (nodeId?: string) =>
    request<AlertsResponse>(nodeId ? `/alerts?node_id=${encodeURIComponent(nodeId)}` : "/alerts"),
  reports: (nodeId?: string, fmt = "json") => {
    const params = new URLSearchParams({ fmt });
    if (nodeId) params.set("node_id", nodeId);
    return request<ReportResponse>(`/reports?${params.toString()}`);
  },
  downloadReport: (nodeId?: string) => {
    const params = new URLSearchParams({ fmt: "text" });
    if (nodeId) params.set("node_id", nodeId);
    return request<ReportResponse>(`/reports?${params.toString()}`);
  },
  thresholds: () => request<Thresholds>("/thresholds"),
  saveThresholds: (payload: Thresholds) =>
    request<Thresholds>("/thresholds", { method: "PUT", body: JSON.stringify(payload) }),
  undoThresholds: () => request<Thresholds & { undone: boolean }>("/thresholds/undo", { method: "POST" }),
  acknowledge: (alertId: string) => request<AlertItem>(`/alerts/${alertId}/acknowledge`, { method: "POST" }),
  resolve: (alertId: string) => request<AlertItem>(`/alerts/${alertId}/resolve`, { method: "POST" }),
  decideRecommendation: (payload: { reading_id: string; node_id: string; decision: "accepted" | "declined" }) =>
    request("/recommendations/decision", { method: "POST", body: JSON.stringify(payload) }),
  ingest: (reading: Record<string, unknown>) =>
    request("/readings", { method: "POST", body: JSON.stringify(reading) }),
};
