import { Menu } from 'lucide-react';
import { formatShortUtc } from '../utils/format';
import { StatusBadge } from './StatusBadge';
import styles from './TopBar.module.css';

export function TopBar({
  backendConnected,
  simulationStatus,
  simulationData,
  devices,
  lastSyncUtc,
  onToggleSidebar,
}) {
  const simState = simulationStatus?.state;
  const simBadge = !backendConnected
    ? { status: 'neutral', label: 'Sim: Unknown' }
    : simState === 'ready'
      ? { status: 'ok', label: 'Sim: Ready' }
      : simState
        ? { status: simState === 'missing' ? 'warn' : 'error', label: `Sim: ${simState}` }
        : { status: 'neutral', label: 'Sim: Checking' };

  const reachableCount = devices.filter((d) => d.reachable).length;
  const deviceBadge = !backendConnected
    ? { status: 'neutral', label: 'ESP32: Offline' }
    : devices.length === 0
      ? { status: 'neutral', label: 'ESP32: No Reports' }
      : reachableCount > 0
        ? { status: 'ok', label: `ESP32: ${reachableCount}/${devices.length} Reachable` }
        : { status: 'warn', label: `ESP32: ${devices.length} Stale` };

  const freqMhz = simulationData?.metadata?.metadata?.frequency_mhz;
  const channel = simulationData?.metadata?.metadata?.config?.channel;
  const freqLabel = freqMhz ? `${freqMhz} MHz${channel ? ` (Ch ${channel})` : ''}` : '—';

  return (
    <header className={styles.topbar}>
      <div className={styles.left}>
        <button
          type="button"
          className={styles.menuBtn}
          onClick={onToggleSidebar}
          aria-label="Toggle navigation"
        >
          <Menu size={16} />
        </button>
        <div className={styles.items}>
          <div className={styles.item}>
            <span className={styles.itemLabel}>Backend</span>
            <StatusBadge
              status={backendConnected ? 'ok' : 'error'}
              label={backendConnected ? 'Connected' : 'Unavailable'}
            />
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>Simulation</span>
            <StatusBadge status={simBadge.status} label={simBadge.label} />
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>Hardware</span>
            <StatusBadge status={deviceBadge.status} label={deviceBadge.label} />
          </div>
        </div>
      </div>

      <div className={styles.right}>
        <div className={styles.kv}>
          <span className={styles.itemLabel}>Sim Freq</span>
          <span className="mono">{freqLabel}</span>
        </div>
        <div className={styles.kv}>
          <span className={styles.itemLabel}>Last Sync</span>
          <span className="mono">{formatShortUtc(lastSyncUtc)}</span>
        </div>
      </div>
    </header>
  );
}
