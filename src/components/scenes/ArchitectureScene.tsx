import { useMemo } from 'react';
import type { ArchitectureVisual } from '../../../shared/types';
import { layoutSugiyamaGraph } from '../../lib/sugiyama';
import { segmentProgress } from '../../lib/timeline';

interface Props {
  visual: ArchitectureVisual;
  progress: number;
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
}

function getKindAccent(kind?: string): string {
  switch (kind) {
    case 'entry':
      return '#b83227';
    case 'router':
    case 'service':
      return '#134179';
    case 'store':
      return '#0e7a4d';
    case 'util':
    case 'config':
      return '#e6a829';
    case 'group':
    case 'external':
      return '#58498e';
    default:
      return '#134179';
  }
}

export function ArchitectureScene({
  visual,
  progress,
  selectedNodeId = null,
  onSelectNode,
}: Props) {
  const layout = useMemo(
    () =>
      layoutSugiyamaGraph(
        visual.nodes.map((n) => ({
          id: n.id,
          label: n.label,
          kind: n.kind,
          subtitle: n.sourcePaths[0] ? n.sourcePaths[0].split('/').pop() : undefined,
        })),
        visual.edges.map((e) => ({
          from: e.from,
          to: e.to,
          label: e.label,
        })),
        { maxNodes: 12, direction: 'LR', canvasWidth: 920, canvasHeight: 280 },
      ),
    [visual],
  );

  const nodeById = useMemo(
    () => new Map(visual.nodes.map((n) => [n.id, n])),
    [visual.nodes],
  );

  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const e of visual.edges) {
      if (e.from === selectedNodeId) set.add(e.to);
      if (e.to === selectedNodeId) set.add(e.from);
    }
    return set;
  }, [selectedNodeId, visual.edges]);

  // Subtle documentary camera pan/zoom driven purely by progress (pause drift when inspecting a node)
  const zoom = selectedNodeId ? 1 : 1 + 0.03 * segmentProgress(progress, 0, 1);
  const panX = selectedNodeId ? 0 : (0.5 - progress) * 14;

  // Highlight active layer across the scene duration
  const maxLayer = Math.max(0, ...layout.nodes.map((n) => n.layer));
  const activeLayer = Math.round(segmentProgress(progress, 0.2, 0.92) * maxLayer);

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
        aria-label="Repository architecture diagram"
        style={{
          transform: `translate3d(${panX}px, 0, 0) scale(${zoom})`,
          transformOrigin: 'center center',
        }}
      >
        <defs>
          <marker
            id="arch-arrow"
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
            id="arch-arrow-accent"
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

        {/* Edges draw in like ink */}
        {layout.edges.map((edge, idx) => {
          const edgeStart = 0.08 + (idx / Math.max(1, layout.edges.length)) * 0.24;
          const settledAtEntry = progress < 0.03;
          const draw = selectedNodeId || settledAtEntry ? 1 : segmentProgress(progress, edgeStart, edgeStart + 0.2);
          const edgeOpacity = selectedNodeId
            ? edge.from === selectedNodeId || edge.to === selectedNodeId
              ? 1
              : 0.22
            : settledAtEntry
              ? 0.92
              : Math.max(0.32, draw);
          const srcNode = layout.nodes.find((n) => n.id === edge.from);
          const isSelectedEdge = selectedNodeId
            ? edge.from === selectedNodeId || edge.to === selectedNodeId
            : false;
          const isActive = selectedNodeId
            ? isSelectedEdge
            : srcNode
              ? srcNode.layer === activeLayer - 1 || srcNode.layer === activeLayer
              : false;
          const accent = selectedNodeId ? isSelectedEdge : progress > 0.28 && isActive;

          return (
            <g key={edge.id} opacity={edgeOpacity}>
              <path
                d={edge.pathD}
                fill="none"
                stroke={accent ? '#b83227' : '#134179'}
                strokeOpacity={accent ? 1 : 0.78}
                strokeWidth={accent ? 2.4 : 1.7}
                pathLength={1}
                strokeDasharray={1}
                strokeDashoffset={selectedNodeId || settledAtEntry ? 0 : 1 - Math.max(0.35, draw)}
                markerEnd={accent ? 'url(#arch-arrow-accent)' : 'url(#arch-arrow)'}
              />
              {edge.label && (selectedNodeId || settledAtEntry || draw > 0.4) && (() => {
                const labelText = edge.label.length > 15 ? `${edge.label.slice(0, 14)}…` : edge.label;
                const estW = labelText.length * 5 + 8;
                return (
                  <g opacity={selectedNodeId ? (isSelectedEdge ? 1 : 0.28) : 1}>
                    <rect
                      x={edge.labelX - estW / 2}
                      y={edge.labelY - 8.5}
                      width={estW}
                      height={12}
                      fill={accent ? '#e6a829' : '#f5efe1'}
                      stroke="#141311"
                      strokeWidth="1.2"
                    />
                    <text
                      x={edge.labelX}
                      y={edge.labelY}
                      textAnchor="middle"
                      fill="#141311"
                      fontSize="8.2"
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })()}
            </g>
          );
        })}

        {/* Nodes draw in layer by layer — clickable to open inspector popover */}
        {layout.nodes.map((node, idx) => {
          const settledAtEntry = progress < 0.03;
          const start = 0.02 + (node.layer / Math.max(1, maxLayer + 1)) * 0.16 + idx * 0.008;
          const appear = settledAtEntry ? 1 : segmentProgress(progress, start, start + 0.18);
          const isInspectable = nodeById.has(node.id);
          const isSelected = selectedNodeId === node.id;
          const isConnected = selectedNodeId ? connectedIds.has(node.id) : true;
          const nodeOpacity = selectedNodeId
            ? isConnected
              ? 1
              : 0.34
            : 1;
          const isCurrent = selectedNodeId
            ? isSelected
            : progress > 0.22 && node.layer === activeLayer;
          const bandColor = getKindAccent(node.kind);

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
              aria-label={isInspectable ? `Inspect ${node.label}` : undefined}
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
              style={{
                transform: selectedNodeId ? 'translate3d(0, 0, 0)' : `translate3d(0, ${(1 - appear) * 6}px, 0)`,
              }}
            >
              {/* Hard zine offset shadow */}
              <rect
                x={node.x + 3.5}
                y={node.y + 3.5}
                width={node.width}
                height={node.height}
                fill={isCurrent ? '#b83227' : '#141311'}
              />
              {/* Card body */}
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                fill={isSelected ? '#e6a829' : '#f5efe1'}
                stroke="#141311"
                strokeWidth={isCurrent ? 2.4 : 1.8}
              />
              {/* Color-coded top bar */}
              <rect
                x={node.x + 0.9}
                y={node.y + 0.9}
                width={node.width - 1.8}
                height={5}
                fill={isSelected ? '#141311' : bandColor}
              />
              <text
                x={node.x + node.width / 2}
                y={node.subtitle ? node.y + 22 : node.y + node.height / 2 + 5}
                textAnchor="middle"
                fill="#141311"
                fontSize="11.5"
                fontWeight={isCurrent ? 800 : 700}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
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
                  {node.subtitle.length > 20 ? `${node.subtitle.slice(0, 19)}…` : node.subtitle}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {!selectedNodeId && (
        <span className="pointer-events-none hidden sm:inline absolute right-0 top-0 px-1.5 py-0.5 bg-[#f5efe1] border-[1.5px] border-[#141311] text-[9px] font-mono font-bold uppercase tracking-[0.14em] text-[#141311]">
          Click a node to inspect
        </span>
      )}
    </div>
  );
}
