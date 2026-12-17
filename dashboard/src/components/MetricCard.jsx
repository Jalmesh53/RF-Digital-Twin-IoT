import styles from './MetricCard.module.css';

export function MetricCard({ label, value, subtext, accent = false }) {
  return (
    <div className={`${styles.card} ${accent ? styles.accent : ''}`}>
      <div className={styles.label}>{label}</div>
      <div className={`${styles.value} mono`}>{value}</div>
      {subtext ? <div className={styles.subtext}>{subtext}</div> : null}
    </div>
  );
}
