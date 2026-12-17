import { Panel } from '../components/Panel';
import { SimulationGuard } from '../components/SimulationGuard';
import { StateBanner } from '../components/StateBanner';
import { StatusBadge } from '../components/StatusBadge';
import { formatInteger, formatNumber, formatUtcTimestamp } from '../utils/format';
import styles from './ConfigurationPage.module.css';

function KvTable({ rows }) {
  return (
    <div className={styles.kvList}>
      {rows.map(([label, value, mono = false]) => (
        <div key={label} className={styles.kvRow}>
          <span className={styles.kvKey}>{label}</span>
          <span className={`${styles.kvVal} ${mono ? 'mono' : ''}`}>{value}</span>
        </div>
      ))}
    </div>
  );
}

export function ConfigurationPage({ simulation }) {
  const { status, data, loading, error, refresh } = simulation;
  const meta = data?.metadata?.metadata;
  const config = meta?.config;
  const results = meta?.results;
  const receivers = data?.metadata?.receivers_m || [];

  return (
    <div className={styles.page}>
      <StateBanner
        variant="info"
        title="Read-Only Simulation Configuration & Metadata"
        message="This page reflects the completed simulation manifest from GET /api/simulation/metadata. Geometry, materials, and AP parameters are approximate and have not been calibrated against measured physical hardware."
      />

      <SimulationGuard status={status} loading={loading} error={error} data={data} onRetry={refresh}>
        <div className={styles.grid}>
          {/* Scene & Radio Assumptions (Provisional) */}
          <Panel
            title="Scene & Radio Parameters"
            subtitle="Provisional scene assumptions"
            actions={<StatusBadge status="warn" label="Provisional" />}
          >
            <KvTable
              rows={[
                ['Scene Name', config?.scene || '—'],
                [
                  config?.rooms ? 'Map bounds (X, Y, Z)' : 'Room Dimensions (W × L × H)',
                  config?.room_m
                    ? `${config.room_m[0]} × ${config.room_m[1]} × ${config.room_m[2]} m`
                    : '—',
                  true,
                ],
                ['Ceiling Enabled', String(config?.ceiling ?? '—'), true],
                ['TX Config ID', config?.tx?.id || '—', true],
                [
                  'TX Position (X, Y, Z)',
                  config?.tx?.xyz_m ? `(${config.tx.xyz_m.join(', ')}) m` : '—',
                  true,
                ],
                ['TX Conducted Power', formatNumber(config?.tx?.power_dbm, 1, 'dBm'), true],
                [
                  'TX Antenna / Polarization',
                  config?.tx ? `${config.tx.pattern} / ${config.tx.polarization}` : '—',
                  true,
                ],
                ['RX Array Spec', meta?.rx || '—', true],
                ['RX Plane Height', formatNumber(config?.rx_height_m, 3, 'm'), true],
                [
                  'Frequency & Channel',
                  meta ? `${meta.frequency_mhz} MHz (Channel ${config?.channel})` : '—',
                  true,
                ],
                ['Weak Signal Threshold', formatNumber(config?.weak_dbm, 1, 'dBm'), true],
              ]}
            />
          </Panel>

          {/* Solver & Propagation Settings */}
          <Panel
            title="Solver & Propagation Settings"
            subtitle="Sionna RT solver configuration"
            actions={<StatusBadge status="neutral" label="Read-Only" />}
          >
            <KvTable
              rows={[
                ['CUDA Variant', meta?.variant || '—', true],
                ['Material Model', meta?.material_model || '—'],
                [
                  'Grid Resolution',
                  config && results?.grid_yx
                    ? `${config.cell_m} m (${results.grid_yx[1]} × ${results.grid_yx[0]} cells)`
                    : '—',
                  true,
                ],
                ['Max Interaction Depth', formatInteger(config?.max_depth), true],
                [
                  'Map Samples / TX',
                  meta?.map_samples_per_tx
                    ? meta.map_samples_per_tx.map((n) => n.toLocaleString('en-US')).join(' → ')
                    : formatInteger(config?.map_samples),
                  true,
                ],
                ['Path Solver Samples', formatInteger(config?.path_samples), true],
                ['Max Paths / Source', formatInteger(config?.max_paths), true],
                ['Random Seed', formatInteger(config?.seed), true],
                ['Synthetic Array', String(meta?.synthetic_array ?? '—'), true],
                [
                  'Enabled Mechanisms',
                  meta?.options
                    ? Object.entries(meta.options)
                        .filter(([, v]) => v === true)
                        .map(([k]) => k)
                        .join(', ')
                    : '—',
                  true,
                ],
                [
                  'Disabled Mechanisms',
                  meta?.options
                    ? Object.entries(meta.options)
                        .filter(([, v]) => v === false)
                        .map(([k]) => k)
                        .join(', ') || 'None'
                    : '—',
                  true,
                ],
              ]}
            />
          </Panel>

          {/* Materials & Geometry */}
          <Panel title="Material Assignments & Geometry" subtitle="ITU-R P.2040-4 slab parameters" noPadding>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Surface Group</th>
                    <th>ITU Material Type</th>
                    <th className="num">Effective Thickness (m)</th>
                  </tr>
                </thead>
                <tbody>
                  {config?.materials &&
                    Object.entries(config.materials).map(([name, [kind, thick]]) => (
                      <tr key={name}>
                        <td className="mono">{name}</td>
                        <td className="mono">{kind}</td>
                        <td className="num">{Number(thick).toFixed(3)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className={styles.subSection}>
              <div className={styles.subLabel}>
                {config?.rooms ? 'Rooms (' + config.rooms.length + ')' : 'Partitions (' + (config?.partitions?.length ?? 0) + ')'} &amp; Obstacles ({config?.obstacles?.length ?? 0}) &amp; Virtual RX ({receivers.length})
              </div>
              <div className={styles.geomSummary}>
                {config?.rooms?.map(r => (
                  <div key={r.name} className="mono">{r.name}: {r.size_m.join(' x ')} m</div>
                ))}
                {(config?.partitions || []).map((p, i) => (
                  <div key={i} className="mono">
                    Partition @ x={p.x_m}m · door y=[{p.door_y_m.join(', ')}]m, h={p.door_height_m}m ({p.material})
                  </div>
                ))}
                {(config?.obstacles || []).map((o, i) => (
                  <div key={i} className="mono">
                    Obstacle #{i + 1}: min=({o.min_m.join(', ')})m, size=({o.size_m.join(', ')})m ({o.material})
                  </div>
                ))}
                {receivers.map((r, i) => (
                  <div key={i} className="mono">
                    Virtual R{i + 1}: ({r.join(', ')}) m
                  </div>
                ))}
              </div>
            </div>
          </Panel>

          {/* Run Metadata, Versions, GPU & Convergence */}
          <Panel
            title="Run Metadata, Runtime & Convergence"
            subtitle="Observed execution telemetry"
            actions={<StatusBadge status="ok" label="Observed" />}
          >
            <KvTable
              rows={[
                ['Simulation Run ID', meta?.simulation_run_id || '—', true],
                ['Started (UTC)', formatUtcTimestamp(meta?.started_utc), true],
                ['Total Runtime', formatNumber(meta?.runtime_s, 3, 's'), true],
                [
                  'Map Solver Calls (s)',
                  results?.map_seconds
                    ? results.map_seconds.map((s) => s.toFixed(3)).join(', ')
                    : '—',
                  true,
                ],
                ['Path Solver Time', formatNumber(results?.path_seconds, 3, 's'), true],
                [
                  'Sampling Change (Half vs Full)',
                  results?.sampling_change
                    ? `median ${results.sampling_change.median_db.toFixed(3)} dB, p95 ${results.sampling_change.p95_db.toFixed(3)} dB, max ${results.sampling_change.max_db.toFixed(3)} dB`
                    : '—',
                  true,
                ],
                [
                  'Fixed-Seed Repeat Δ',
                  results?.fixed_seed_change
                    ? `max ${results.fixed_seed_change.max_db.toFixed(6)} dB (tol ${meta?.repeat_tolerance_db} dB)`
                    : '—',
                  true,
                ],
                [
                  'GPU Memory (nvidia-smi)',
                  meta?.gpu_used_mib
                    ? `initial ${meta.gpu_used_mib.initial ?? '—'} MiB, peak ${meta.gpu_used_mib.peak ?? '—'} MiB (${meta.gpu_used_mib.samples} samples @ ${meta.gpu_used_mib.poll_ms}ms)`
                    : '—',
                  true,
                ],
                ['Python Version', meta?.python || '—', true],
                [
                  'Library Versions',
                  meta?.versions
                    ? Object.entries(meta.versions)
                        .map(([k, v]) => `${k} ${v}`)
                        .join(' · ')
                    : '—',
                  true,
                ],
              ]}
            />
          </Panel>
        </div>
      </SimulationGuard>
    </div>
  );
}
