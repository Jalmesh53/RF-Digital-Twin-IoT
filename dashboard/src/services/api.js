export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') ||
  (import.meta.env.DEV ? '/api' : 'http://127.0.0.1:8000/api');

export class ApiError extends Error {
  constructor(message, { status = null, detail = null, isNetworkError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.isNetworkError = isNetworkError;
  }
}

function formatErrorDetail(detail, fallback) {
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const loc = Array.isArray(item.loc) ? item.loc.slice(1).join('.') : '';
        return loc ? `${loc}: ${item.msg}` : item.msg || JSON.stringify(item);
      })
      .join('; ');
  }
  return String(detail);
}

async function request(path, { method = 'GET', body = undefined, signal = undefined } = {}) {
  const url = `${API_BASE_URL}${path}`;
  const headers = {};
  const init = { method, headers, signal };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Backend unavailable — unable to reach FastAPI server', {
      isNetworkError: true,
      detail: err.message,
    });
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // Ignore non-JSON error body
    }
    const detail = formatErrorDetail(payload?.detail, `HTTP ${response.status} ${response.statusText}`);
    throw new ApiError(detail, { status: response.status, detail });
  }

  return response.json();
}

function withQuery(path, params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  });
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

// Simulation endpoints
export const getSimulationStatus = (signal) => request('/simulation/status', { signal });

export const getSimulationMetadata = (runId, signal) =>
  request(withQuery('/simulation/metadata', { run_id: runId }), { signal });

export const getSimulationCoverage = (runId, signal) =>
  request(withQuery('/simulation/coverage', { run_id: runId }), { signal });

export const getSimulationPoints = (runId, signal) =>
  request(withQuery('/simulation/points', { run_id: runId }), { signal });

export const getSimulationPaths = (runId, signal) =>
  request(withQuery('/simulation/paths', { run_id: runId }), { signal });

export async function downloadSimulationCsv(runId) {
  const url = `${API_BASE_URL}${withQuery('/simulation/export', { run_id: runId })}`;
  let response;
  try {
    response = await fetch(url);
  } catch (err) {
    throw new ApiError('Backend unavailable during CSV export', { isNetworkError: true, detail: err.message });
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    throw new ApiError(formatErrorDetail(payload?.detail, `Export failed (HTTP ${response.status})`), {
      status: response.status,
      detail: payload?.detail,
    });
  }
  const returnedRunId = response.headers.get('X-Simulation-Run-ID');
  if (runId && returnedRunId && returnedRunId !== runId) {
    throw new ApiError('Simulation run changed during export; please retry.', { status: 409 });
  }
  const blob = await response.blob();
  triggerBlobDownload(blob, 'simulated.csv');
  return returnedRunId;
}

// Telemetry and measurement endpoints
export const getHealth = (signal) => request('/health', { signal });

export const getDevices = (device, signal) =>
  request(withQuery('/devices', { device }), { signal });

export const getTelemetryLatest = (device, signal) =>
  request(withQuery('/telemetry/latest', { device }), { signal });

export const getTelemetryHistory = (device, limit = 200, signal) =>
  request(withQuery('/telemetry/history', { device, limit }), { signal });

export const getMeasurements = (device, limit = 200, signal) =>
  request(withQuery('/measurements', { device, limit }), { signal });

export async function downloadMeasurementsCsv(device) {
  const url = `${API_BASE_URL}${withQuery('/measurements/export', { device })}`;
  let response;
  try {
    response = await fetch(url);
  } catch (err) {
    throw new ApiError('Backend unavailable during CSV export', { isNetworkError: true, detail: err.message });
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    throw new ApiError(formatErrorDetail(payload?.detail, `Export failed (HTTP ${response.status})`), {
      status: response.status,
      detail: payload?.detail,
    });
  }
  const blob = await response.blob();
  triggerBlobDownload(blob, 'measured.csv');
}

export const getSession = (signal) => request('/session', { signal });

export const startSession = () => request('/session/start', { method: 'POST' });

export const stopSession = () => request('/session/stop', { method: 'POST' });

export const assignPosition = (position) =>
  request('/position', { method: 'POST', body: position });

function triggerBlobDownload(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
export const getValidation = (run_id, signal) => request(withQuery("/validation/results", { run_id }), { signal });
