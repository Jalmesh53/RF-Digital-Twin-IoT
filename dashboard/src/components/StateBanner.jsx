import { AlertCircle, AlertTriangle, Info, Loader2 } from 'lucide-react';
import styles from './StateBanner.module.css';

const ICONS = {
  info: Info,
  warn: AlertTriangle,
  error: AlertCircle,
  loading: Loader2,
};

/**
 * variant: 'info' | 'warn' | 'error' | 'loading'
 */
export function StateBanner({ variant = 'info', title, message, action }) {
  const Icon = ICONS[variant] || Info;
  return (
    <div className={`${styles.banner} ${styles[variant] || styles.info}`} role="status">
      <Icon
        size={16}
        className={`${styles.icon} ${variant === 'loading' ? styles.spin : ''}`}
      />
      <div className={styles.content}>
        {title && <div className={styles.title}>{title}</div>}
        {message && <div className={styles.message}>{message}</div>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
