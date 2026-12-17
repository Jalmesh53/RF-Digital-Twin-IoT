/**
 * Formatting helpers that strictly preserve numeric 0 as valid
 * and render null / undefined as '—'.
 */

export function isPresent(value) {
  return value !== null && value !== undefined && !(typeof value === 'number' && Number.isNaN(value));
}

export function formatNumber(value, decimals = 2, unit = '') {
  if (!isPresent(value)) return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const formatted = num.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatInteger(value, unit = '') {
  if (!isPresent(value)) return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const formatted = Math.round(num).toLocaleString('en-US');
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatSigned(value, decimals = 2, unit = '') {
  if (!isPresent(value)) return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const sign = num > 0 ? '+' : '';
  const formatted = `${sign}${num.toFixed(decimals)}`;
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatDurationMs(ms) {
  if (!isPresent(ms)) return '—';
  const totalSec = Math.floor(Number(ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatBytes(bytes) {
  if (!isPresent(bytes)) return '—';
  const num = Number(bytes);
  if (num < 1024) return `${num} B`;
  return `${(num / 1024).toFixed(1)} KiB`;
}

export function formatUtcTimestamp(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function formatShortUtc(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toISOString().slice(11, 19) + 'Z';
}

export function formatMac(mac) {
  if (!mac || typeof mac !== 'string') return '—';
  if (mac.length !== 12) return mac;
  return mac.match(/.{1,2}/g).join(':').toUpperCase();
}
