import { MetricCard } from '../components/MetricCard';
import { Panel } from '../components/Panel';
import { StateBanner } from '../components/StateBanner';
import { StatusBadge } from '../components/StatusBadge';
import styles from './ExperimentalValidationPage.module.css';

export function ExperimentalValidationPage({ simulation }) {
  const { status } = simulation;
  const validationMetrics = status?.validation_metrics ?? null;

  return (
    <div className={styles.page}>
      <StateBanner
        variant="info"
        title="Experimental Validation Unavailable — Module 5B Deferred"
        message={`Backend reports validation_metrics: ${String(validationMetrics)}. Experimental validation requires physical ESP32-CAM measurements paired with simulated predictions at surveyed coordinates. PointSolver vs. RadioMapSolver deltas are numerical solver comparisons and are not used as experimental accuracy metrics.`}
      />

      {/* Reserved KPI Summary */}
      <div className={styles.kpiGrid}>
        <MetricCard
          label="Mean Absolute Error (MAE)"
          value="—"
          subtext="Pending Module 5B paired dataset"
        />
        <MetricCard
          label="Root Mean Square Error (RMSE)"
          value="—"
          subtext="Pending Module 5B paired dataset"
        />
        <MetricCard
          label="Paired Positions"
          value="0"
          subtext="No physical ESP32 measurements"
        />
        <MetricCard
          label="Dead-Zone Agreement"
          value="—"
          subtext="Requires shared dBm threshold"
        />
      </div>

      {/* Reserved Sections */}
      <div className={styles.grid}>
        <Panel
          title="Measured vs. Predicted Received Power"
          subtitle="Reserved for Module 5B"
          actions={<StatusBadge status="neutral" label="Awaiting Physical Data" />}
        >
          <div className={styles.placeholderBox}>
            Scatter and parity plot comparing mean measured ESP32 RSSI (dBm) against Sionna RT predicted received power (dBm) per surveyed coordinate.
          </div>
        </Panel>

        <Panel
          title="Measured & Predicted Coverage Comparison"
          subtitle="Reserved for Module 5B"
          actions={<StatusBadge status="neutral" label="Awaiting Physical Data" />}
        >
          <div className={styles.placeholderBox}>
            Spatial dead-zone classification comparison between measured ESP32-CAM locations and the simulated radio map under identical dBm thresholds.
          </div>
        </Panel>

        <Panel
          title="Position-Wise Prediction Errors"
          subtitle="Reserved for Module 5B"
          actions={<StatusBadge status="neutral" label="Awaiting Physical Data" />}
        >
          <div className={styles.placeholderBox}>
            Signed error (measured minus predicted, dB), sample count, orientation, and height breakdown for each surveyed position_id.
          </div>
        </Panel>

        <Panel
          title="Calibration & Held-Out Validation Results"
          subtitle="Reserved for Module 5B"
          actions={<StatusBadge status="neutral" label="Awaiting Physical Data" />}
        >
          <div className={styles.placeholderBox}>
            Material parameter calibration notes and held-out validation MAE / RMSE after physical room survey and AP characterization.
          </div>
        </Panel>
      </div>
    </div>
  );
}
