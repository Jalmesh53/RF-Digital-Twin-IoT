import { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { SimulationGuard } from '../components/SimulationGuard';
import { StateBanner } from '../components/StateBanner';
import { StatusBadge } from '../components/StatusBadge';
import { downloadSimulationCsv } from '../services/api';
import { formatNumber } from '../utils/format';
import {
  buildCoverageMatrix,
  buildPlanShapes,
  buildTxRxAnnotations,
  buildTxRxTraces,
} from '../utils/rfGeometry';
import styles from './RFCoveragePage.module.css';

const METRICS = {
  predicted_rx_power_dbm: {
    label: 'Predicted Rx Power',
    unit: 'dBm',
    colorscale: 'Viridis',
  },
  path_gain_db: {
    label: 'Path Gain',
    unit: 'dB',
    colorscale: 'Viridis',
  },
  path_loss_db: {
    label: 'Path Loss',
    unit: 'dB',
    colorscale: 'Cividis',
  },
};

export function RFCoveragePage({ simulation }) {
  const { status, runId, data, loading, error, refresh } = simulation;

  const meta = data?.metadata?.metadata;
  const config = meta?.config;
  const coverage = data?.coverage;
  const receivers = data?.metadata?.receivers_m || [];

  const [metric, setMetric] = useState('predicted_rx_power_dbm');
  const [vizThreshold, setVizThreshold] = useState(-60);
  const [showWeakOverlay, setShowWeakOverlay] = useState(true);
  const [dragMode, setDragMode] = useState('pan');
  const [viewRev, setViewRev] = useState(0);
  const [selectedCell, setSelectedCell] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [exporting, setExporting] = useState(false);

  // Sync default visualization threshold when simulation config loads
  useEffect(() => {
    if (config?.weak_dbm !== undefined && config?.weak_dbm !== null) {
      setVizThreshold(config.weak_dbm);
    }
    setSelectedCell(null);
  }, [runId, config?.weak_dbm]);

  const cellLookup = useMemo(() => {
    const map = new Map();
    if (!coverage?.cells) return map;
    for (const cell of coverage.cells) {
      map.set(`${cell.x_m.toFixed(4)},${cell.y_m.toFixed(4)}`, cell);
    }
    return map;
  }, [coverage]);

  const vizWeakCells = useMemo(() => {
    if (!coverage?.cells) return [];
    return coverage.cells.filter(
      (c) => c.predicted_rx_power_dbm !== null && c.predicted_rx_power_dbm < vizThreshold
    );
  }, [coverage, vizThreshold]);

  const plotSpec = useMemo(() => {
    if (!coverage || !config) return null;
    const [w, h] = config.room_m;
    const metricInfo = METRICS[metric];
    const { x, y, z } = buildCoverageMatrix(coverage, metric);

    const traces = [
      {
        type: 'heatmap',
        name: metricInfo.label,
        x,
        y,
        z,
        zsmooth: false,
        hoverongaps: false,
        colorscale: metricInfo.colorscale,
        colorbar: {
          title: { text: metricInfo.unit, side: 'right', font: { size: 11, color: '#a2adbe' } },
          thickness: 14,
          len: 0.92,
          tickfont: { size: 10, color: '#a2adbe' },
        },
        hovertemplate: `X: %{x:.3f} m<br>Y: %{y:.3f} m<br>${metricInfo.label}: %{z:.2f} ${metricInfo.unit}<extra></extra>`,
      },
    ];

    if (showWeakOverlay && vizWeakCells.length > 0) {
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: `Below ${vizThreshold} dBm (${vizWeakCells.length})`,
        x: vizWeakCells.map((c) => c.x_m),
        y: vizWeakCells.map((c) => c.y_m),
        marker: {
          symbol: 'x',
          size: 6,
          color: '#ff6b6b',
          line: { width: 1, color: '#ff6b6b' },
        },
        hovertemplate:
          '<b>Weak Cell</b><br>X: %{x:.3f} m<br>Y: %{y:.3f} m<extra></extra>',
      });
    }

    traces.push(...buildTxRxTraces(config, receivers));

    const shapes = buildPlanShapes(config);
    if (selectedCell) {
      const half = config.cell_m / 2;
      shapes.push({
        type: 'rect',
        x0: selectedCell.x_m - half,
        y0: selectedCell.y_m - half,
        x1: selectedCell.x_m + half,
        y1: selectedCell.y_m + half,
        line: { color: '#76b900', width: 2 },
        fillcolor: 'rgba(118, 185, 0, 0.10)',
        layer: 'above',
      });
    }

    const layout = {
      dragmode: dragMode,
      uirevision: `cov-${runId}-${viewRev}`,
      margin: { l: 54, r: 24, t: 28, b: 46 },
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
      shapes,
      annotations: buildTxRxAnnotations(config, receivers),
      legend: {
        orientation: 'h',
        x: 0,
        y: 1.07,
        font: { size: 11, color: '#b8c2d1' },
        bgcolor: 'rgba(0,0,0,0)',
      },
    };

    return { traces, layout };
  }, [coverage, config, metric, showWeakOverlay, vizWeakCells, vizThreshold, receivers, selectedCell, dragMode, runId, viewRev]);

  const handlePlotClick = (evt) => {
    const pt = evt?.points?.[0];
    if (!pt || pt.x === undefined || pt.y === undefined || !config || !coverage?.grid_yx) return;
    const step = config.cell_m;
    const [ny, nx] = coverage.grid_yx;
    const col = Math.min(nx - 1, Math.max(0, Math.floor(pt.x / step)));
    const row = Math.min(ny - 1, Math.max(0, Math.floor(pt.y / step)));
    const cx = (col + 0.5) * step;
    const cy = (row + 0.5) * step;
    const found =
      cellLookup.get(`${cx.toFixed(4)},${cy.toFixed(4)}`) ||
      cellLookup.get(`${Number(pt.x).toFixed(4)},${Number(pt.y).toFixed(4)}`);
    if (found) {
      setSelectedCell(found);
    }
  };

  const handleExport = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await downloadSimulationCsv(runId);
    } catch (err) {
      setExportError(err.message);
      if (err.status === 409) refresh();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={styles.page}>
      <SimulationGuard status={status} loading={loading} error={error} data={data} onRetry={refresh}>
        {exportError && (
          <StateBanner variant="error" title="CSV Export Failed" message={exportError} />
        )}

        {/* Controls Toolbar */}
        <div className={styles.toolbar}>
          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>Metric</span>
            <div className={styles.btnGroup}>
              {Object.entries(METRICS).map(([key, info]) => (
                <button
                  key={key}
                  type="button"
                  className={`btn ${metric === key ? 'btn-active' : ''}`}
                  onClick={() => setMetric(key)}
                >
                  {info.label} ({info.unit})
                </button>
              ))}
            </div>
          </div>

          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>Viz Weak Threshold</span>
            <input
              type="range"
              min={-90}
              max={-20}
              step={1}
              value={vizThreshold}
              onChange={(e) => setVizThreshold(Number(e.target.value))}
              className={styles.slider}
              aria-label="Visualization weak signal threshold"
            />
            <input
              type="number"
              min={-120}
              max={0}
              step={1}
              value={vizThreshold}
              onChange={(e) => setVizThreshold(Number(e.target.value))}
              className={`input mono ${styles.numInput}`}
              aria-label="Visualization weak signal threshold dBm"
            />
            <span className="mono">dBm</span>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={showWeakOverlay}
                onChange={(e) => setShowWeakOverlay(e.target.checked)}
              />
              Highlight ({vizWeakCells.length})
            </label>
            {config && vizThreshold !== config.weak_dbm && (
              <button
                type="button"
                className="btn"
                onClick={() => setVizThreshold(config.weak_dbm)}
                title={`Reset to simulation threshold (${config.weak_dbm} dBm)`}
              >
                Sim ({config.weak_dbm} dBm)
              </button>
            )}
          </div>

          <div className={styles.controlGroup}>
            <div className={styles.btnGroup}>
              <button
                type="button"
                className={`btn ${dragMode === 'pan' ? 'btn-active' : ''}`}
                onClick={() => setDragMode('pan')}
              >
                Pan
              </button>
              <button
                type="button"
                className={`btn ${dragMode === 'zoom' ? 'btn-active' : ''}`}
                onClick={() => setDragMode('zoom')}
              >
                Zoom
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setViewRev((v) => v + 1)}
                title="Reset zoom and pan"
              >
                <RotateCcw size={13} />
                Reset View
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExport}
              disabled={exporting}
            >
              <Download size={13} />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>
        </div>

        {/* Main Split: Heatmap + Cell Inspector */}
        <div className={styles.workspace}>
          <Panel
            title={`Spatial Coverage — ${METRICS[metric].label}`}
            subtitle={`Grid ${coverage?.grid_yx?.[1]}×${coverage?.grid_yx?.[0]} (${config?.cell_m} m) · z = ${config?.rx_height_m} m · Null cells shown as gaps`}
          >
            <div className={styles.mapContainer}>
              {plotSpec && (
                <PlotlyChart
                  data={plotSpec.traces}
                  layout={plotSpec.layout}
                  config={{
                    modeBarButtonsToRemove: [
                      'pan2d',
                      'zoom2d',
                      'zoomIn2d',
                      'zoomOut2d',
                      'resetScale2d',
                      'lasso2d',
                      'select2d',
                      'autoScale2d',
                      'toggleSpikelines',
                    ],
                  }}
                  onClick={handlePlotClick}
                />
              )}
            </div>
          </Panel>

          <Panel title="Cell Inspector" subtitle="Click any grid cell on the map">
            {!selectedCell ? (
              <div className={styles.emptyInspector}>
                Click a cell on the heatmap to inspect its exact coordinates, predicted power, path gain, path loss, and availability.
              </div>
            ) : (
              <div className={styles.inspectorList}>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Availability</span>
                  <StatusBadge
                    status={selectedCell.predicted_rx_power_dbm === null ? 'warn' : 'ok'}
                    label={selectedCell.predicted_rx_power_dbm === null ? 'Unavailable (null)' : 'Available'}
                  />
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Coordinates (X, Y, Z)</span>
                  <span className="mono">
                    {selectedCell.x_m.toFixed(3)}, {selectedCell.y_m.toFixed(3)}, {selectedCell.z_m.toFixed(3)} m
                  </span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Frequency</span>
                  <span className="mono">{selectedCell.frequency_mhz} MHz</span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Predicted Rx Power</span>
                  <span className="mono">{formatNumber(selectedCell.predicted_rx_power_dbm, 3, 'dBm')}</span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Path Gain</span>
                  <span className="mono">{formatNumber(selectedCell.path_gain_db, 3, 'dB')}</span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Path Loss</span>
                  <span className="mono">{formatNumber(selectedCell.path_loss_db, 3, 'dB')}</span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Sim Weak Flag (&lt; {config?.weak_dbm} dBm)</span>
                  <span className="mono">
                    {selectedCell.weak === null ? 'null' : String(selectedCell.weak)}
                  </span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>Viz Threshold (&lt; {vizThreshold} dBm)</span>
                  <span className="mono">
                    {selectedCell.predicted_rx_power_dbm === null
                      ? 'null'
                      : String(selectedCell.predicted_rx_power_dbm < vizThreshold)}
                  </span>
                </div>
                <div className={styles.inspectorRow}>
                  <span className={styles.inspectorKey}>TX Config ID</span>
                  <span className="mono">{selectedCell.tx_config_id}</span>
                </div>
              </div>
            )}

            <div className={styles.thresholdNote}>
              <strong>Threshold note:</strong> Simulation weak cells ({meta?.results?.weak ?? 0}) use the fixed manifest threshold (
              <span className="mono">{config?.weak_dbm} dBm</span>). Adjusting the slider above changes visualization highlighting only ({vizWeakCells.length} cells).
            </div>
          </Panel>
        </div>
      </SimulationGuard>
    </div>
  );
}
