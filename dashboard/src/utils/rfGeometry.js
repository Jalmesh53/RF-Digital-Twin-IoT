/**
 * Shared 2D & 3D geometry helpers for Sionna RT room, partitions, obstacles, TX, and RX.
 * Coordinate system: origin (0,0,0) at lower-left floor corner.
 * X increases right, Y increases up (plan view), Z increases vertically.
 */

export function buildCoverageMatrix(coverage, field = 'predicted_rx_power_dbm') {
  if (!coverage?.cells?.length || !coverage?.grid_yx) {
    return { x: [], y: [], z: [] };
  }
  const [ny, nx] = coverage.grid_yx;
  const cells = coverage.cells;

  const x = [];
  for (let c = 0; c < nx; c++) {
    x.push(cells[c].x_m);
  }

  const y = [];
  const z = [];
  for (let r = 0; r < ny; r++) {
    y.push(cells[r * nx].y_m);
    const row = [];
    for (let c = 0; c < nx; c++) {
      const val = cells[r * nx + c][field];
      row.push(val === null || val === undefined ? null : val);
    }
    z.push(row);
  }

  return { x, y, z };
}

function openingFrame(o) {
  const point = (along, z) => o.axis === 0 ? [o.at_m, along, z] : [along, o.at_m, z];
  const a = o.start_m, b = a + o.width_m;
  const z = o.sill_m, top = z + o.height_m;
  return [point(a, z), point(b, z), point(b, top), point(a, top)];
}

function openingColor(o) {
  return o.material === 'glass' ? '#38bdf8' : o.state === 'open' ? '#76b900' : '#fb923c';
}

export function buildPlanShapes(config) {
  if (!config) return [];
  const [w, h] = config.room_m;
  const shapes = [];

  if (config.rooms) {
    const line = ([x0, y0], [x1, y1], color, width, dash = 'solid') =>
      shapes.push({ type: 'line', x0, y0, x1, y1, line: { color, width, dash }, layer: 'above' });
    for (const [a, , b] of config.wallPanels) {
      // Partial-height brick panels are sills and lintels.
      if (a[2] === 0 && b[2] === config.room_m[2]) line(a, b, '#e6ebf2', 3);
    }
    for (const o of config.openings) {
      const [a, b] = openingFrame(o);
      line(a, b, openingColor(o), 2, o.state === 'open' ? 'dot' : 'solid');
    }
  } else shapes.push({
    type: 'rect',
    x0: 0,
    y0: 0,
    x1: w,
    y1: h,
    line: { color: '#6f7b8f', width: 2 },
    fillcolor: 'rgba(0,0,0,0)',
    layer: 'above',
  });

  // Internal partitions with door openings
  for (const part of config.partitions || []) {
    const [d0, d1] = part.door_y_m;
    if (d0 > 0) {
      shapes.push({
        type: 'line',
        x0: part.x_m,
        y0: 0,
        x1: part.x_m,
        y1: d0,
        line: { color: '#e6ebf2', width: 4 },
        layer: 'above',
      });
    }
    if (d1 < h) {
      shapes.push({
        type: 'line',
        x0: part.x_m,
        y0: d1,
        x1: part.x_m,
        y1: h,
        line: { color: '#e6ebf2', width: 4 },
        layer: 'above',
      });
    }
    // Door opening dashed indicator
    shapes.push({
      type: 'line',
      x0: part.x_m,
      y0: d0,
      x1: part.x_m,
      y1: d1,
      line: { color: '#76b900', width: 1.5, dash: 'dot' },
      layer: 'above',
    });
  }

  // Obstacles
  for (const obs of config.obstacles || []) {
    const [ox, oy] = obs.min_m;
    const [dx, dy] = obs.size_m;
    shapes.push({
      type: 'rect',
      x0: ox,
      y0: oy,
      x1: ox + dx,
      y1: oy + dy,
      line: { color: '#d29922', width: 1.5 },
      fillcolor: 'rgba(210, 153, 34, 0.18)',
      layer: 'above',
    });
  }

  return shapes;
}

export function buildTxRxTraces(config, receivers = []) {
  const traces = [];
  if (config?.tx?.xyz_m) {
    const [txX, txY, txZ] = config.tx.xyz_m;
    traces.push({
      type: 'scatter',
      mode: 'markers',
      name: `TX (${config.tx.id})`,
      x: [txX],
      y: [txY],
      marker: {
        symbol: 'star',
        size: 13,
        color: '#ffd166',
        line: { color: '#0c0e12', width: 1.5 },
      },
      hovertemplate: `<b>TX: ${config.tx.id}</b><br>X: ${txX.toFixed(3)} m<br>Y: ${txY.toFixed(3)} m<br>Z: ${txZ.toFixed(3)} m<br>Power: ${config.tx.power_dbm} dBm<extra></extra>`,
    });
  }

  if (receivers.length > 0) {
    traces.push({
      type: 'scatter',
      mode: 'markers',
      name: 'Virtual RX',
      x: receivers.map((r) => r[0]),
      y: receivers.map((r) => r[1]),
      marker: {
        symbol: 'circle',
        size: 9,
        color: '#58a6ff',
        line: { color: '#0c0e12', width: 1.5 },
      },
      customdata: receivers.map((r, i) => [i + 1, r[2]]),
      hovertemplate:
        '<b>Receiver %{customdata[0]}</b><br>X: %{x:.3f} m<br>Y: %{y:.3f} m<br>Z: %{customdata[1]:.3f} m<extra></extra>',
    });
  }

  return traces;
}

