import styles from './StatusBadge.module.css';

/**
 * status: 'ok' | 'warn' | 'error' | 'info' | 'neutral'
 */
export function StatusBadge({ status = 'neutral', label, mono = false }) {
  return (
    <span className={`${styles.badge} ${styles[status] || styles.neutral} ${mono ? 'mono' : ''}`}>
      <span className={styles.dot} />
      <span>{label}</span>
    </span>
  );
}
