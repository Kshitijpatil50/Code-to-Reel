import { useMemo } from 'react';
import type { DependencyMapVisual } from '../../../shared/types';
import { layoutSugiyamaGraph } from '../../lib/sugiyama';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: DependencyMapVisual;
  progress: number;
  selectedNodeId?: string | null;
  onSelectNode?: (path: string | null) => void;
}

export function DependencyMapScene({
  visual,
  progress,
  selectedNodeId = null,
  onSelectNode,
}: Props) {
  const edgesList = visual.edges ?? [];

  const layout = useMemo(() => {
    const nodes = visual.modulePaths.map((p) => {
      const parts = p.split('/');
      const base = parts[parts.length - 1] ?? p;
      const parent = parts.length > 1 ? parts[parts.length - 2] : undefined;
      return {
        id: p,
        label: base,
        subtitle: parent,
        kind: 'module',
      };
    });
    const edges = edgesList.map((e) => ({
      from: e.from,
      to: e.to,
      label: '',
    }));
    return layoutSugiyamaGraph(nodes, edges, {
      maxNodes: 12,
      direction: 'LR',
      canvasWidth: 920,
      canvasHeight: 280,
    });
  }, [edgesList, visual.modulePaths]);

  const pathSet = useMemo(() => new Set(visual.modulePaths), [visual.modulePaths]);

  const connectedPaths = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const e of edgesList) {
      if (e.from === selectedNodeId) set.add(e.to);
      if (e.to === selectedNodeId) set.add(e.from);
    }
    return set;
  }, [edgesList, selectedNodeId]);

  const activeEdgeIdx =
    layout.edges.length > 0
      ? Math.floor(segmentProgress(progress, 0.25, 0.92) * layout.edges.length)
      : -1;

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
      onClick={(e) => {
        if (selectedNodeId && e.target === e.currentTarget) {
          e.stopPropagation();
          onSelectNode?.(null);
        }
      }}
    >
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="w-full h-full max-h-full"
        role="img"
        aria-label="Parsed module dependency graph"
      >
        <defs>
          <marker
            id="dep-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 7 4 L 0 7" fill="none" stroke="#134179" strokeWidth="1.6" />
          </marker>
          <marker
            id="dep-arrow-active"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 7 4 L 0 7" fill="none" stroke="#b83227" strokeWidth="1.8" />
          </marker>
        </defs>

        {layout.edges.map((edge, idx) => {
          const start = 0.08 + (idx / Math.max(1, layout.edges.length)) * 0.24;
          const settledAtEntry = progress < 0.03;
          const draw = selectedNodeId || settledAtEntry ? 1 : segmentProgress(progress, start, start + 0.18);
          const isSelectedEdge = selectedNodeId
            ? edge.from === selectedNodeId || edge.to === selectedNodeId
            : false;
          const isCurrent = selectedNodeId
            ? isSelectedEdge
            : idx === Math.min(layout.edges.length - 1, activeEdgeIdx) && progress > 0.25;
          const dimEdge = Boolean(selectedNodeId) && !isSelectedEdge;
          return (
            <path
              key={edge.id}
              d={edge.pathD}
              fill="none"
              stroke={isCurrent ? '#b83227' : '#134179'}
              strokeOpacity={dimEdge ? 0.18 : isCurrent ? 1 : settledAtEntry ? 0.85 : 0.72}
              strokeWidth={isCurrent ? 2.4 : 1.7}
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={selectedNodeId || settledAtEntry ? 0 : 1 - Math.max(0.35, draw)}
              markerEnd={isCurrent ? 'url(#dep-arrow-active)' : 'url(#dep-arrow)'}
            />
          );
        })}

        {layout.nodes.map((node, idx) => {
          const activeEdge = layout.edges[Math.min(layout.edges.length - 1, Math.max(0, activeEdgeIdx))];
          const isInspectable = pathSet.has(node.id);
          const isSelected = selectedNodeId === node.id;
          const isConnected = selectedNodeId ? connectedPaths.has(node.id) : true;
          const nodeOpacity = selectedNodeId
            ? isConnected
              ? 1
              : 0.34
            : 1;
          void idx;
          const highlighted = selectedNodeId
            ? isSelected
            : progress > 0.25 && activeEdge && (activeEdge.from === node.id || activeEdge.to === node.id);

          const toggleSelect = () => {
            if (!isInspectable || !onSelectNode) return;
            onSelectNode(selectedNodeId === node.id ? null : node.id);
          };

          return (
            <g
              key={node.id}
              opacity={nodeOpacity}
              role={isInspectable ? 'button' : undefined}
              tabIndex={isInspectable ? 0 : undefined}
              aria-pressed={isInspectable ? isSelected : undefined}
              aria-label={isInspectable ? `Inspect ${node.id}` : undefined}
              className={isInspectable ? 'cursor-pointer focus:outline-none' : undefined}
              onClick={(e) => {
                if (!isInspectable) return;
                e.stopPropagation();
                toggleSelect();
              }}
              onKeyDown={(e) => {
                if (!isInspectable) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleSelect();
                }
              }}
            >
              <rect
                x={node.x + 3.5}
                y={node.y + 3.5}
                width={node.width}
                height={node.height}
                fill={highlighted ? '#b83227' : '#141311'}
              />
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                fill={isSelected ? '#e6a829' : '#f5efe1'}
                stroke="#141311"
                strokeWidth={highlighted ? 2.4 : 1.8}
              />
              <rect
                x={node.x + 0.9}
                y={node.y + 0.9}
                width={node.width - 1.8}
                height={5}
                fill={isSelected ? '#141311' : highlighted ? '#b83227' : '#134179'}
              />
              <text
                x={node.x + node.width / 2}
                y={node.subtitle ? node.y + 22 : node.y + node.height / 2 + 5}
                textAnchor="middle"
                fill="#141311"
                fontSize="11"
                fontWeight={highlighted ? 800 : 700}
                fontFamily="JetBrains Mono, monospace"
              >
                {node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}
              </text>
              {node.subtitle && (
                <text
                  x={node.x + node.width / 2}
                  y={node.y + 36}
                  textAnchor="middle"
                  fill={isSelected ? '#141311' : '#5c574d'}
                  fontSize="9"
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.subtitle}/
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {!selectedNodeId && (
        <span className="pointer-events-none hidden sm:inline absolute right-0 top-0 px-1.5 py-0.5 bg-[#f5efe1] border-[1.5px] border-[#141311] text-[9px] font-mono font-bold uppercase tracking-[0.14em] text-[#141311]">
          Click a module to inspect
        </span>
      )}
    </div>
  );
}
