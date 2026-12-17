import { useEffect, useMemo, useState } from 'react';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { SimulationGuard } from '../components/SimulationGuard';
import { formatNumber, formatSigned } from '../utils/format';
import {
  build3DRoomTraces,
  buildPlanShapes,
  buildTxRxAnnotations,
  buildTxRxTraces,
} from '../utils/rfGeometry';
import styles from './PropagationAnalysisPage.module.css';

const MECH_COLORS = {
  direct: '#76b900',
  reflection: '#58a6ff',
  refraction: '#d29922',
  mixed: '#bc8cff',
};

function computeRayLengthM(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 2) return null;
  let total = 0;
  for (let i = 1; i < vertices.length; i++) {
    const [x0, y0, z0] = vertices[i - 1];
    const [x1, y1, z1] = vertices[i];
    total += Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  }
  return total;
}

function classifyRay(ray) {
  const ints = ray.interactions || [];
  if (ints.length === 0) return 'direct';
  const hasRefl = ints.some((i) => i === 'specular_reflection' || i === 'diffuse_reflection');
  const hasRefr = ints.some((i) => i === 'refraction');
  if (hasRefl && hasRefr) return 'mixed';
  if (hasRefl) return 'reflection';
  if (hasRefr) return 'refraction';
  return 'reflection';
}

function mechLabel(kind) {
  switch (kind) {
    case 'direct':
      return 'Direct (LOS)';
    case 'reflection':
      return 'Reflection';
    case 'refraction':
      return 'Refraction';
    case 'mixed':
      return 'Refl + Refr';
    default:
      return kind;
  }
}

