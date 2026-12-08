// Small fetch wrapper: base URL, Bearer token, query strings and readable errors.

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

const TOKEN_KEY = 'supportqueue.token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

let unauthorizedHandler = null;

/** Called with no arguments whenever an authenticated request comes back 401. */
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

/** Builds "?a=1&b=2", skipping undefined, null, empty strings and false. */
export function toQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    qs.set(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

async function readError(res) {
  const type = res.headers.get('content-type') || '';
  let data = null;
  let message = `${res.status} ${res.statusText || 'Request failed'}`;
  try {
    if (type.includes('application/json')) {
      data = await res.json();
      if (data && typeof data.error === 'string') message = data.error;
      else if (data && typeof data.message === 'string') message = data.message;
    } else {
      const text = (await res.text()).trim();
      if (text) message = text.length > 300 ? `${text.slice(0, 300)}…` : text;
    }
  } catch {
    // keep the status-line message
  }
  return new ApiError(res.status, message, data);
}

async function send(path, { method = 'GET', body, query, auth = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_URL}${path}${toQuery(query)}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, `Cannot reach the API at ${API_URL}. Is the backend running?`);
  }

  if (!res.ok) {
    const err = await readError(res);
    if (res.status === 401 && auth && token && unauthorizedHandler) unauthorizedHandler();
    throw err;
  }
  return res;
}

/** JSON request. Returns parsed JSON (or null for an empty body). */
export async function api(path, options = {}) {
  const res = await send(path, options);
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) return res.json();
  const text = await res.text();
  return text || null;
}

/** Downloads a file from an authenticated endpoint and saves it with the given name. */
export async function downloadFile(path, query, filename) {
  const res = await send(path, { query, auth: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Lets the navbar badge know alert counts may have changed. */
export function notifyAlertsChanged() {
  window.dispatchEvent(new Event('sla-alerts:changed'));
}
