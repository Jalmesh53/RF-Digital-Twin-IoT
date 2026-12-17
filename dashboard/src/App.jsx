import { useEffect, useState } from 'react';
import { NAV_ITEMS, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useSimulationData } from './hooks/useSimulationData';
import { useTelemetryData } from './hooks/useTelemetryData';
import { ConfigurationPage } from './pages/ConfigurationPage';
import { ExperimentalValidationPage } from './pages/ExperimentalValidationPage';
import { LiveTelemetryPage } from './pages/LiveTelemetryPage';
import { MeasurementsPage } from './pages/MeasurementsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PropagationAnalysisPage } from './pages/PropagationAnalysisPage';
import { RFCoveragePage } from './pages/RFCoveragePage';
import styles from './App.module.css';

const VALID_PAGES = new Set(NAV_ITEMS.map((item) => item.id));

function readPageFromHash() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return VALID_PAGES.has(hash) ? hash : 'overview';
}

export default function App() {
  const [activePage, setActivePage] = useState(readPageFromHash);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const simulation = useSimulationData();
  const telemetry = useTelemetryData();

  useEffect(() => {
    const onHashChange = () => setActivePage(readPageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleNavigate = (pageId) => {
    if (!VALID_PAGES.has(pageId)) return;
    setActivePage(pageId);
    window.location.hash = `#/${pageId}`;
  };

  const currentNav = NAV_ITEMS.find((i) => i.id === activePage) || NAV_ITEMS[0];
  const lastSyncUtc = telemetry.lastSyncUtc || simulation.lastSyncUtc;

  return (
    <div className={styles.shell}>
      <Sidebar
        activePage={activePage}
        onSelectPage={handleNavigate}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <div className={styles.main}>
        <TopBar
          backendConnected={telemetry.backendConnected}
          simulationStatus={simulation.status}
          simulationData={simulation.data}
          devices={telemetry.devices}
          lastSyncUtc={lastSyncUtc}
          onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        />

        <main className={styles.content}>
          <div className={styles.pageHeader}>
            <h1 className={styles.pageTitle}>{currentNav.label}</h1>
            {simulation.runId && (
              <span className={`${styles.runTag} mono`}>
                run_id: {simulation.runId}
              </span>
            )}
          </div>

          {activePage === 'overview' && (
            <OverviewPage
              simulation={simulation}
              telemetry={telemetry}
              onNavigate={handleNavigate}
            />
          )}
          {activePage === 'coverage' && <RFCoveragePage simulation={simulation} />}
          {activePage === 'propagation' && <PropagationAnalysisPage simulation={simulation} />}
          {activePage === 'telemetry' && <LiveTelemetryPage telemetry={telemetry} />}
          {activePage === 'measurements' && (
            <MeasurementsPage simulation={simulation} telemetry={telemetry} />
          )}
          {activePage === 'validation' && <ExperimentalValidationPage simulation={simulation} />}
          {activePage === 'configuration' && <ConfigurationPage simulation={simulation} />}
        </main>
      </div>
    </div>
  );
}