export function PropagationAnalysisPage({ simulation }) {
  const { status, runId, data, loading, error, refresh } = simulation;

  const meta = data?.metadata?.metadata;
  const config = meta?.config;
  const receivers = data?.metadata?.receivers_m || [];
  const points = data?.points?.points || [];
  const allPaths = data?.paths?.paths || [];

  const [viewMode, setViewMode] = useState('3d'); // '3d' | '2d'
  const [selectedRxId, setSelectedRxId] = useState(1);
  const [topN, setTopN] = useState(5);
  const [showDirect, setShowDirect] = useState(true);
  const [showReflection, setShowReflection] = useState(true);
  const [showRefraction, setShowRefraction] = useState(true);
  const [selectedRayIdx, setSelectedRayIdx] = useState(0);

  useEffect(() => {
    setSelectedRxId(1);
    setTopN(5);
    setSelectedRayIdx(0);
  }, [runId]);

  const rxPaths = useMemo(() => {
    // Backend returns paths grouped by receiver, strongest first within each group
    return allPaths.filter((p) => p.receiver_id === selectedRxId);
  }, [allPaths, selectedRxId]);

  const filteredPaths = useMemo(() => {
    const matched = rxPaths.filter((ray) => {
      const ints = ray.interactions || [];
      if (ints.length === 0) return showDirect;
      const hasRefl = ints.some((i) => i === 'specular_reflection' || i === 'diffuse_reflection');
      const hasRefr = ints.some((i) => i === 'refraction');
      return (hasRefl && showReflection) || (hasRefr && showRefraction);
    });
    return matched.slice(0, Math.max(1, topN));
  }, [rxPaths, showDirect, showReflection, showRefraction, topN]);

  useEffect(() => {
    if (selectedRayIdx >= filteredPaths.length) {
      setSelectedRayIdx(0);
    }
  }, [filteredPaths.length, selectedRayIdx]);

  const selectedRay = filteredPaths[selectedRayIdx] || null;

  const plotSpec = useMemo(() => {
    if (!config) return null;
    const [w, h, zMax] = config.room_m;

    if (viewMode === '3d') {
      const traces = [...build3DRoomTraces(config)];

      // TX marker
      if (config.tx?.xyz_m) {
        const [tx, ty, tz] = config.tx.xyz_m;
        traces.push({
          type: 'scatter3d',
          mode: 'markers+text',
          name: `TX (${config.tx.id})`,
          x: [tx],
          y: [ty],
          z: [tz],
          text: ['TX'],
          textposition: 'top center',
          textfont: { color: '#ffd166', size: 11 },
          marker: { size: 7, color: '#ffd166', symbol: 'diamond' },
          hovertemplate: `<b>TX: ${config.tx.id}</b><br>(${tx.toFixed(3)}, ${ty.toFixed(3)}, ${tz.toFixed(3)}) m<extra></extra>`,
        });
      }

      // RX markers
      if (receivers.length > 0) {
        traces.push({
          type: 'scatter3d',
          mode: 'markers+text',
          name: 'Receivers',
          x: receivers.map((r) => r[0]),
          y: receivers.map((r) => r[1]),
          z: receivers.map((r) => r[2]),
          text: receivers.map((_, i) => `R${i + 1}`),
          textposition: 'top center',
          textfont: { color: '#e6ebf2', size: 10 },
          marker: {
            size: receivers.map((_, i) => (i + 1 === selectedRxId ? 7 : 4.5)),
            color: receivers.map((_, i) => (i + 1 === selectedRxId ? '#76b900' : '#58a6ff')),
          },
          hovertemplate: '<b>Receiver %{text}</b><br>(%{x:.3f}, %{y:.3f}, %{z:.3f}) m<extra></extra>',
        });
      }

      // Rays
      const intX = [];
      const intY = [];
      const intZ = [];
      const intText = [];

      filteredPaths.forEach((ray, idx) => {
        const kind = classifyRay(ray);
        const isSel = idx === selectedRayIdx;
        const color = isSel ? '#ffffff' : MECH_COLORS[kind];
        traces.push({
          type: 'scatter3d',
          mode: 'lines',
          name: `Path #${idx + 1} (${mechLabel(kind)})`,
          x: ray.vertices_m.map((v) => v[0]),
          y: ray.vertices_m.map((v) => v[1]),
          z: ray.vertices_m.map((v) => v[2]),
          line: {
            color,
            width: isSel ? 6 : 2.2,
          },
          opacity: isSel ? 1 : 0.38,
          hovertemplate: `<b>Path #${idx + 1}</b> (${mechLabel(kind)})<br>Gain: ${formatNumber(ray.path_gain_db, 2, 'dB')}<br>Delay: ${formatNumber(ray.delay_ns, 2, 'ns')}<br>Length: ${formatNumber(computeRayLengthM(ray.vertices_m), 3, 'm')}<extra></extra>`,
        });

        // Interaction points (vertices 1 .. n-2)
        for (let k = 0; k < ray.interactions.length; k++) {
          const v = ray.vertices_m[k + 1];
          if (v) {
            intX.push(v[0]);
            intY.push(v[1]);
            intZ.push(v[2]);
            intText.push(`Path #${idx + 1}: ${ray.interactions[k]}`);
          }
        }
      });

      if (intX.length > 0) {
        traces.push({
          type: 'scatter3d',
          mode: 'markers',
          name: 'Interactions',
          x: intX,
          y: intY,
          z: intZ,
          text: intText,
          marker: {
            size: 4,
            color: '#ff8070',
            symbol: 'circle',
          },
          hovertemplate: '%{text}<br>(%{x:.3f}, %{y:.3f}, %{z:.3f}) m<extra></extra>',
        });
      }

      const layout = {
        margin: { l: 0, r: 0, t: 0, b: 0 },
        uirevision: `prop-3d-${runId}`,
        scene: {
          bgcolor: '#0f1217',
          aspectmode: 'data',
          camera: {
            eye: { x: 1.38, y: -1.48, z: 0.92 },
            center: { x: 0, y: 0, z: -0.04 },
          },
          xaxis: { title: 'X (m)', range: [0, w], gridcolor: '#252b36', backgroundcolor: '#0f1217' },
          yaxis: { title: 'Y (m)', range: [0, h], gridcolor: '#252b36', backgroundcolor: '#0f1217' },
          zaxis: { title: 'Z (m)', range: [0, zMax], gridcolor: '#252b36', backgroundcolor: '#0f1217' },
        },
        legend: {
          orientation: 'h',
          x: 0,
          y: 1.01,
          font: { size: 10, color: '#b8c2d1' },
          bgcolor: 'rgba(19, 22, 28, 0.78)',
        },
      };

      return { traces, layout };
    }

    // 2D Top-Down Plan Projection
    const traces = [];
    const intX = [];
    const intY = [];
    const intText = [];

    filteredPaths.forEach((ray, idx) => {
      const kind = classifyRay(ray);
      const isSel = idx === selectedRayIdx;
      traces.push({
        type: 'scatter',
        mode: 'lines+markers',
        name: `Path #${idx + 1} (${mechLabel(kind)})`,
        x: ray.vertices_m.map((v) => v[0]),
        y: ray.vertices_m.map((v) => v[1]),
        line: {
          color: isSel ? '#ffffff' : MECH_COLORS[kind],
          width: isSel ? 3.5 : 1.6,
        },
        marker: { size: 4 },
        opacity: isSel ? 1 : 0.4,
        hovertemplate: `<b>Path #${idx + 1}</b><br>X: %{x:.3f} m<br>Y: %{y:.3f} m<extra></extra>`,
      });
      for (let k = 0; k < ray.interactions.length; k++) {
        const v = ray.vertices_m[k + 1];
        if (v) {
          intX.push(v[0]);
          intY.push(v[1]);
          intText.push(`Path #${idx + 1}: ${ray.interactions[k]}`);
        }
      }
    });

    if (intX.length > 0) {
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: 'Interactions',
        x: intX,
        y: intY,
        text: intText,
        marker: { size: 7, color: '#ff8070', symbol: 'diamond' },
        hovertemplate: '%{text}<br>X: %{x:.3f} m<br>Y: %{y:.3f} m<extra></extra>',
      });
    }

    traces.push(...buildTxRxTraces(config, receivers));

    const layout = {
      margin: { l: 50, r: 20, t: 24, b: 44 },
      xaxis: { title: 'X (m)', range: [0, w], constrain: 'domain', zeroline: false, gridcolor: '#252b36' },
      yaxis: {
        title: 'Y (m)',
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
        font: { size: 10, color: '#b8c2d1' },
        bgcolor: 'rgba(19, 22, 28, 0.78)',
      },
    };
    return { traces, layout };
  }, [config, viewMode, receivers, selectedRxId, filteredPaths, selectedRayIdx, runId]);

  return (
    <div className={styles.page}>
      <SimulationGuard status={status} loading={loading} error={error} data={data} onRetry={refresh}>
        {/* Controls Toolbar */}
        <div className={styles.toolbar}>
          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>View</span>
            <div className={styles.btnGroup}>
              <button
                type="button"
                className={`btn ${viewMode === '3d' ? 'btn-active' : ''}`}
                onClick={() => setViewMode('3d')}
              >
                3D Room
              </button>
              <button
                type="button"
                className={`btn ${viewMode === '2d' ? 'btn-active' : ''}`}
                onClick={() => setViewMode('2d')}
              >
                2D Plan Projection
              </button>
            </div>
          </div>

          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>Receiver</span>
            <select
              className="select mono"
              value={selectedRxId}
              onChange={(e) => {
                setSelectedRxId(Number(e.target.value));
                setSelectedRayIdx(0);
              }}
              aria-label="Select virtual receiver"
            >
              {receivers.map((r, i) => (
                <option key={i + 1} value={i + 1}>
                  R{i + 1} ({r[0].toFixed(3)}, {r[1].toFixed(3)}, {r[2].toFixed(3)} m)
                </option>
              ))}
            </select>
          </div>

          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>Strongest Paths</span>
            <input
              type="range"
              min={1}
              max={Math.max(5, rxPaths.length)}
              value={topN}
              onChange={(e) => setTopN(Number(e.target.value))}
              className={styles.slider}
              aria-label="Strongest path count"
            />
            <span className="mono">
              {filteredPaths.length} / {rxPaths.length}
            </span>
          </div>

          <div className={styles.controlGroup}>
            <span className={styles.controlLabel}>Mechanisms</span>
            <label className={styles.filterCheck}>
              <input
                type="checkbox"
                checked={showDirect}
                onChange={(e) => setShowDirect(e.target.checked)}
              />
              <span className={styles.swatch} style={{ background: MECH_COLORS.direct }} />
              Direct
            </label>
            <label className={styles.filterCheck}>
              <input
                type="checkbox"
                checked={showReflection}
                onChange={(e) => setShowReflection(e.target.checked)}
              />
              <span className={styles.swatch} style={{ background: MECH_COLORS.reflection }} />
              Reflection
            </label>
            <label className={styles.filterCheck}>
              <input
                type="checkbox"
                checked={showRefraction}
                onChange={(e) => setShowRefraction(e.target.checked)}
              />
              <span className={styles.swatch} style={{ background: MECH_COLORS.refraction }} />
              Refraction
            </label>
          </div>
        </div>

        {/* Main 3D/2D Viewport + Ray Inspector */}
        <div className={styles.workspace}>
          <Panel
            title={`Ray Trajectories — Receiver R${selectedRxId}`}
            subtitle={
              viewMode === '3d'
                ? '3D Sionna RT ray vertices (drag to orbit, scroll to zoom)'
                : '2D XY plan projection (height changes may overlap)'
            }
          >
            <div className={styles.plotBox}>
              {plotSpec && <PlotlyChart data={plotSpec.traces} layout={plotSpec.layout} />}
            </div>
          </Panel>

          <Panel
            title="Ray Inspector"
            subtitle={selectedRay ? `Path #${selectedRayIdx + 1} of ${filteredPaths.length}` : 'No paths'}
          >
            {!selectedRay ? (
              <div className={styles.emptyText}>
                No propagation paths match the current mechanism filters for Receiver R{selectedRxId}.
              </div>
            ) : (
              <div className={styles.inspector}>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>Mechanism</span>
                  <span className="mono">{mechLabel(classifyRay(selectedRay))}</span>
                </div>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>Path Gain</span>
                  <span className="mono">{formatNumber(selectedRay.path_gain_db, 3, 'dB')}</span>
                </div>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>Propagation Delay</span>
                  <span className="mono">{formatNumber(selectedRay.delay_ns, 3, 'ns')}</span>
                </div>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>Total Path Length</span>
                  <span className="mono">
                    {formatNumber(computeRayLengthM(selectedRay.vertices_m), 3, 'm')}
                  </span>
                </div>
                <div className={styles.kvRow}>
                  <span className={styles.kvKey}>Interactions</span>
                  <span className="mono">{selectedRay.interactions.length}</span>
                </div>

                <div className={styles.sectionLabel}>Ordered Path Vertices &amp; Interactions</div>
                <div className={styles.vertexList}>
                  {selectedRay.vertices_m.map((v, idx) => {
                    const isTx = idx === 0;
                    const isRx = idx === selectedRay.vertices_m.length - 1;
                    const intType =
                      !isTx && !isRx ? selectedRay.interactions[idx - 1] : null;
                    return (
                      <div key={idx} className={styles.vertexItem}>
                        <span className={styles.vertexRole}>
                          {isTx ? 'TX' : isRx ? `R${selectedRxId}` : intType}
                        </span>
                        <span className="mono">
                          ({v[0].toFixed(3)}, {v[1].toFixed(3)}, {v[2].toFixed(3)}) m
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Panel>
        </div>

        {/* Filtered Rays Table */}
        <Panel
          title={`Strongest Paths for Receiver R${selectedRxId}`}
          subtitle="Click a row to highlight its trajectory in the 3D/2D viewer"
          noPadding
        >
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Mechanism</th>
                  <th className="num">Path Gain (dB)</th>
                  <th className="num">Delay (ns)</th>
                  <th className="num">Length (m)</th>
                  <th className="num">Interactions</th>
                  <th>Sequence</th>
                </tr>
              </thead>
              <tbody>
                {filteredPaths.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      No matching rays.
                    </td>
                  </tr>
                ) : (
                  filteredPaths.map((ray, idx) => {
                    const kind = classifyRay(ray);
                    return (
                      <tr
                        key={idx}
                        className={idx === selectedRayIdx ? 'row-selected' : ''}
                        onClick={() => setSelectedRayIdx(idx)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td className="mono">#{idx + 1}</td>
                        <td>
                          <span
                            className={styles.swatch}
                            style={{ background: MECH_COLORS[kind], marginRight: 6 }}
                          />
                          {mechLabel(kind)}
                        </td>
                        <td className="num">{formatNumber(ray.path_gain_db, 3)}</td>
                        <td className="num">{formatNumber(ray.delay_ns, 3)}</td>
                        <td className="num">{formatNumber(computeRayLengthM(ray.vertices_m), 3)}</td>
                        <td className="num">{ray.interactions.length}</td>
                        <td className="mono">
                          {ray.interactions.length === 0
                            ? 'LOS'
                            : ray.interactions.join(' → ')}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        {/* Numerical Solver Comparison Table */}
        <Panel
          title="Numerical Solver Comparison (PathSolver vs. RadioMapSolver)"
          subtitle="Solver-to-solver comparison only — NOT experimental prediction error"
          noPadding
        >
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Receiver</th>
                  <th>Coordinates (X, Y, Z m)</th>
                  <th className="num">Valid Paths</th>
                  <th className="num">Point Solver (dBm)</th>
                  <th className="num">Radio Map Cell (dBm)</th>
                  <th className="num">Solver Δ (Point − Map, dB)</th>
                </tr>
              </thead>
              <tbody>
                {points.map((pt) => (
                  <tr
                    key={pt.receiver_id}
                    className={pt.receiver_id === selectedRxId ? 'row-selected' : ''}
                    onClick={() => {
                      setSelectedRxId(pt.receiver_id);
                      setSelectedRayIdx(0);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <td className="mono">R{pt.receiver_id}</td>
                    <td className="mono">
                      ({pt.xyz_m[0].toFixed(3)}, {pt.xyz_m[1].toFixed(3)}, {pt.xyz_m[2].toFixed(3)})
                    </td>
                    <td className="num">{pt.paths}</td>
                    <td className="num">{formatNumber(pt.point_dbm, 3)}</td>
                    <td className="num">{formatNumber(pt.map_dbm, 3)}</td>
                    <td className="num">{formatSigned(pt.delta_db, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </SimulationGuard>
    </div>
  );
}
