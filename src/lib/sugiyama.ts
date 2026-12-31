export interface GraphNodeInput {
  id: string;
  label: string;
  kind?: string;
  subtitle?: string;
}

export interface GraphEdgeInput {
  from: string;
  to: string;
  label?: string;
}

export interface PositionedNode extends GraphNodeInput {
  layer: number;
  order: number;
  x: number;
  y: number;
  width: number;
  height: number;
  groupedCount?: number;
}

export interface PositionedEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  reversed: boolean;
  points: Array<{ x: number; y: number }>;
  pathD: string;
  labelX: number;
  labelY: number;
}

export interface GraphLayoutResult {
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  width: number;
  height: number;
}

/**
 * Cap graph at maxNodes by grouping lowest-degree nodes into a single summary node.
 */
export function capGraphNodes(
  rawNodes: GraphNodeInput[],
  rawEdges: GraphEdgeInput[],
  maxNodes = 12,
): { nodes: GraphNodeInput[]; edges: GraphEdgeInput[] } {
  if (rawNodes.length <= maxNodes) {
    const validIds = new Set(rawNodes.map((n) => n.id));
    return {
      nodes: rawNodes,
      edges: rawEdges.filter((e) => validIds.has(e.from) && validIds.has(e.to) && e.from !== e.to),
    };
  }

  const degree = new Map<string, number>();
  for (const n of rawNodes) degree.set(n.id, 0);
  for (const e of rawEdges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  const sorted = [...rawNodes].sort((a, b) => {
    const da = degree.get(a.id) ?? 0;
    const db = degree.get(b.id) ?? 0;
    if (db !== da) return db - da;
    return a.id.localeCompare(b.id);
  });

  const keepCount = Math.max(1, maxNodes - 1);
  const kept = sorted.slice(0, keepCount);
  const grouped = sorted.slice(keepCount);
  const keptIds = new Set(kept.map((n) => n.id));
  const groupedIds = new Set(grouped.map((n) => n.id));
  const groupId = '__grouped__';

  const groupNode: GraphNodeInput = {
    id: groupId,
    label: `+${grouped.length} more`,
    kind: 'group',
    subtitle: grouped.slice(0, 3).map((g) => g.label).join(', '),
  };

  const edgeMap = new Map<string, GraphEdgeInput>();
  for (const e of rawEdges) {
    const from = keptIds.has(e.from) ? e.from : groupedIds.has(e.from) ? groupId : null;
    const to = keptIds.has(e.to) ? e.to : groupedIds.has(e.to) ? groupId : null;
    if (!from || !to || from === to) continue;
    const key = `${from}->${to}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, { from, to, label: e.label });
    }
  }

  return {
    nodes: [...kept, groupNode],
    edges: Array.from(edgeMap.values()),
  };
}

/**
 * Deterministic Sugiyama-style layered graph layout:
 * 1. Cycle removal (DFS back-edge reversal)
 * 2. Longest-path layer assignment
 * 3. Multi-pass barycenter crossing reduction
 * 4. Non-overlapping coordinate assignment (left-to-right for cinematic 2.39:1 aspect ratio)
 */
export function layoutSugiyamaGraph(
  inputNodes: GraphNodeInput[],
  inputEdges: GraphEdgeInput[],
  options: {
    canvasWidth?: number;
    canvasHeight?: number;
    maxNodes?: number;
    direction?: 'LR' | 'TB';
  } = {},
): GraphLayoutResult {
  const maxNodes = options.maxNodes ?? 12;
  const direction = options.direction ?? 'LR';
  const { nodes: cappedNodes, edges: cappedEdges } = capGraphNodes(inputNodes, inputEdges, maxNodes);

  if (cappedNodes.length === 0) {
    return { nodes: [], edges: [], width: 960, height: 360 };
  }

  // Deterministic input ordering
  const nodesSorted = [...cappedNodes].sort((a, b) => a.id.localeCompare(b.id));
  const nodeMap = new Map(nodesSorted.map((n) => [n.id, n]));

  // Deduplicate edges
  const uniqueEdges: GraphEdgeInput[] = [];
  const edgeSeen = new Set<string>();
  for (const e of cappedEdges) {
    if (!nodeMap.has(e.from) || !nodeMap.has(e.to) || e.from === e.to) continue;
    const key = `${e.from}->${e.to}`;
    if (edgeSeen.has(key)) continue;
    edgeSeen.add(key);
    uniqueEdges.push(e);
  }

  // Step 1: Cycle removal using DFS back-edge detection
  const adj = new Map<string, string[]>();
  for (const n of nodesSorted) adj.set(n.id, []);
  for (const e of uniqueEdges) adj.get(e.from)!.push(e.to);

  const state = new Map<string, 0 | 1 | 2>(); // 0 unvisited, 1 visiting, 2 done
  const reversedFlags = new Set<string>();

  function dfs(u: string) {
    state.set(u, 1);
    const neighbors = (adj.get(u) ?? []).slice().sort();
    for (const v of neighbors) {
      const st = state.get(v) ?? 0;
      if (st === 1) {
        reversedFlags.add(`${u}->${v}`);
      } else if (st === 0) {
        dfs(v);
      }
    }
    state.set(u, 2);
  }

  // Start DFS from zero-indegree nodes first for natural flow
  const inDeg = new Map<string, number>();
  for (const n of nodesSorted) inDeg.set(n.id, 0);
  for (const e of uniqueEdges) inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);

  const startOrder = [...nodesSorted].sort((a, b) => {
    const da = inDeg.get(a.id) ?? 0;
    const db = inDeg.get(b.id) ?? 0;
    if (da !== db) return da - db;
    return a.id.localeCompare(b.id);
  });
  for (const n of startOrder) {
    if ((state.get(n.id) ?? 0) === 0) dfs(n.id);
  }

  // Build acyclic directed edges for layering
  const dagEdges = uniqueEdges.map((e) => {
    const isReversed = reversedFlags.has(`${e.from}->${e.to}`);
    return {
      original: e,
      u: isReversed ? e.to : e.from,
      v: isReversed ? e.from : e.to,
      reversed: isReversed,
    };
  });

  // Step 2: Longest-path layer assignment (topological order via Kahn's algorithm)
  const dagOut = new Map<string, string[]>();
  const dagIn = new Map<string, string[]>();
  const dagInDeg = new Map<string, number>();
  for (const n of nodesSorted) {
    dagOut.set(n.id, []);
    dagIn.set(n.id, []);
    dagInDeg.set(n.id, 0);
  }
  for (const de of dagEdges) {
    dagOut.get(de.u)!.push(de.v);
    dagIn.get(de.v)!.push(de.u);
    dagInDeg.set(de.v, (dagInDeg.get(de.v) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const n of nodesSorted) {
    if ((dagInDeg.get(n.id) ?? 0) === 0) queue.push(n.id);
  }
  const layer = new Map<string, number>();
  for (const n of nodesSorted) layer.set(n.id, 0);

  const topo: string[] = [];
  while (queue.length > 0) {
    queue.sort();
    const u = queue.shift()!;
    topo.push(u);
    const lu = layer.get(u) ?? 0;
    for (const v of dagOut.get(u) ?? []) {
      const lv = layer.get(v) ?? 0;
      if (lu + 1 > lv) layer.set(v, lu + 1);
      const nextDeg = (dagInDeg.get(v) ?? 1) - 1;
      dagInDeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  // Group nodes into layer arrays
  const maxLayer = Math.max(0, ...Array.from(layer.values()));
  const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const n of nodesSorted) {
    layers[layer.get(n.id) ?? 0].push(n.id);
  }
  for (const l of layers) l.sort();

  // Step 3: Barycenter crossing reduction (4 forward/backward sweeps)
  const getOrderMap = () => {
    const map = new Map<string, number>();
    for (const l of layers) {
      l.forEach((id, idx) => map.set(id, idx));
    }
    return map;
  };

  for (let sweep = 0; sweep < 4; sweep += 1) {
    // Forward sweep
    for (let li = 1; li < layers.length; li += 1) {
      const ord = getOrderMap();
      layers[li].sort((a, b) => {
        const pa = dagIn.get(a) ?? [];
        const pb = dagIn.get(b) ?? [];
        const ba = pa.length ? pa.reduce((s, p) => s + (ord.get(p) ?? 0), 0) / pa.length : ord.get(a) ?? 0;
        const bb = pb.length ? pb.reduce((s, p) => s + (ord.get(p) ?? 0), 0) / pb.length : ord.get(b) ?? 0;
        if (Math.abs(ba - bb) > 1e-4) return ba - bb;
        return a.localeCompare(b);
      });
    }
    // Backward sweep
    for (let li = layers.length - 2; li >= 0; li -= 1) {
      const ord = getOrderMap();
      layers[li].sort((a, b) => {
        const ca = dagOut.get(a) ?? [];
        const cb = dagOut.get(b) ?? [];
        const ba = ca.length ? ca.reduce((s, c) => s + (ord.get(c) ?? 0), 0) / ca.length : ord.get(a) ?? 0;
        const bb = cb.length ? cb.reduce((s, c) => s + (ord.get(c) ?? 0), 0) / cb.length : ord.get(b) ?? 0;
        if (Math.abs(ba - bb) > 1e-4) return ba - bb;
        return a.localeCompare(b);
      });
    }
  }

  // Step 4: Coordinate assignment with generous non-overlapping label sizing
  const nodeHeights = new Map<string, number>();
  const nodeWidths = new Map<string, number>();
  for (const n of nodesSorted) {
    const labelLen = Math.min(28, Math.max(8, n.label.length));
    const subLen = n.subtitle ? Math.min(24, n.subtitle.length) : 0;
    const widthFromLabel = labelLen * 7.6 + 34;
    const widthFromSub = subLen * 6.3 + 28;
    nodeWidths.set(n.id, Math.max(126, widthFromLabel, widthFromSub));
    nodeHeights.set(n.id, n.subtitle ? 48 : 40);
  }

  const maxPerLayer = Math.max(1, ...layers.map((l) => l.length));
  const layerCount = layers.length;

  const hGap = direction === 'LR' ? 96 : 34;
  const vGap = direction === 'LR' ? 32 : 66;
  const padX = 56;
  const padY = 44;

  const positionedNodes: PositionedNode[] = [];
  const posMap = new Map<string, PositionedNode>();

  let totalWidth = 0;
  let totalHeight = 0;

  if (direction === 'LR') {
    const colWidths = layers.map((l) => Math.max(...l.map((id) => nodeWidths.get(id) ?? 136)));
    const totalColsW = colWidths.reduce((s, w) => s + w, 0) + Math.max(0, layerCount - 1) * hGap;
    const maxColH = Math.max(
      ...layers.map(
        (l) => l.reduce((s, id) => s + (nodeHeights.get(id) ?? 42), 0) + Math.max(0, l.length - 1) * vGap,
      ),
    );
    totalWidth = Math.max(options.canvasWidth ?? 920, totalColsW + padX * 2);
    totalHeight = Math.max(options.canvasHeight ?? 320, maxColH + padY * 2);

    let cursorX = (totalWidth - totalColsW) / 2;
    layers.forEach((l, li) => {
      const colW = colWidths[li];
      const colH = l.reduce((s, id) => s + (nodeHeights.get(id) ?? 42), 0) + Math.max(0, l.length - 1) * vGap;
      let cursorY = (totalHeight - colH) / 2;
      l.forEach((id, oi) => {
        const raw = nodeMap.get(id)!;
        const w = nodeWidths.get(id) ?? 136;
        const h = nodeHeights.get(id) ?? 42;
        const pNode: PositionedNode = {
          ...raw,
          layer: li,
          order: oi,
          x: cursorX + (colW - w) / 2,
          y: cursorY,
          width: w,
          height: h,
        };
        positionedNodes.push(pNode);
        posMap.set(id, pNode);
        cursorY += h + vGap;
      });
      cursorX += colW + hGap;
    });
  } else {
    const rowHeights = layers.map((l) => Math.max(...l.map((id) => nodeHeights.get(id) ?? 42)));
    const totalRowsH = rowHeights.reduce((s, h) => s + h, 0) + Math.max(0, layerCount - 1) * vGap;
    const maxRowW = Math.max(
      ...layers.map(
        (l) => l.reduce((s, id) => s + (nodeWidths.get(id) ?? 136), 0) + Math.max(0, l.length - 1) * hGap,
      ),
    );
    totalWidth = Math.max(options.canvasWidth ?? 920, maxRowW + padX * 2);
    totalHeight = Math.max(options.canvasHeight ?? 340, totalRowsH + padY * 2);

    let cursorY = (totalHeight - totalRowsH) / 2;
    layers.forEach((l, li) => {
      const rowH = rowHeights[li];
      const rowW = l.reduce((s, id) => s + (nodeWidths.get(id) ?? 136), 0) + Math.max(0, l.length - 1) * hGap;
      let cursorX = (totalWidth - rowW) / 2;
      l.forEach((id, oi) => {
        const raw = nodeMap.get(id)!;
        const w = nodeWidths.get(id) ?? 136;
        const h = nodeHeights.get(id) ?? 42;
        const pNode: PositionedNode = {
          ...raw,
          layer: li,
          order: oi,
          x: cursorX,
          y: cursorY + (rowH - h) / 2,
          width: w,
          height: h,
        };
        positionedNodes.push(pNode);
        posMap.set(id, pNode);
        cursorX += w + hGap;
      });
      cursorY += rowH + vGap;
    });
  }

  // Build smooth cubic bezier edge paths
  const positionedEdges: PositionedEdge[] = dagEdges.map((de, idx) => {
    const src = posMap.get(de.original.from)!;
    const dst = posMap.get(de.original.to)!;

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let pathD: string;
    let labelX: number;
    let labelY: number;

    if (direction === 'LR') {
      const forward = src.x <= dst.x;
      if (forward && src.layer !== dst.layer) {
        x1 = src.x + src.width;
        y1 = src.y + src.height / 2;
        x2 = dst.x;
        y2 = dst.y + dst.height / 2;
        const dx = Math.max(36, (x2 - x1) * 0.5);
        pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
        labelX = (x1 + x2) / 2;
        labelY = (y1 + y2) / 2 - 7;
      } else {
        // Back edge or same-layer arc routed gently above/below nodes
        x1 = src.x + src.width / 2;
        x2 = dst.x + dst.width / 2;
        const routeBelow = idx % 2 === 1;
        y1 = routeBelow ? src.y + src.height : src.y;
        y2 = routeBelow ? dst.y + dst.height : dst.y;
        const stagger = (idx % 3) * 10;
        const bend = routeBelow
          ? Math.max(src.y + src.height, dst.y + dst.height) + 36 + stagger
          : Math.min(src.y, dst.y) - 36 - stagger;
        pathD = `M ${x1} ${y1} C ${x1} ${bend}, ${x2} ${bend}, ${x2} ${y2}`;
        labelX = (x1 + x2) / 2;
        labelY = (y1 + y2) / 2 + (bend - (y1 + y2) / 2) * 0.72;
      }
    } else {
      x1 = src.x + src.width / 2;
      y1 = src.y + src.height;
      x2 = dst.x + dst.width / 2;
      y2 = dst.y;
      const dy = Math.max(28, (y2 - y1) * 0.5);
      pathD = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
      labelX = (x1 + x2) / 2;
      labelY = (y1 + y2) / 2 - 4;
    }

    return {
      id: `${de.original.from}->${de.original.to}`,
      from: de.original.from,
      to: de.original.to,
      label: de.original.label ?? '',
      reversed: de.reversed,
      points: [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ],
      pathD,
      labelX,
      labelY,
    };
  });

  // Simple post-pass to keep edge labels separated from each other
  const placedLabels: Array<{ x: number; y: number }> = [];
  for (const pe of positionedEdges) {
    if (!pe.label) continue;
    for (const prev of placedLabels) {
      if (Math.abs(pe.labelX - prev.x) < 62 && Math.abs(pe.labelY - prev.y) < 16) {
        pe.labelY -= 15;
      }
    }
    placedLabels.push({ x: pe.labelX, y: pe.labelY });
  }

  // Track arc extents so back-edges and same-layer arcs never clip outside the viewBox
  let minEdgeY = 0;
  let maxEdgeY = totalHeight;
  for (const pe of positionedEdges) {
    const match = pe.pathD.match(/^M\s+[\d.-]+\s+([\d.-]+)\s+C\s+[\d.-]+\s+([\d.-]+),\s+[\d.-]+\s+([\d.-]+),\s+[\d.-]+\s+([\d.-]+)$/);
    if (!match) continue;
    const ys = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
    for (const yVal of ys) {
      if (yVal < minEdgeY) minEdgeY = yVal;
      if (yVal > maxEdgeY) maxEdgeY = yVal;
    }
    if (pe.label) {
      if (pe.labelY - 12 < minEdgeY) minEdgeY = pe.labelY - 12;
      if (pe.labelY + 12 > maxEdgeY) maxEdgeY = pe.labelY + 12;
    }
  }

  const shiftTop = minEdgeY < 10 ? 10 - minEdgeY : 0;
  const padBottom = maxEdgeY > totalHeight - 10 ? maxEdgeY - (totalHeight - 10) : 0;
  if (shiftTop > 0 || padBottom > 0) {
    for (const n of positionedNodes) {
      n.y += shiftTop;
    }
    for (const pe of positionedEdges) {
      pe.points = pe.points.map((pt) => ({ x: pt.x, y: pt.y + shiftTop }));
      pe.labelY += shiftTop;
      const match = pe.pathD.match(/^M\s+([\d.-]+)\s+([\d.-]+)\s+C\s+([\d.-]+)\s+([\d.-]+),\s+([\d.-]+)\s+([\d.-]+),\s+([\d.-]+)\s+([\d.-]+)$/);
      if (match) {
        pe.pathD = `M ${match[1]} ${Number(match[2]) + shiftTop} C ${match[3]} ${Number(match[4]) + shiftTop}, ${match[5]} ${Number(match[6]) + shiftTop}, ${match[7]} ${Number(match[8]) + shiftTop}`;
      }
    }
    totalHeight += shiftTop + padBottom;
  }

  // Silence unused variable warning when maxPerLayer isn't needed elsewhere
  void maxPerLayer;

  return {
    nodes: positionedNodes,
    edges: positionedEdges,
    width: Math.round(totalWidth),
    height: Math.round(totalHeight),
  };
}
