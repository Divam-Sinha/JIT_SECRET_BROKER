const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const TOKEN_KEY = 'jit_broker_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let body = options.body;
  if (body !== undefined && body !== null && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  } else if (typeof body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
  });

  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    const error = new Error(data.error || data.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  health() {
    return request('/api/health');
  },
  login(email, password) {
    return request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  },
  me() {
    return request('/api/auth/me');
  },
  listRequests() {
    return request('/api/requests');
  },
  createRequest(payload) {
    return request('/api/requests', {
      method: 'POST',
      body: payload,
    });
  },
  approveRequest(id, payload = {}) {
    return request(`/api/requests/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: payload,
    });
  },
  rejectRequest(id, payload = {}) {
    return request(`/api/requests/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: payload,
    });
  },
  revealCredential(id) {
    return request(`/api/requests/${encodeURIComponent(id)}/reveal`, {
      method: 'POST',
    });
  },
  revokeRequest(id, payload = {}) {
    return request(`/api/requests/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
      body: payload,
    });
  },
  listAudit() {
    return request('/api/audit');
  },
  verifyAudit() {
    return request('/api/audit/verify');
  },
};