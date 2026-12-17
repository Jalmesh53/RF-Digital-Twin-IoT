import { useEffect, useMemo, useState } from 'react';
import { MetricCard } from '../components/MetricCard';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { StateBanner } from '../components/StateBanner';
import { StatusBadge } from '../components/StatusBadge';
import {
  formatBytes,
  formatDurationMs,
  formatInteger,
  formatMac,
  formatNumber,
  formatUtcTimestamp,
} from '../utils/format';
import styles from './LiveTelemetryPage.module.css';

function buildTimeSeriesSpec(samples, field, title, unit, color) {
  const valid = samples.filter((s) => s[field] !== null && s[field] !== undefined);
  return {
    data: [
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: title,
        x: valid.map((s) => s.received_utc),
        y: valid.map((s) => s[field]),
        line: { color, width: 1.8 },
        marker: { size: 4, color },
        hovertemplate: `%{x}<br>${title}: %{y:.2f} ${unit}<extra></extra>`,
      },
    ],
    layout: {
      margin: { l: 48, r: 16, t: 18, b: 36 },
      xaxis: {
        type: 'date',
        gridcolor: '#252b36',
        tickfont: { size: 10 },
      },
      yaxis: {
        title: { text: unit, font: { size: 11 } },
        gridcolor: '#252b36',
        tickfont: { size: 10 },
      },
    },
  };
}

