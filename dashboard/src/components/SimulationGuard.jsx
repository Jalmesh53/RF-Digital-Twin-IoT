import { StateBanner } from './StateBanner';

export function SimulationGuard({ status, loading, error, data, onRetry, children }) {
  if (error?.isNetworkError) {
    return (
      <StateBanner
        variant="error"
        title="Backend Unavailable"
        message="Cannot reach FastAPI at http://127.0.0.1:8000/api. Start the backend server to load simulation outputs."
        action={
          onRetry ? (
            <button type="button" className="btn" onClick={onRetry}>
              Retry
            </button>
          ) : null
        }
      />
    );
  }

  if (loading && !data) {
    return (
      <StateBanner
        variant="loading"
        title="Loading Simulation Data"
        message="Fetching simulation status, metadata, coverage grid, and propagation paths..."
      />
    );
  }

  const state = status?.state;
  if (state && state !== 'ready') {
    const descriptions = {
      missing: 'No simulation output files found in data/. Run simulation/simulate.py to generate predictions.',
      incomplete: 'Simulation output files are incomplete or currently being staged. Waiting for publication.',
      invalid: 'Simulation files failed backend integrity or SHA-256 checksum validation.',
      unreadable: 'Backend could not read simulation files from disk (filesystem access error).',
    };
    return (
      <StateBanner
        variant={state === 'missing' ? 'warn' : 'error'}
        title={`Simulation State: ${state}`}
        message={descriptions[state] || error?.message || 'Simulation data is unavailable.'}
        action={
          onRetry ? (
            <button type="button" className="btn" onClick={onRetry}>
              Refresh
            </button>
          ) : null
        }
      />
    );
  }

  if (error) {
    return (
      <StateBanner
        variant="error"
        title="Simulation Error"
        message={error.message}
        action={
          onRetry ? (
            <button type="button" className="btn" onClick={onRetry}>
              Retry
            </button>
          ) : null
        }
      />
    );
  }

  if (!data) {
    return (
      <StateBanner
        variant="info"
        title="No Simulation Loaded"
        message="Waiting for simulation status from backend."
      />
    );
  }

  return children;
}
