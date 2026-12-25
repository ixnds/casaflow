/**
 * CasaFlow API client with automatic JWT access-token refresh and
 * clean Spanish error extraction.
 */

const TOKEN_STORAGE_KEY = "depflow_tokens";
const LEGACY_TOKEN_KEY = "casaflow_tokens";

export function getStoredTokens() {
  try {
    const raw =
      localStorage.getItem(TOKEN_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_TOKEN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens) {
  if (!tokens) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    return;
  }
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}

export function clearStoredTokens() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}

function extractErrorMessage(payload, fallback = "Ocurrió un error inesperado.") {
  if (!payload) return fallback;
  if (typeof payload === "string") return payload;
  if (payload.detail) return payload.detail;
  const firstKey = Object.keys(payload)[0];
  if (firstKey) {
    const val = payload[firstKey];
    if (Array.isArray(val) && val.length > 0) return `${val[0]}`;
    if (typeof val === "string") return val;
  }
  return fallback;
}

let refreshPromise = null;

async function refreshAccessToken() {
  const tokens = getStoredTokens();
  if (!tokens?.refresh) {
    clearStoredTokens();
    return null;
  }
  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/token/refresh/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: tokens.refresh }),
    })
      .then(async (res) => {
        if (!res.ok) {
          clearStoredTokens();
          return null;
        }
        const data = await res.json();
        const updated = {
          access: data.access,
          refresh: data.refresh || tokens.refresh,
        };
        setStoredTokens(updated);
        return updated.access;
      })
      .catch(() => {
        clearStoredTokens();
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiRequest(path, options = {}) {
  const { method = "GET", body, auth = true, _retried = false } = options;
  const headers = {
    Accept: "application/json",
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
  };

  if (auth) {
    const tokens = getStoredTokens();
    if (tokens?.access) {
      headers.Authorization = `Bearer ${tokens.access}`;
    }
  }

  const response = await fetch(path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (response.status === 401 && auth && !_retried) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      return apiRequest(path, { ...options, _retried: true });
    }
    window.dispatchEvent(new CustomEvent("casaflow:unauthorized"));
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const err = new Error(extractErrorMessage(data, `Error ${response.status}`));
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data;
}

export const api = {
  // Auth
  login: (username, password) =>
    apiRequest("/api/auth/token/", {
      method: "POST",
      body: { username, password },
      auth: false,
    }),
  register: (payload) =>
    apiRequest("/api/auth/register/", {
      method: "POST",
      body: payload,
      auth: false,
    }),
  me: () => apiRequest("/api/auth/me/"),

  // Dashboard summary & history
  getDashboardSummary: (month) =>
    apiRequest(`/api/dashboard/summary/${month ? `?month=${month}` : ""}`),
  getDashboardHistory: (months = 6) =>
    apiRequest(`/api/dashboard/history/?months=${months}`),

  // Incomes
  listIncomes: () => apiRequest("/api/incomes/"),
  createIncome: (body) => apiRequest("/api/incomes/", { method: "POST", body }),
  updateIncome: (id, body) =>
    apiRequest(`/api/incomes/${id}/`, { method: "PATCH", body }),
  deleteIncome: (id) => apiRequest(`/api/incomes/${id}/`, { method: "DELETE" }),

  // Fixed Bills
  listFixedBills: () => apiRequest("/api/fixed-bills/"),
  createFixedBill: (body) =>
    apiRequest("/api/fixed-bills/", { method: "POST", body }),
  updateFixedBill: (id, body) =>
    apiRequest(`/api/fixed-bills/${id}/`, { method: "PATCH", body }),
  deleteFixedBill: (id) =>
    apiRequest(`/api/fixed-bills/${id}/`, { method: "DELETE" }),
  markFixedBillPaid: (id, body = {}) =>
    apiRequest(`/api/fixed-bills/${id}/mark-paid/`, { method: "POST", body }),

  // Variable Categories
  listVariableCategories: (month) =>
    apiRequest(`/api/variable-categories/${month ? `?month=${month}` : ""}`),
  createVariableCategory: (body) =>
    apiRequest("/api/variable-categories/", { method: "POST", body }),
  updateVariableCategory: (id, body) =>
    apiRequest(`/api/variable-categories/${id}/`, { method: "PATCH", body }),
  deleteVariableCategory: (id) =>
    apiRequest(`/api/variable-categories/${id}/`, { method: "DELETE" }),

  // Variable Expenses
  listVariableExpenses: (params = {}) => {
    const query = new URLSearchParams();
    if (params.month) query.set("month", params.month);
    if (params.category) query.set("category", params.category);
    if (params.tag) query.set("tag", params.tag);
    const qs = query.toString();
    return apiRequest(`/api/variable-expenses/${qs ? `?${qs}` : ""}`);
  },
  createVariableExpense: (body) =>
    apiRequest("/api/variable-expenses/", { method: "POST", body }),
  updateVariableExpense: (id, body) =>
    apiRequest(`/api/variable-expenses/${id}/`, { method: "PATCH", body }),
  deleteVariableExpense: (id) =>
    apiRequest(`/api/variable-expenses/${id}/`, { method: "DELETE" }),

  // Email Rules
  listEmailRules: () => apiRequest("/api/email-rules/"),
  createEmailRule: (body) =>
    apiRequest("/api/email-rules/", { method: "POST", body }),
  updateEmailRule: (id, body) =>
    apiRequest(`/api/email-rules/${id}/`, { method: "PATCH", body }),
  deleteEmailRule: (id) =>
    apiRequest(`/api/email-rules/${id}/`, { method: "DELETE" }),

  // Bill Alerts & Simulator
  listBillAlerts: (statusFilter) =>
    apiRequest(
      `/api/bill-alerts/${statusFilter ? `?status=${statusFilter}` : ""}`
    ),
  updateBillAlert: (id, body) =>
    apiRequest(`/api/bill-alerts/${id}/`, { method: "PATCH", body }),
  confirmBillAlert: (id, applyToBill = true) =>
    apiRequest(`/api/bill-alerts/${id}/confirm/`, {
      method: "POST",
      body: { apply_to_bill: applyToBill },
    }),
  dismissBillAlert: (id) =>
    apiRequest(`/api/bill-alerts/${id}/dismiss/`, { method: "POST" }),
  markBillAlertPaid: (id) =>
    apiRequest(`/api/bill-alerts/${id}/mark-paid/`, { method: "POST" }),
  simulateBillArrival: (body = {}) =>
    apiRequest("/api/bills/simulate/", { method: "POST", body }),

  // Integrations (Gmail IMAP, Gemini, Google Calendar, Webhooks)
  getIntegrationsStatus: () => apiRequest("/api/integrations/status/"),
  syncGmailNow: (body = { days: 14, limit: 50 }) =>
    apiRequest("/api/integrations/sync-gmail/", { method: "POST", body }),
  testGoogleCalendar: () =>
    apiRequest("/api/integrations/test-calendar/", { method: "POST", body: {} }),
};
