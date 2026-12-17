import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSimulationCoverage,
  getSimulationMetadata,
  getSimulationPaths,
  getSimulationPoints,
  getSimulationStatus,
} from '../services/api';

const POLL_INTERVAL_MS = 5000;

export function useSimulationData() {
  const [status, setStatus] = useState(null); // { state, simulation_run_id, validation_metrics, source }
  const [data, setData] = useState(null); // { metadata, coverage, points, paths }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastSyncUtc, setLastSyncUtc] = useState(null);

  const cacheRef = useRef(new Map());
  const activeRunIdRef = useRef(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef(null);

  const poll = useCallback(async () => {
    if (inFlightRef.current || !mountedRef.current) return;
    inFlightRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const statusRes = await getSimulationStatus(controller.signal);
      if (!mountedRef.current) return;

      setStatus(statusRes);
      setLastSyncUtc(new Date().toISOString());

      if (statusRes.state !== 'ready' || !statusRes.simulation_run_id) {
        activeRunIdRef.current = null;
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }

      const runId = statusRes.simulation_run_id;

      // Already active and loaded
      if (activeRunIdRef.current === runId && cacheRef.current.has(runId)) {
        setError(null);
        setLoading(false);
        return;
      }

      // Present in cache from earlier
      if (cacheRef.current.has(runId)) {
        activeRunIdRef.current = runId;
        setData(cacheRef.current.get(runId));
        setError(null);
        setLoading(false);
        return;
      }

      // Fetch all four resources pinned to runId
      setLoading(true);
      const [metadata, coverage, points, paths] = await Promise.all([
        getSimulationMetadata(runId, controller.signal),
        getSimulationCoverage(runId, controller.signal),
        getSimulationPoints(runId, controller.signal),
        getSimulationPaths(runId, controller.signal),
      ]);

      if (!mountedRef.current) return;

      // Verify run ID consistency across all responses
      if (
        metadata.simulation_run_id !== runId ||
        coverage.simulation_run_id !== runId ||
        points.simulation_run_id !== runId ||
        paths.simulation_run_id !== runId
      ) {
        throw Object.assign(new Error('Run ID mismatch across simulation endpoints'), { status: 409 });
      }

      // Reuse the solver's cut wall panels in every plan and 3D view.
      if (metadata.metadata.config.rooms) {
        metadata.metadata.config.wallPanels = metadata.walls_m;
      }
      const bundle = { metadata, coverage, points, paths };
      cacheRef.current.set(runId, bundle);
      activeRunIdRef.current = runId;
      setData(bundle);
      setError(null);
      setLastSyncUtc(new Date().toISOString());
    } catch (err) {
      if (err.name === 'AbortError' || !mountedRef.current) return;

      if (err.status === 409) {
        // Run changed mid-fetch: discard mixed state and immediately retry status
        activeRunIdRef.current = null;
        setData(null);
        inFlightRef.current = false;
        poll();
        return;
      }

      if (err.isNetworkError) {
        setError(err);
      } else {
        // 404 / 503 / 422
        activeRunIdRef.current = null;
        setData(null);
        setError(err);
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
      inFlightRef.current = false;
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
    status,
    runId: status?.state === 'ready' ? status.simulation_run_id : null,
    data,
    loading,
    error,
    lastSyncUtc,
    refresh: poll,
  };
}
