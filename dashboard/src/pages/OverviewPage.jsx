import { useMemo } from 'react';
import { MetricCard } from '../components/MetricCard';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { SimulationGuard } from '../components/SimulationGuard';
import { StatusBadge } from '../components/StatusBadge';
import { formatInteger, formatNumber, formatUtcTimestamp } from '../utils/format';
import {
  buildCoverageMatrix,
  buildPlanShapes,
  buildTxRxAnnotations,
  buildTxRxTraces,
} from '../utils/rfGeometry';
import styles from './OverviewPage.module.css';

export function OverviewPage({
  simulation,
  telemetry,
  onNavigate,
}) {
  const { status, data, loading, error, refresh } = simulation;
  const { backendConnected, devices, session } = telemetry;

  const meta = data?.metadata?.metadata;
  const config = meta?.config;
  const results = meta?.results;
  const coverage = data?.coverage;
  const paths = data?.paths;
  const receivers = data?.metadata?.receivers_m || [];

  const totalCells = results?.grid_yx ? results.grid_yx[0] * results.grid_yx[1] : null;
  const weakPct =
    results && results.valid > 0 ? (100 * results.weak) / results.valid : null;

  const reachableDevices = devices.filter((d) => d.reachable).length;
  const totalPaths = paths?.paths?.length ?? null;

  const previewPlot = useMemo(() => {
    if (!coverage || !config) return null;
    const [w, h] = config.room_m;
    const { x, y, z } = buildCoverageMatrix(coverage, 'predicted_rx_power_dbm');
    const heatmap = {
      type: 'heatmap',
      x,
      y,
      z,
      zsmooth: false,
      colorscale: 'Viridis',
      hoverongaps: false,
      colorbar: {
        title: { text: 'dBm', side: 'right', font: { size: 11, color: '#a2adbe' } },
        thickness: 12,
        len: 0.9,
        tickfont: { size: 10, color: '#a2adbe' },
      },
      hovertemplate: 'X: %{x:.3f} m<br>Y: %{y:.3f} m<br>Rx: %{z:.2f} dBm<extra></extra>',
    };
    const traces = [heatmap, ...buildTxRxTraces(config, receivers)];
    const layout = {
      margin: { l: 50, r: 16, t: 24, b: 42 },
      xaxis: {
        title: { text: 'X (m)', font: { size: 11 } },
        range: [0, w],
        constrain: 'domain',
        zeroline: false,
        gridcolor: '#252b36',
      },
      yaxis: {
        title: { text: 'Y (m)', font: { size: 11 } },
        range: [0, h],
        scaleanchor: 'x',
        scaleratio: 1,
        constrain: 'domain',
        autorange: false,
        zeroline: false,
        gridcolor: '#252b36',
      },
      shapes: buildPlanShapes(config),
      annotations: buildTxRxAnnotations(config, receivers),
      legend: {
        orientation: 'h',
        x: 0,
        y: 1.09,
        font: { size: 11, color: '#b8c2d1' },
        bgcolor: 'rgba(0,0,0,0)',
      },
    };
    return { traces, layout };
  }, [coverage, config, receivers]);

  return (
    <div className={styles.page}>
      {/* Distinct System States Strip */}
      <div className={styles.stateStrip}>
        <div className={styles.stateCard}>
          <div className={styles.stateHeader}>
            <span className={styles.stateTitle}>RF Simulation (Sionna RT)</span>
            <StatusBadge
              status={
                status?.state === 'ready'
                  ? 'ok'
                  : status?.state === 'missing'
                    ? 'warn'
                    : 'error'
              }
              label={status?.state ? status.state.toUpperCase() : 'CHECKING'}
            />
          </div>
          <div className={styles.stateMeta}>
            <span>Run ID: </span>
            <span className="mono">{status?.simulation_run_id ? status.simulation_run_id.slice(0, 12) + '…' : '—'}</span>
          </div>
        </div>

        <div className={styles.stateCard}>
          <div className={styles.stateHeader}>
            <span className={styles.stateTitle}>Physical Hardware (ESP32)</span>
            <StatusBadge
              status={
                !backendConnected
                  ? 'error'
                  : reachableDevices > 0
                    ? 'ok'
                    : devices.length > 0
                      ? 'warn'
                      : 'neutral'
              }
              label={
                !backendConnected
                  ? 'BACKEND OFFLINE'
                  : reachableDevices > 0
                    ? `${reachableDevices} REACHABLE`
                    : devices.length > 0
                      ? `${devices.length} STALE`
                      : 'NO REPORTS'
              }
            />
          </div>
          <div className={styles.stateMeta}>
            Recording:{' '}
            <span className="mono">
              {session?.session_id ? `ACTIVE (${session.session_id.slice(0, 8)}…)` : 'INACTIVE'}
            </span>
          </div>
        </div>

        <div className={styles.stateCard}>
          <div className={styles.stateHeader}>
            <span className={styles.stateTitle}>Experimental Validation</span>
            <StatusBadge status="neutral" label="PENDING MODULE 5" />
          </div>
          <div className={styles.stateMeta}>
            Status: <span className="mono">Awaiting physical measurements</span>
          </div>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className={styles.kpiGrid}>
        <MetricCard
          label="Sim Frequency"
          value={meta ? `${meta.frequency_mhz} MHz` : '—'}
          subtext={config ? `Channel ${config.channel} · 2.4 GHz` : undefined}
          accent
        />
        <MetricCard
          label="TX Power"
          value={config ? formatNumber(config.tx?.power_dbm, 1, 'dBm') : '—'}
          subtext={config ? `${config.tx?.id} (${config.tx?.pattern}, ${config.tx?.polarization})` : undefined}
        />
        <MetricCard
          label="Valid Coverage Cells"
          value={results ? `${formatInteger(results.valid)} / ${formatInteger(totalCells)}` : '—'}
          subtext={results ? `${formatInteger(results.masked)} masked (obstructed)` : undefined}
        />
        <MetricCard
          label="Weak Coverage"
          value={formatNumber(weakPct, 2, '%')}
          subtext={
            config && results
              ? `${results.weak} / ${results.valid} valid cells < ${config.weak_dbm} dBm`
              : undefined
          }
        />
        <MetricCard
          label="Predicted Rx Range"
          value={
            results?.range_dbm
              ? `${results.range_dbm[0].toFixed(2)} .. ${results.range_dbm[1].toFixed(2)}`
              : '—'
          }
          subtext="dBm (min .. max valid cell)"
        />
        <MetricCard
          label="Simulation Runtime"
          value={meta ? formatNumber(meta.runtime_s, 2, 's') : '—'}
          subtext={meta ? `${meta.variant}` : undefined}
        />
        <MetricCard
          label="Virtual Receivers"
          value={data ? formatInteger(receivers.length) : '—'}
          subtext={config ? `Height z = ${config.rx_height_m} m` : undefined}
        />
        <MetricCard
          label="Computed Ray Paths"
          value={formatInteger(totalPaths)}
          subtext={config ? `Max depth ${config.max_depth}` : undefined}
        />
        <MetricCard
          label="Connected Physical Devices"
          value={backendConnected ? `${reachableDevices} / ${devices.length}` : '—'}
          subtext={backendConnected ? 'Reachable within 5s timeout' : 'Backend unavailable'}
        />
        <MetricCard
          label="Measurement Recording"
          value={session?.session_id ? 'ACTIVE' : 'INACTIVE'}
          subtext={
            session?.position
              ? `Pos: ${session.position.position_id}`
              : session?.session_id
                ? 'No position assigned'
                : 'Start session on Measurements page'
          }
        />
      </div>

      {/* Coverage Preview + Summary */}
      <SimulationGuard status={status} loading={loading} error={error} data={data} onRetry={refresh}>
        <div className={styles.mainGrid}>
          <Panel
            title="RF Coverage Preview"
            subtitle={
              config
                ? `${config.scene} · ${config.room_m[0]}×${config.room_m[1]}×${config.room_m[2]} m · z = ${config.rx_height_m} m`
                : undefined
            }
            actions={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate('coverage')}
              >
                Open Full Coverage Map
              </button>
            }
          >
            <div className={styles.chartBox}>
              {previewPlot && (
                <PlotlyChart data={previewPlot.traces} layout={previewPlot.layout} />
              )}
            </div>
          </Panel>

          <Panel title="Simulation Run Summary" subtitle="Authoritative backend manifest">
            <div className={styles.summaryList}>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Run ID</span>
                <span className="mono">{meta?.simulation_run_id}</span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Started (UTC)</span>
                <span className="mono">{formatUtcTimestamp(meta?.started_utc)}</span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Scene</span>
                <span>{config?.scene}</span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Grid Resolution</span>
                <span className="mono">
                  {results?.grid_yx?.[1]} × {results?.grid_yx?.[0]} ({config?.cell_m} m step)
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Material Model</span>
                <span>{meta?.material_model}</span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Solver Variant</span>
                <span className="mono">{meta?.variant}</span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Sampling Δ (p95)</span>
                <span className="mono">
                  {formatNumber(results?.sampling_change?.p95_db, 3, 'dB')}
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Fixed-Seed Repeat Δ (max)</span>
                <span className="mono">
                  {formatNumber(results?.fixed_seed_change?.max_db, 6, 'dB')}
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Observed GPU Memory Peak</span>
                <span className="mono">
                  {meta?.gpu_used_mib?.peak !== null && meta?.gpu_used_mib?.peak !== undefined
                    ? `${meta.gpu_used_mib.peak} MiB`
                    : '—'}
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryKey}>Experimental Validation</span>
                <span>Awaiting physical measurements</span>
              </div>
            </div>
          </Panel>
        </div>
      </SimulationGuard>
    </div>
  );
}
