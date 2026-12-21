import { useEffect, useState } from 'react';
import { MetricCard } from '../components/MetricCard';
import { Panel } from '../components/Panel';
import { PlotlyChart } from '../components/PlotlyChart';
import { StateBanner } from '../components/StateBanner';
import { getValidation } from '../services/api';
import styles from './ExperimentalValidationPage.module.css';

const fmt = value => value == null ? '—' : value.toFixed(2);
const signed = value => (value > 0 ? '+' : '') + fmt(value);

export function ExperimentalValidationPage({ simulation }) {
  const { runId, error, lastSyncUtc } = simulation;
  const [report, setReport] = useState(null);
  useEffect(() => {
    if (!runId || error) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    getValidation(runId, signal)
      .then(data => { if (!signal.aborted) setReport(data); })
      .catch(() => { if (!signal.aborted) setReport({ state: 'offline' }); });
    return () => controller.abort();
  }, [runId, error, lastSyncUtc]);

  if (error || !runId || report?.state !== 'ready' || report.simulation_run_id !== runId) {
    const reason = error || !runId ? 'Simulation unavailable' :
      report?.state === 'ready' ? 'Simulation changed' : report?.state ?? 'Checking results';
    return <StateBanner variant="info" title="Experimental Validation Unavailable"
      message={`${reason}. Results require a matching simulation and measurement file. Run python -m simulation.validate after updating either file.`} />;
  }

  const { metrics, locations, valid_rows, raw_rows, excluded, frequency_mhz } = report;
  const names = locations.map(row => row.position_id);
  const series = key => locations.map(row => row[key]);
  const axis = { tickangle: -25, automargin: true };
  return (
    <div className={styles.page}>
      <StateBanner variant="info" title={`Preliminary validation · ${locations.length} locations · ${frequency_mhz} MHz`}
        message="Repeated samples at a few fixed locations cannot verify whole-home coverage. Device RSSI, antenna orientation and approximate building materials may affect agreement. No calibration was applied." />
      <div className={styles.kpiGrid}>
        <MetricCard label="Mean absolute error" value={fmt(metrics.mae_db)} subtext="MAE · dB per location" />
        <MetricCard label="Root mean square error" value={fmt(metrics.rmse_db)} subtext="RMSE · dB across locations" />
        <MetricCard label="Mean bias" value={signed(metrics.mean_bias_db)} subtext="dB · positive means overprediction" />
        <MetricCard label="Matched samples" value={`${valid_rows} / ${raw_rows}`}
          subtext={Object.entries(excluded).map(([key, n]) => n + ' ' + key.replaceAll('_', ' ')).join(' · ') || 'All rows matched'} />
      </div>
      <div className={styles.grid}>
        <Panel title="Received power" subtitle="Measured mean ± one sample standard deviation">
          <PlotlyChart style={{ height: 290 }} layout={{ xaxis: axis, yaxis: { title: { text: 'Power (dBm)' } }, legend: { orientation: 'h', y: 1.2 } }}
            data={[
              { x: names, y: series('mean_rssi_dbm'), name: 'Measured', mode: 'markers', marker: { size: 9, color: '#46c5ee' },
                error_y: { type: 'data', array: series('sample_std_db'), visible: true } },
              { x: names, y: series('predicted_rx_power_dbm'), name: 'Simulated', mode: 'markers', marker: { size: 9, symbol: 'diamond', color: '#ffb454' } },
            ]} />
        </Panel>
        <Panel title="Signed prediction error" subtitle="Simulated power minus measured mean RSSI">
          <PlotlyChart style={{ height: 290 }} layout={{ xaxis: axis, yaxis: { title: { text: 'Error (dB)' }, rangemode: 'tozero' } }}
            data={[{ type: 'bar', x: names, y: series('error_db'), marker: { color: '#ffb454' }, name: 'Error' }]} />
        </Panel>
      </div>
      <Panel title="Location statistics" subtitle="Each location contributes equally to the summary metrics. Power in dBm, standard deviation and error in dB.">
        <div className={styles.scroll}>
          <table><thead><tr>{['Location', 'Samples', 'Mean', 'Min', 'Max', 'Std dev', 'Simulated', 'Error'].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{locations.map(row => <tr key={row.position_id}>
              <td>{row.position_id}</td><td>{row.sample_count}</td>
              <td>{fmt(row.mean_rssi_dbm)}</td><td>{fmt(row.min_rssi_dbm)}</td><td>{fmt(row.max_rssi_dbm)}</td>
              <td>{fmt(row.sample_std_db)}</td><td>{fmt(row.predicted_rx_power_dbm)}</td><td>{signed(row.error_db)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
