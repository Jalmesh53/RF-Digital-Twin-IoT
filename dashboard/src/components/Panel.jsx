import styles from './Panel.module.css';

export function Panel({ title, subtitle, actions, children, className = '', noPadding = false }) {
  return (
    <section className={`${styles.panel} ${className}`}>
      {(title || actions) && (
        <header className={styles.header}>
          <div className={styles.titleGroup}>
            {title && <h2 className={styles.title}>{title}</h2>}
            {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </header>
      )}
      <div className={noPadding ? styles.bodyFlush : styles.body}>{children}</div>
    </section>
  );
}
