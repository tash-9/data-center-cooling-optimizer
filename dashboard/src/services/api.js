const TOKEN_KEY = "dc_token";
const ROLE_KEY = "dc_role";
const USER_KEY = "dc_user";

export function getSession() {
  return {
    token: localStorage.getItem(TOKEN_KEY),
    role: localStorage.getItem(ROLE_KEY),
    username: localStorage.getItem(USER_KEY),
  };
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request(path, options = {}) {
  const session = getSession();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  const response = await fetch(`/api${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.detail || "request failed");
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function login(username, password) {
  const data = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  localStorage.setItem(TOKEN_KEY, data.token);
  localStorage.setItem(ROLE_KEY, data.role);
  localStorage.setItem(USER_KEY, data.username);
  return data;
}

export const api = {
  readings: () => request("/readings"),
  alerts: () => request("/alerts"),
  reports: () => request("/reports"),
  thresholds: () => request("/thresholds"),
  ingest: (reading) => request("/readings", { method: "POST", body: JSON.stringify(reading) }),
};
