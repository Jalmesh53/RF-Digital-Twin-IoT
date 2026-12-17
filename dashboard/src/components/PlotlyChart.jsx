import { useEffect, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';

export const PLOTLY_DARK_LAYOUT = {
  paper_bgcolor: '#13161c',
  plot_bgcolor: '#0f1217',
  font: {
    family: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    size: 11,
    color: '#a2adbe',
  },
  margin: { l: 52, r: 20, t: 28, b: 44 },
};

export const PLOTLY_DEFAULT_CONFIG = {
  responsive: true,
  displaylogo: false,
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'],
};

export function PlotlyChart({
  data,
  layout,
  config,
  style,
  className = '',
  onClick,
  onHover,
}) {
  const containerRef = useRef(null);
  const onClickRef = useRef(onClick);
  const onHoverRef = useRef(onHover);
  onClickRef.current = onClick;
  onHoverRef.current = onHover;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const mergedLayout = {
      ...PLOTLY_DARK_LAYOUT,
      ...layout,
      font: { ...PLOTLY_DARK_LAYOUT.font, ...layout?.font },
      margin: { ...PLOTLY_DARK_LAYOUT.margin, ...layout?.margin },
    };
    const mergedConfig = { ...PLOTLY_DEFAULT_CONFIG, ...config };

    Plotly.react(el, data || [], mergedLayout, mergedConfig);
  }, [data, layout, config]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const handleClick = (evt) => {
      if (onClickRef.current) onClickRef.current(evt);
    };
    const handleHover = (evt) => {
      if (onHoverRef.current) onHoverRef.current(evt);
    };

    if (typeof el.on === 'function') {
      el.on('plotly_click', handleClick);
      el.on('plotly_hover', handleHover);
    }

    const observer = new ResizeObserver(() => {
      if (el && el.offsetParent !== null) {
        Plotly.Plots.resize(el);
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (typeof el.removeAllListeners === 'function') {
        el.removeAllListeners('plotly_click');
        el.removeAllListeners('plotly_hover');
      }
      Plotly.purge(el);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: '100%', ...style }}
    />
  );
}