export function buildTxRxAnnotations(config, receivers = []) {
  const annotations = [];
  if (config?.tx?.xyz_m) {
    const [txX, txY] = config.tx.xyz_m;
    annotations.push({
      x: txX,
      y: txY,
      text: 'TX',
      showarrow: false,
      yshift: 14,
      font: { color: '#ffd166', size: 10, family: 'JetBrains Mono, monospace' },
      bgcolor: 'rgba(12, 14, 18, 0.86)',
      bordercolor: 'rgba(255, 209, 102, 0.55)',
      borderwidth: 1,
      borderpad: 2,
    });
  }
  receivers.forEach((r, i) => {
    annotations.push({
      x: r[0],
      y: r[1],
      text: `R${i + 1}`,
      showarrow: false,
      yshift: 13,
      font: { color: '#eef2f7', size: 10, family: 'JetBrains Mono, monospace' },
      bgcolor: 'rgba(12, 14, 18, 0.86)',
      bordercolor: 'rgba(88, 166, 255, 0.55)',
      borderwidth: 1,
      borderpad: 2,
    });
  });
  return annotations;
}

/**
 * Build 3D wireframe traces for room, partition with doorway, and obstacles.
 */
export function build3DRoomTraces(config) {
  if (!config) return [];
  const [w, h, z] = config.room_m;
  const traces = [];

  if (config.rooms) {
    const frames = (name, quads, color) => {
      const points = quads.flatMap(q => [...q, q[0], null]);
      const axis = i => points.map(p => p ? p[i] : null);
      traces.push({ type: 'scatter3d', mode: 'lines', name, x: axis(0), y: axis(1),
        z: axis(2), line: { color, width: 3 }, hoverinfo: 'skip' });
    };
    frames('Brick', config.wallPanels, '#9aa6b8');
    for (const o of config.openings) {
      frames(o.name + (o.material === 'glass' ? ' window' : ' ' + o.state),
             [openingFrame(o)], openingColor(o));
      traces.at(-1).showlegend = false;
    }
  } else {
    // Room wireframe
    const roomEdges = [
      // floor
      [0, w, w, 0, 0], [0, 0, h, h, 0], [0, 0, 0, 0, 0],
    ];
    const vx = [
      0, w, w, 0, 0, null,
      0, w, w, 0, 0, null,
      0, 0, null, w, w, null, w, w, null, 0, 0,
    ];
    const vy = [
      0, 0, h, h, 0, null,
      0, 0, h, h, 0, null,
      0, 0, null, 0, 0, null, h, h, null, h, h,
    ];
    const vz = [
      0, 0, 0, 0, 0, null,
      z, z, z, z, z, null,
      0, z, null, 0, z, null, 0, z, null, 0, z,
    ];
    traces.push({
      type: 'scatter3d',
      mode: 'lines',
      name: 'Room Bounds',
      x: vx,
      y: vy,
      z: vz,
      line: { color: '#6b778d', width: 2 },
      hoverinfo: 'skip',
      showlegend: true,
    });

    // Partitions with door cutout
    const px = [];
    const py = [];
    const pz = [];
    const dx = [];
    const dy = [];
    const dz = [];
    for (const part of config.partitions || []) {
      const x = part.x_m;
      const [d0, d1] = part.door_y_m;
      const dh = part.door_height_m;
      // Left segment [0..d0] x [0..z]
      px.push(x, x, x, x, x, null);
      py.push(0, d0, d0, 0, 0, null);
      pz.push(0, 0, z, z, 0, null);
      // Right segment [d1..h] x [0..z]
      px.push(x, x, x, x, x, null);
      py.push(d1, h, h, d1, d1, null);
      pz.push(0, 0, z, z, 0, null);
      // Lintel above door [d0..d1] x [dh..z]
      px.push(x, x, x, x, x, null);
      py.push(d0, d1, d1, d0, d0, null);
      pz.push(dh, dh, z, z, dh, null);
      // Doorway opening frame
      dx.push(x, x, x, x, null);
      dy.push(d0, d0, d1, d1, null);
      dz.push(0, dh, dh, 0, null);
    }
    if (px.length > 0) {
      traces.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'Partition',
        x: px,
        y: py,
        z: pz,
        line: { color: '#9aa6b8', width: 2.5 },
        hoverinfo: 'skip',
      });
    }
    if (dx.length > 0) {
      traces.push({
        type: 'scatter3d',
        mode: 'lines',
        name: 'Doorway',
        x: dx,
        y: dy,
        z: dz,
        line: { color: '#76b900', width: 2, dash: 'dot' },
        hoverinfo: 'skip',
      });
    }

  }

  // Obstacles as wireframes
  const ox = [];
  const oy = [];
  const oz = [];
  for (const obs of config.obstacles || []) {
    const [x0, y0, z0] = obs.min_m;
    const [dx, dy, dz] = obs.size_m;
    const x1 = x0 + dx;
    const y1 = y0 + dy;
    const z1 = z0 + dz;
    ox.push(
      x0, x1, x1, x0, x0, null,
      x0, x1, x1, x0, x0, null,
      x0, x0, null, x1, x1, null, x1, x1, null, x0, x0, null
    );
    oy.push(
      y0, y0, y1, y1, y0, null,
      y0, y0, y1, y1, y0, null,
      y0, y0, null, y0, y0, null, y1, y1, null, y1, y1, null
    );
    oz.push(
      z0, z0, z0, z0, z0, null,
      z1, z1, z1, z1, z1, null,
      z0, z1, null, z0, z1, null, z0, z1, null, z0, z1, null
    );
  }
  if (ox.length > 0) {
    traces.push({
      type: 'scatter3d',
      mode: 'lines',
      name: 'Obstacles',
      x: ox,
      y: oy,
      z: oz,
      line: { color: '#d29922', width: 2.5 },
      hoverinfo: 'skip',
    });
  }

  return traces;
}
