import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FlaskConical,
  GitFork,
  LayoutDashboard,
  Map,
  Radio,
  Sliders,
} from 'lucide-react';
import styles from './Sidebar.module.css';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'coverage', label: 'RF Coverage', icon: Map },
  { id: 'propagation', label: 'Propagation Analysis', icon: GitFork },
  { id: 'telemetry', label: 'Live Telemetry', icon: Activity },
  { id: 'measurements', label: 'Measurements', icon: ClipboardList },
  { id: 'validation', label: 'Experimental Validation', icon: FlaskConical },
  { id: 'configuration', label: 'Configuration', icon: Sliders },
];

export function Sidebar({ activePage, onSelectPage, collapsed, onToggleCollapse }) {
  return (
    <aside className={`${styles.sidebar} ${collapsed ? styles.collapsed : ''}`}>
      <div className={styles.brand}>
        <div className={styles.brandIcon}>
          <Radio size={18} />
        </div>
        {!collapsed && (
          <div className={styles.brandText}>
            <div className={styles.title}>RF Digital Twin</div>
            <div className={styles.subtitle}>Indoor RF &amp; IoT Connectivity Analysis</div>
          </div>
        )}
      </div>

      <nav className={styles.nav} aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`${styles.navItem} ${isActive ? styles.active : ''}`}
              onClick={() => onSelectPage(item.id)}
              title={collapsed ? item.label : undefined}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={16} className={styles.navIcon} />
              {!collapsed && <span className={styles.navLabel}>{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.collapseBtn}
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