export function LiveTelemetryPage({ telemetry }) {
  const { backendConnected, health, devices, history, error } = telemetry;
  const [selectedMac, setSelectedMac] = useState('');

  useEffect(() => {
    if (devices.length === 0) {
      setSelectedMac('');
    } else if (!selectedMac || !devices.some((d) => d.device === selectedMac)) {
      setSelectedMac(devices[0].device);
    }
  }, [devices, selectedMac]);

  const activeDevice = useMemo(
    () => devices.find((d) => d.device === selectedMac) || null,
    [devices, selectedMac]
  );

  const deviceHistory = useMemo(() => {
    if (!selectedMac) return history;
    return history.filter((s) => s.device === selectedMac);
  }, [history, selectedMac]);

  const rssiPlot = useMemo(
    () => buildTimeSeriesSpec(deviceHistory, 'rssi_dbm', 'RSSI', 'dBm', '#76b900'),
    [deviceHistory]
  );
  const rttPlot = useMemo(
    () => buildTimeSeriesSpec(deviceHistory, 'rtt_ms', 'UDP RTT', 'ms', '#58a6ff'),
    [deviceHistory]
  );
  const jitterPlot = useMemo(
    () => buildTimeSeriesSpec(deviceHistory, 'jitter_ms', 'Jitter', 'ms', '#d29922'),
    [deviceHistory]
  );
  const lossPlot = useMemo(
    () => buildTimeSeriesSpec(deviceHistory, 'loss_pct', 'Packet Loss', '%', '#f85149'),
    [deviceHistory]
  );

  return (
    <div className={styles.page}>
      {!backendConnected ? (
        <StateBanner
          variant="error"
          title="Backend Unavailable"
          message={
            error?.message ||
            'Cannot reach FastAPI at http://127.0.0.1:8000/api. Live UDP telemetry polling is paused until connection resumes.'
          }
        />
      ) : devices.length === 0 ? (
        <StateBanner
          variant="info"
          title="No Device Reports Received"
          message={`UDP collector is ${health?.running ? 'running' : 'stopped'} on port ${health?.udp_port ?? 5005}. Waiting for ESP32 telemetry packets. No synthetic data is generated.`}
        />
      ) : null}

      {/* Device Selector & Status Header */}
      <div className={styles.toolbar}>
        <div className={styles.controlGroup}>
          <span className={styles.label}>Device</span>
          <select
            className="select mono"
            value={selectedMac}
            onChange={(e) => setSelectedMac(e.target.value)}
            disabled={devices.length === 0}
            aria-label="Select ESP32 device"
          >
            {devices.length === 0 ? (
              <option value="">No devices reporting</option>
            ) : (
              devices.map((d) => (
                <option key={d.device} value={d.device}>
                  {formatMac(d.device)} ({d.device}) — {d.reachable ? 'Reachable' : 'Stale'}
                </option>
              ))
            )}
          </select>
        </div>

        {activeDevice && (
          <div className={styles.statusGroup}>
            <div className={styles.statusItem}>
              <span className={styles.label}>Reachability</span>
              <StatusBadge
                status={activeDevice.reachable ? 'ok' : 'warn'}
                label={activeDevice.reachable ? 'Device Reachable' : 'Device Stale'}
              />
            </div>
            <div className={styles.statusItem}>
              <span className={styles.label}>Last Reported Wi-Fi</span>
              <StatusBadge
                status={activeDevice.connected ? 'info' : 'error'}
                label={activeDevice.connected ? 'Connected (IPv4 Ready)' : 'Disconnected'}
              />
            </div>
            <div className={styles.statusItem}>
              <span className={styles.label}>Last Report</span>
              <span className="mono">{formatUtcTimestamp(activeDevice.received_utc)}</span>
            </div>
          </div>
        )}
      </div>

      {/* Telemetry KPI Grid */}
      <div className={styles.kpiGrid}>
        <MetricCard
          label="Device MAC"
          value={activeDevice ? formatMac(activeDevice.device) : '—'}
          subtext={activeDevice ? `Boot ID ${activeDevice.boot}` : undefined}
          accent
        />
        <MetricCard
          label="RSSI"
          value={activeDevice ? formatNumber(activeDevice.rssi_dbm, 0, 'dBm') : '—'}
          subtext={
            activeDevice?.channel
              ? `Ch ${activeDevice.channel} (${activeDevice.frequency_mhz} MHz)`
              : 'Channel —'
          }
        />
        <MetricCard
          label="UDP RTT"
          value={activeDevice ? formatNumber(activeDevice.rtt_ms, 3, 'ms') : '—'}
          subtext={activeDevice?.seq !== null && activeDevice?.seq !== undefined ? `Seq ${activeDevice.seq}` : undefined}
        />
        <MetricCard
          label="RTT Variation (Jitter)"
          value={activeDevice ? formatNumber(activeDevice.jitter_ms, 3, 'ms') : '—'}
          subtext="Mean |ΔRTT| over window"
        />
        <MetricCard
          label="Rolling Packet Loss"
          value={activeDevice ? formatNumber(activeDevice.loss_pct, 1, '%') : '—'}
          subtext={
            activeDevice
              ? `${activeDevice.lost} lost / ${activeDevice.window_count} probes`
              : undefined
          }
        />
        <MetricCard
          label="Device Uptime"
          value={activeDevice ? formatDurationMs(activeDevice.uptime_ms) : '—'}
          subtext={activeDevice ? `${formatInteger(activeDevice.uptime_ms)} ms` : undefined}
        />
        <MetricCard
          label="Free Heap Memory"
          value={activeDevice ? formatBytes(activeDevice.free_heap_bytes) : '—'}
          subtext={
            activeDevice ? `${formatInteger(activeDevice.free_heap_bytes)} bytes` : undefined
          }
        />
        <MetricCard
          label="Reconnects"
          value={activeDevice ? formatInteger(activeDevice.reconnects) : '—'}
          subtext="Cumulative Wi-Fi reconnects"
        />
        <MetricCard
          label="Local Probe Errors"
          value={activeDevice ? formatInteger(activeDevice.probe_errors) : '—'}
          subtext="Socket send/recv errors"
        />
      </div>

      {/* Time-Series Charts */}
      <div className={styles.chartsGrid}>
        <Panel title="RSSI History" subtitle="dBm vs. received_utc">
          <div className={styles.chartBox}>
            {deviceHistory.length === 0 ? (
              <div className={styles.emptyChart}>No live telemetry samples available.</div>
            ) : (
              <PlotlyChart data={rssiPlot.data} layout={rssiPlot.layout} />
            )}
          </div>
        </Panel>

        <Panel title="UDP Round-Trip Latency (RTT)" subtitle="ms vs. received_utc">
          <div className={styles.chartBox}>
            {deviceHistory.length === 0 ? (
              <div className={styles.emptyChart}>No live telemetry samples available.</div>
            ) : (
              <PlotlyChart data={rttPlot.data} layout={rttPlot.layout} />
            )}
          </div>
        </Panel>

        <Panel title="RTT Variation (Jitter)" subtitle="ms vs. received_utc">
          <div className={styles.chartBox}>
            {deviceHistory.length === 0 ? (
              <div className={styles.emptyChart}>No live telemetry samples available.</div>
            ) : (
              <PlotlyChart data={jitterPlot.data} layout={jitterPlot.layout} />
            )}
          </div>
        </Panel>

        <Panel title="Rolling Packet Loss" subtitle="% vs. received_utc">
          <div className={styles.chartBox}>
            {deviceHistory.length === 0 ? (
              <div className={styles.emptyChart}>No live telemetry samples available.</div>
            ) : (
              <PlotlyChart data={lossPlot.data} layout={lossPlot.layout} />
            )}
          </div>
        </Panel>
      </div>

      {/* Collector Health Counters */}
      <Panel title="Backend UDP Collector Health" subtitle="Authoritative counters from GET /api/health">
        <div className={styles.healthGrid}>
          {[
            ['Collector', health ? (health.running ? 'Running' : 'Stopped') : '—'],
            ['UDP Port', health?.udp_port ?? '—'],
            ['Queued', health?.queued ?? '—'],
            ['Probes Echoed', health?.probes ?? '—'],
            ['Accepted', health?.accepted ?? '—'],
            ['Saved to CSV', health?.saved ?? '—'],
            ['Invalid', health?.invalid ?? '—'],
            ['Duplicates', health?.duplicates ?? '—'],
            ['Out of Order', health?.out_of_order ?? '—'],
            ['Dropped', health?.dropped ?? '—'],
            ['Socket Errors', health?.socket_errors ?? '—'],
            ['Storage Errors', health?.storage_errors ?? '—'],
          ].map(([k, v]) => (
            <div key={k} className={styles.healthCell}>
              <span className={styles.healthKey}>{k}</span>
              <span className="mono">{v}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
