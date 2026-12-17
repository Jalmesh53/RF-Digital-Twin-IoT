import { useCallback, useEffect, useRef, useState } from 'react';
import { getDevices, getHealth, getSession, getTelemetryHistory } from '../services/api';

const POLL_INTERVAL_MS = 1000;

function sampleKey(s) {
  return `${s.device}|${s.boot}|${s.uptime_ms}|${s.received_utc}`;
}

export function useTelemetryData() {
  const [backendConnected, setBackendConnected] = useState(false);
  const [health, setHealth] = useState(null);
  const [devices, setDevices] = useState([]);
  const [history, setHistory] = useState([]);
  const [session, setSession] = useState({ session_id: null, position: null });
  const [error, setError] = useState(null);
  const [lastSyncUtc, setLastSyncUtc] = useState(null);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef(null);
  const historySigRef = useRef('');

  const poll = useCallback(async () => {
    if (inFlightRef.current || !mountedRef.current) return;
    inFlightRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const [healthRes, devicesRes, historyRes, sessionRes] = await Promise.all([
        getHealth(controller.signal),
        getDevices(undefined, controller.signal),
        getTelemetryHistory(undefined, 200, controller.signal),
        getSession(controller.signal),
      ]);

      if (!mountedRef.current) return;

      setBackendConnected(true);
      setHealth(healthRes);
      setDevices(devicesRes);
      setSession(sessionRes);
      setError(null);
      setLastSyncUtc(new Date().toISOString());

      // Only update history state if the sample set actually changed
      const seen = new Set();
      const deduped = [];
      for (const s of historyRes) {
        const key = sampleKey(s);
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(s);
        }
      }
      const sig = deduped.length
        ? `${deduped.length}:${sampleKey(deduped[0])}:${sampleKey(deduped[deduped.length - 1])}`
        : 'empty';
      if (sig !== historySigRef.current) {
        historySigRef.current = sig;
        setHistory(deduped);
      }
    } catch (err) {
      if (err.name === 'AbortError' || !mountedRef.current) return;
      if (err.isNetworkError) {
        setBackendConnected(false);
      }
      setError(err);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const [sessionRes, healthRes] = await Promise.all([getSession(), getHealth()]);
      if (!mountedRef.current) return;
      setSession(sessionRes);
      setHealth(healthRes);
      setBackendConnected(true);
    } catch (err) {
      if (err.isNetworkError && mountedRef.current) {
        setBackendConnected(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    poll();
    const timer = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      clearInterval(timer);
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [poll]);

  return {
    backendConnected,
    health,
    devices,
    history,
    session,
    error,
    lastSyncUtc,
    refreshSession,
    refreshAll: poll,
  };
}
