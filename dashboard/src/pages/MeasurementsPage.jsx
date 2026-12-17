import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Play, RefreshCw, Square } from 'lucide-react';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { StateBanner } from '../components/StateBanner';
import { StatusBadge } from '../components/StatusBadge';
import {
  assignPosition,
  downloadMeasurementsCsv,
  getMeasurements,
  startSession,
  stopSession,
} from '../services/api';
import { formatNumber, formatUtcTimestamp } from '../utils/format';
import { buildPlanShapes, buildTxRxAnnotations, buildTxRxTraces } from '../utils/rfGeometry';
import styles from './MeasurementsPage.module.css';

const POSITION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export function MeasurementsPage({ simulation, telemetry }) {
  const { data: simData } = simulation;
  const { backendConnected, health, devices, session, refreshSession } = telemetry;

  const config = simData?.metadata?.metadata?.config;
  const receivers = simData?.metadata?.receivers_m || [];

  const [measurements, setMeasurements] = useState([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [rowsError, setRowsError] = useState(null);
  const [deviceFilter, setDeviceFilter] = useState('');

  // Position form draft state (manual confirmation required)
  const [posId, setPosId] = useState('');
  const [posX, setPosX] = useState('');
  const [posY, setPosY] = useState('');
  const [posZ, setPosZ] = useState('');
  const [posOrientation, setPosOrientation] = useState('');

  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [exporting, setExporting] = useState(false);

  // Initialize default Z height from simulation config if empty
  useEffect(() => {
    if (posZ === '' && config?.rx_height_m !== undefined) {
      setPosZ(String(config.rx_height_m));
    }
  }, [config?.rx_height_m, posZ]);

  const fetchMeasurements = useCallback(async () => {
    if (!backendConnected) return;
    setLoadingRows(true);
    try {
      const rows = await getMeasurements(deviceFilter || undefined, 200);
      setMeasurements(rows);
      setRowsError(null);
    } catch (err) {
      setRowsError(err.message);
    } finally {
      setLoadingRows(false);
    }
  }, [backendConnected, deviceFilter]);

  useEffect(() => {
    fetchMeasurements();
  }, [fetchMeasurements]);

  const reachableCount = devices.filter((d) => d.reachable).length;
  const isRecording = Boolean(session?.session_id);

  const handleStartSession = async () => {
    setActionError(null);
    setActionBusy(true);
    try {
      await startSession();
      await refreshSession();
      await fetchMeasurements();
    } catch (err) {
      setActionError(err.message);
      await refreshSession();
    } finally {
      setActionBusy(false);
    }
  };

  const handleStopSession = async () => {
    setActionError(null);
    setActionBusy(true);
    try {
      await stopSession();
      await refreshSession();
      await fetchMeasurements();
    } catch (err) {
      setActionError(err.message);
      await refreshSession();
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssignPosition = async (e) => {
    e.preventDefault();
    setActionError(null);

    const trimmedId = posId.trim();
    if (!POSITION_ID_RE.test(trimmedId)) {
      setActionError(
        'Position ID must be 1–64 ASCII letters, digits, dots, underscores, or hyphens, starting with a letter or digit.'
      );
      return;
    }

    const x = Number(posX);
    const y = Number(posY);
    const z = Number(posZ);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      setActionError('X, Y, and Z coordinates must be finite numbers in metres.');
      return;
    }

    const payload = {
      position_id: trimmedId,
      x_m: x,
      y_m: y,
      z_m: z,
    };

    if (posOrientation.trim() !== '') {
      const ori = Number(posOrientation);
      if (!Number.isFinite(ori) || ori < 0 || ori >= 360) {
        setActionError('Orientation must be a number in [0, 360) degrees.');
        return;
      }
      payload.orientation_deg = ori;
    }

    setActionBusy(true);
    try {
      await assignPosition(payload);
      await refreshSession();
    } catch (err) {
      setActionError(err.message);
      await refreshSession();
    } finally {
      setActionBusy(false);
    }
  };

  const handleExport = async () => {
    setActionError(null);
    setExporting(true);
    try {
      await downloadMeasurementsCsv(deviceFilter || undefined);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setExporting(false);
    }
  };

  const handleFloorPlanClick = (evt) => {
    const pt = evt?.points?.[0];
    if (!pt || pt.x === undefined || pt.y === undefined) return;
    setPosX(Number(pt.x).toFixed(3));
    setPosY(Number(pt.y).toFixed(3));
  };

  const floorPlanSpec = useMemo(() => {
    const [w, h] = config?.room_m || [8, 6];
    const traces = [];

    // Clickable invisible grid so clicking anywhere on the floor plan works
    const gx = [];
    const gy = [];
    const step = config?.cell_m || 0.25;
    const indoor = config?.rooms && new Set(simData.coverage.cells
      .filter(c => c.predicted_rx_power_dbm != null).map(c => [c.x_m, c.y_m].join(',')));
    for (let x = step / 2; x < w; x += step) {
      for (let y = step / 2; y < h; y += step) {
        if (indoor && !indoor.has([x, y].join(','))) continue;
        gx.push(x);
        gy.push(y);
      }
    }
    traces.push({
      type: 'scatter',
      mode: 'markers',
      name: 'Floor Grid',
      x: gx,
      y: gy,
      marker: { size: 8, color: 'rgba(0,0,0,0)' },
      hovertemplate: 'Click to draft (%{x:.3f}, %{y:.3f}) m<extra></extra>',
      showlegend: false,
    });

    if (config) {
      traces.push(...buildTxRxTraces(config, receivers));
    }

    // Draft position marker
    const dx = Number(posX);
    const dy = Number(posY);
    if (posX !== '' && posY !== '' && Number.isFinite(dx) && Number.isFinite(dy)) {
      traces.push({
        type: 'scatter',
        mode: 'markers+text',
        name: 'Draft Coordinate',
        x: [dx],
        y: [dy],
        text: ['Draft'],
        textposition: 'bottom center',
        textfont: { color: '#76b900', size: 10 },
        marker: {
          symbol: 'cross',
          size: 11,
          color: '#76b900',
          line: { width: 2, color: '#76b900' },
        },
        hovertemplate: '<b>Draft Position</b><br>X: %{x:.3f} m<br>Y: %{y:.3f} m<extra></extra>',
      });
    }

    // Assigned session position marker
    if (session?.position) {
      traces.push({
        type: 'scatter',
        mode: 'markers+text',
        name: `Assigned (${session.position.position_id})`,
        x: [session.position.x_m],
        y: [session.position.y_m],
        text: [session.position.position_id],
        textposition: 'top center',
        textfont: { color: '#ff8070', size: 10 },
        marker: {
          symbol: 'circle-open',
          size: 13,
          color: '#ff8070',
          line: { width: 2.5, color: '#ff8070' },
        },
      });
    }

    return {
      traces,
      layout: {
        margin: { l: 44, r: 14, t: 20, b: 38 },
        xaxis: {
          title: { text: 'X (m)', font: { size: 11 } },
          range: [0, w],
          constrain: 'domain',
          gridcolor: '#252b36',
        },
        yaxis: {
          title: { text: 'Y (m)', font: { size: 11 } },
          range: [0, h],
          scaleanchor: 'x',
          scaleratio: 1,
          constrain: 'domain',
          autorange: false,
          gridcolor: '#252b36',
        },
        shapes: config ? buildPlanShapes(config) : [],
        annotations: config ? buildTxRxAnnotations(config, receivers) : [],
        legend: {
          orientation: 'h',
          x: 0,
          y: 1.09,
          font: { size: 10, color: '#a2adbe' },
          bgcolor: 'rgba(0,0,0,0)',
        },
      },
    };
  }, [config, receivers, posX, posY, session, simData]);

  return (
    <div className={styles.page}>
      {!backendConnected && (
        <StateBanner
          variant="error"
          title="Backend Unavailable"
          message="Cannot reach FastAPI at http://127.0.0.1:8000/api. Session controls and measurement queries are disabled."
        />
      )}

      {health && health.storage_errors > 0 && (
        <StateBanner
          variant="error"
          title="CSV Storage Error Detected"
          message={`Backend reported ${health.storage_errors} storage_errors while writing or reading data/measured.csv. Verify disk permissions and CSV integrity before accepting a run.`}
        />
      )}

      {isRecording && !session?.position && (
        <StateBanner
          variant="warn"
          title="Recording Without Assigned Position"
          message="Session is active, but no physical position is assigned. Incoming samples will be saved with null coordinates until you manually assign a position."
        />
      )}

      {isRecording && reachableCount === 0 && (
        <StateBanner
          variant="warn"
          title="Recording While ESP32 Device Is Unreachable"
          message="No physical ESP32 device is currently reachable. No samples will be written to data/measured.csv until a device reports."
        />
      )}

      {actionError && (
        <StateBanner variant="error" title="Session Control Error" message={actionError} />
      )}

      {/* Session & Position Controls */}
      <div className={styles.topGrid}>
        <Panel
          title="Measurement Session Control"
          subtitle="Only active sessions append rows to data/measured.csv"
          actions={
            <StatusBadge
              status={isRecording ? 'ok' : 'neutral'}
              label={isRecording ? 'RECORDING ACTIVE' : 'INACTIVE'}
            />
          }
        >
          <div className={styles.sessionBox}>
            <div className={styles.sessionInfo}>
              <div className={styles.kvRow}>
                <span className={styles.kvKey}>Session ID</span>
                <span className="mono">{session?.session_id || '—'}</span>
              </div>
              <div className={styles.kvRow}>
                <span className={styles.kvKey}>Assigned Position</span>
                <span className="mono">
                  {session?.position
                    ? `${session.position.position_id} (${session.position.x_m}, ${session.position.y_m}, ${session.position.z_m} m)`
                    : 'None'}
                </span>
              </div>
              <div className={styles.kvRow}>
                <span className={styles.kvKey}>Saved Samples (Since Backend Start)</span>
                <span className="mono">{health?.saved ?? '—'}</span>
              </div>
            </div>

            <div className={styles.sessionActions}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!backendConnected || isRecording || actionBusy}
                onClick={handleStartSession}
              >
                <Play size={13} />
                Start Recording
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!backendConnected || !isRecording || actionBusy}
                onClick={handleStopSession}
              >
                <Square size={13} />
                Stop Recording
              </button>
            </div>
          </div>

          <form className={styles.posForm} onSubmit={handleAssignPosition}>
            <div className={styles.formHeader}>
              Manual Position Assignment (applies to subsequent reports)
            </div>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span>Position ID *</span>
                <input
                  type="text"
                  className="input mono"
                  placeholder="e.g. P1_desk"
                  value={posId}
                  onChange={(e) => setPosId(e.target.value)}
                  required
                />
              </label>
              <label className={styles.field}>
                <span>X (m) *</span>
                <input
                  type="number"
                  step="any"
                  className="input mono"
                  placeholder="0.000"
                  value={posX}
                  onChange={(e) => setPosX(e.target.value)}
                  required
                />
              </label>
              <label className={styles.field}>
                <span>Y (m) *</span>
                <input
                  type="number"
                  step="any"
                  className="input mono"
                  placeholder="0.000"
                  value={posY}
                  onChange={(e) => setPosY(e.target.value)}
                  required
                />
              </label>
              <label className={styles.field}>
                <span>Z Height (m) *</span>
                <input
                  type="number"
                  step="any"
                  className="input mono"
                  placeholder="1.125"
                  value={posZ}
                  onChange={(e) => setPosZ(e.target.value)}
                  required
                />
              </label>
              <label className={styles.field}>
                <span>Orientation (deg, opt)</span>
                <input
                  type="number"
                  step="any"
                  min={0}
                  max={359.999}
                  className="input mono"
                  placeholder="0..359"
                  value={posOrientation}
                  onChange={(e) => setPosOrientation(e.target.value)}
                />
              </label>
            </div>
            <div className={styles.formFooter}>
              <span className={styles.formHint}>
                Click the floor plan to populate draft X/Y, then confirm Z height and submit.
              </span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!backendConnected || !isRecording || actionBusy}
                title={!isRecording ? 'Start a recording session first' : undefined}
              >
                Assign Position
              </button>
            </div>
          </form>
        </Panel>

        <Panel
          title="Floor Plan Coordinate Picker"
          subtitle="Click to draft X/Y coordinates (manual confirmation required)"
        >
          <div className={styles.planBox}>
            <PlotlyChart
              data={floorPlanSpec.traces}
              layout={floorPlanSpec.layout}
              onClick={handleFloorPlanClick}
            />
          </div>
        </Panel>
      </div>

      {/* Recorded Measurements Table */}
      <Panel
        title="Recorded Measurements"
        subtitle={`${measurements.length} rows shown (data/measured.csv)`}
        noPadding
        actions={
          <div className={styles.tableActions}>
            <input
              type="text"
              className={`input mono ${styles.filterInput}`}
              placeholder="Filter MAC (12 hex)"
              value={deviceFilter}
              onChange={(e) => setDeviceFilter(e.target.value.trim().toLowerCase())}
              aria-label="Filter measurements by device MAC"
            />
            <button
              type="button"
              className="btn"
              onClick={fetchMeasurements}
              disabled={!backendConnected || loadingRows}
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExport}
              disabled={!backendConnected || exporting}
            >
              <Download size={13} />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>
        }
      >
        {rowsError && (
          <div style={{ padding: 12 }}>
            <StateBanner variant="error" title="Failed to Load Measurements" message={rowsError} />
          </div>
        )}
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Received (UTC)</th>
                <th>Device</th>
                <th>Session</th>
                <th>Position ID</th>
                <th className="num">X (m)</th>
                <th className="num">Y (m)</th>
                <th className="num">Z (m)</th>
                <th className="num">Orient (°)</th>
                <th className="num">RSSI (dBm)</th>
                <th className="num">RTT (ms)</th>
                <th className="num">Jitter (ms)</th>
                <th className="num">Loss (%)</th>
              </tr>
            </thead>
            <tbody>
              {measurements.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 18 }}>
                    No recorded measurements found. Start a session with a connected ESP32 to record samples.
                  </td>
                </tr>
              ) : (
                measurements.map((row, idx) => (
                  <tr key={`${row.received_utc}-${row.device}-${row.uptime_ms}-${idx}`}>
                    <td className="mono">{formatUtcTimestamp(row.received_utc)}</td>
                    <td className="mono">{row.device}</td>
                    <td className="mono">{row.session_id ? row.session_id.slice(0, 8) + '…' : '—'}</td>
                    <td className="mono">{row.position_id || '—'}</td>
                    <td className="num">{formatNumber(row.x_m, 3)}</td>
                    <td className="num">{formatNumber(row.y_m, 3)}</td>
                    <td className="num">{formatNumber(row.z_m, 3)}</td>
                    <td className="num">{formatNumber(row.orientation_deg, 1)}</td>
                    <td className="num">{formatNumber(row.rssi_dbm, 0)}</td>
                    <td className="num">{formatNumber(row.rtt_ms, 3)}</td>
                    <td className="num">{formatNumber(row.jitter_ms, 3)}</td>
                    <td className="num">{formatNumber(row.loss_pct, 1)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
