import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, Copy, X } from 'lucide-react';
import type {
  DependencyEdge,
  ManifestEntry,
  ScreenplayScene,
} from '../../shared/types';
import {
  formatBytes,
  getFileNotesForPath,
  getFilePreviewExcerpt,
  type ParsedPackedFile,
} from '../lib/filePreview';
import { tokenColorClass, tokenizeLine } from '../lib/highlight';
import { findChaptersForPath, normalizeRepoPath } from '../lib/sceneLookup';

export interface GraphInspectorConnection {
  label: string;
  edgeLabel?: string;
}

export interface GraphNodeInspectorData {
  sceneKind: 'architecture' | 'dependency_map' | 'file_tree' | 'request_flow';
  nodeId: string;
  label: string;
  kindLabel: string;
  sourcePaths: string[];
  incoming: GraphInspectorConnection[];
  outgoing: GraphInspectorConnection[];
  symbolLabel?: string;
  noteOverride?: string;
}

interface GraphNodePopoverProps {
  data: GraphNodeInspectorData;
  sceneIndex: number;
  scenes: ReadonlyArray<ScreenplayScene>;
  manifest: ReadonlyArray<ManifestEntry>;
  edges: ReadonlyArray<DependencyEdge>;
  packedFilesMap: Map<string, ParsedPackedFile>;
  onJumpToChapter: (sceneIndex: number) => void;
  onClose: () => void;
}

export function GraphNodePopover({
  data,
  sceneIndex,
  scenes,
  manifest,
  edges,
  packedFilesMap,
  onJumpToChapter,
  onClose,
}: GraphNodePopoverProps) {
  const [activePathIdx, setActivePathIdx] = useState(0);
  const [previewMode, setPreviewMode] = useState<'focus' | 'top'>('focus');
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActivePathIdx(0);
    setPreviewMode('focus');
    setExpanded(false);
    setCopied(false);
  }, [data.nodeId, data.sceneKind, sceneIndex]);

  const activePath = data.sourcePaths[activePathIdx] ?? data.sourcePaths[0] ?? '';
  const normActivePath = useMemo(() => normalizeRepoPath(activePath), [activePath]);

  const manifestEntry = useMemo(() => {
    if (!normActivePath) return null;
    return manifest.find((m) => normalizeRepoPath(m.path) === normActivePath) ?? null;
  }, [manifest, normActivePath]);

  const realImportCounts = useMemo(() => {
    if (!normActivePath) return { inCount: 0, outCount: 0 };
    let inCount = 0;
    let outCount = 0;
    for (const e of edges) {
      if (normalizeRepoPath(e.to) === normActivePath) inCount += 1;
      if (normalizeRepoPath(e.from) === normActivePath) outCount += 1;
    }
    return { inCount, outCount };
  }, [edges, normActivePath]);

  const fileNotes = useMemo(
    () => (normActivePath ? getFileNotesForPath(scenes, normActivePath) : []),
    [normActivePath, scenes],
  );

  const matchingChapters = useMemo(() => {
    if (!normActivePath) return [];
    return findChaptersForPath(scenes, normActivePath).filter(
      (m) => m.sceneIndex !== sceneIndex,
    );
  }, [normActivePath, sceneIndex, scenes]);

  const preview = useMemo(() => {
    if (!normActivePath) return null;
    return getFilePreviewExcerpt({
      path: normActivePath,
      scenes,
      packedFilesMap,
      maxLines: expanded ? 36 : 14,
      mode: previewMode,
    });
  }, [expanded, normActivePath, packedFilesMap, previewMode, scenes]);

  const hasFocusAndPacked = useMemo(() => {
    if (!normActivePath) return false;
    const hasPacked = packedFilesMap.has(normActivePath);
    const hasFocus = scenes.some(
      (s) => s.visual.type === 'code_focus' && normalizeRepoPath(s.visual.path) === normActivePath,
    );
    return hasPacked && hasFocus;
  }, [normActivePath, packedFilesMap, scenes]);

  const handleCopyPreview = () => {
    if (!preview) return;
    const text = preview.lines.map((l) => l.text).join('\n');
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => {},
    );
  };

  const statusTone =
    manifestEntry?.status === 'included'
      ? 'text-[#0e7a4d] font-bold'
      : manifestEntry?.status === 'truncated'
        ? 'text-[#b83227] font-bold'
        : 'text-[#5c574d]';

  const packedFile = normActivePath ? packedFilesMap.get(normActivePath) : undefined;
  const displayLinesStat = manifestEntry?.lineCount
    ? manifestEntry.status === 'truncated' && manifestEntry.packedLines
      ? `${manifestEntry.packedLines} / ${manifestEntry.lineCount}`
      : `${manifestEntry.lineCount}`
    : packedFile
      ? packedFile.truncated
        ? `${packedFile.lines.length} / ${packedFile.totalLines}`
        : `${packedFile.totalLines}`
      : '—';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-end pointer-events-none">
      {/* Subtle mobile backdrop to dismiss cleanly */}
      <div
        className="sm:hidden fixed inset-0 bg-[#141311]/72 pointer-events-auto"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        data-testid="graph-node-inspector"
        role="dialog"
        aria-label={`Inspect ${data.label}`}
        onClick={(e) => e.stopPropagation()}
        className="pointer-events-auto relative w-full sm:w-[440px] max-h-[82vh] sm:max-h-[calc(100vh-3rem)] sm:mr-6 bg-[#f5efe1] text-[#141311] border-[3px] border-[#141311] zine-shadow-lg flex flex-col overflow-hidden text-left"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#0e7a4d] text-[#f5efe1] border-b-[3px] border-[#141311] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mb-0.5">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#e6a829]">
                {data.kindLabel}
              </span>
              {data.symbolLabel ? (
                <span className="font-mono text-[10px] text-[#f5efe1]/85 truncate">
                  {data.symbolLabel}
                </span>
              ) : (
                <span className="font-mono text-[10px] text-[#f5efe1]/85 tabular-nums">
                  {data.incoming.length} in · {data.outgoing.length} out
                </span>
              )}
            </div>
            <h3 className="font-poster uppercase text-[26px] leading-[1.04] tracking-[0.02em] text-[#f5efe1] truncate">
              {data.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close node inspector"
            className="p-1.5 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] zine-shadow-xs hover:bg-[#e6a829] cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Path Switcher (when node covers multiple files) */}
        {data.sourcePaths.length > 0 && (
          <div className="px-5 bg-[#e6dec9] border-b-2 border-[#141311] flex items-center gap-4 overflow-x-auto shrink-0">
            {data.sourcePaths.map((sp, idx) => {
              const selected = idx === activePathIdx;
              const shortName = data.sourcePaths.length > 1 ? sp.split('/').pop() ?? sp : sp;
              return (
                <button
                  key={sp}
                  type="button"
                  onClick={() => {
                    setActivePathIdx(idx);
                    setPreviewMode('focus');
                    setExpanded(false);
                    setCopied(false);
                  }}
                  title={sp}
                  className={`py-2 font-mono text-[11px] font-semibold border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'border-[#b83227] text-[#141311]'
                      : 'border-transparent text-[#5c574d] hover:text-[#141311]'
                  }`}
                >
                  {shortName}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {activePath && (
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#134179] font-semibold">
              <span className="truncate" title={activePath}>
                {activePath}
              </span>
              {matchingChapters[0] && (
                <button
                  type="button"
                  onClick={() => {
                    onJumpToChapter(matchingChapters[0].sceneIndex);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-[#e6a829] text-[#141311] border-2 border-[#141311] font-sans text-[10px] font-bold uppercase tracking-[0.12em] hover:bg-[#b83227] hover:text-[#f5efe1] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Ch {String(matchingChapters[0].sceneIndex + 1).padStart(2, '0')}
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {data.noteOverride && (
            <div className="bg-[#e6dec9] border-2 border-[#141311] p-3">
              <p className="text-[12.5px] font-medium text-[#141311] leading-[1.5]">
                {data.noteOverride}
              </p>
            </div>
          )}

          {/* Packed Stats Grid */}
          <section aria-label="Packed file statistics" className="border-t-2 border-b-2 border-[#141311] py-3">
            <div className="grid grid-cols-4 gap-3 text-left">
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#5c574d] mb-0.5">
                  Status
                </div>
                <div className={`font-mono text-[11px] ${statusTone}`}>
                  {manifestEntry?.status ?? (packedFile ? 'included' : 'unpacked')}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#5c574d] mb-0.5">
                  Size
                </div>
                <div className="font-mono text-[11px] font-semibold text-[#141311] tabular-nums">
                  {manifestEntry ? formatBytes(manifestEntry.sizeBytes) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#5c574d] mb-0.5">
                  Lines
                </div>
                <div className="font-mono text-[11px] font-semibold text-[#141311] tabular-nums">
                  {displayLinesStat}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#5c574d] mb-0.5">
                  Rank
                </div>
                <div className="font-mono text-[11px] font-semibold text-[#141311] tabular-nums">
                  {manifestEntry ? manifestEntry.rankScore : '—'}
                </div>
              </div>
            </div>
            {(manifestEntry?.reason || manifestEntry?.skipReason || realImportCounts.inCount > 0 || realImportCounts.outCount > 0) && (
              <div className="mt-2 pt-2 border-t border-[#141311]/15 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] text-[#5c574d]">
                <span>
                  {manifestEntry?.skipReason
                    ? `Skipped: ${manifestEntry.skipReason}`
                    : manifestEntry?.reason
                      ? `Role: ${manifestEntry.reason}`
                      : 'Parsed graph node'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#134179]">
                  {manifestEntry?.importedByCount ?? realImportCounts.inCount} imported by · {realImportCounts.outCount} imports
                </span>
              </div>
            )}
          </section>

          {/* File Notes */}
          {fileNotes.length > 0 && (
            <section aria-label="File notes" className="flex flex-col gap-2">
              <div className="font-poster text-[13px] uppercase tracking-[0.08em] text-[#141311]">
                File Notes
              </div>
              <ul className="flex flex-col gap-2">
                {fileNotes.slice(0, 4).map((entry, idx) => (
                  <li
                    key={`${entry.source}-${entry.sceneIndex}-${idx}`}
                    className="bg-[#fffaf0] border-2 border-[#141311] p-2.5 flex flex-col gap-0.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold text-[#134179] truncate">
                        {entry.symbol ? `${entry.symbol}()` : entry.chapterTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToChapter(entry.sceneIndex);
                          onClose();
                        }}
                        className="font-mono text-[10px] font-bold text-[#b83227] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Ch {String(entry.sceneIndex + 1).padStart(2, '0')}
                      </button>
                    </div>
                    <p className="text-[12px] text-[#141311] leading-[1.45]">
                      {entry.note}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Direct File Preview Excerpt (dark charcoal code print block for crisp syntax contrast) */}
          <section aria-label="Direct file preview" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="font-poster text-[13px] uppercase tracking-[0.08em] text-[#141311]">
                  File Preview
                </span>
                {hasFocusAndPacked && (
                  <div className="flex items-center border-2 border-[#141311] text-[9.5px] font-bold uppercase tracking-[0.1em]">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('focus')}
                      className={`px-2 py-0.5 cursor-pointer ${
                        previewMode === 'focus'
                          ? 'bg-[#141311] text-[#e6a829]'
                          : 'bg-[#fffaf0] text-[#5c574d] hover:text-[#141311]'
                      }`}
                    >
                      Excerpt
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('top')}
                      className={`px-2 py-0.5 border-l-2 border-[#141311] cursor-pointer ${
                        previewMode === 'top'
                          ? 'bg-[#141311] text-[#e6a829]'
                          : 'bg-[#fffaf0] text-[#5c574d] hover:text-[#141311]'
                      }`}
                    >
                      Top
                    </button>
                  </div>
                )}
              </div>

              {preview && (
                <button
                  type="button"
                  onClick={handleCopyPreview}
                  aria-label="Copy file preview snippet"
                  className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#134179] hover:text-[#b83227] cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-[#0e7a4d]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              )}
            </div>

            {preview ? (
              <div className="bg-[#181715] border-2 border-[#141311] zine-shadow-xs overflow-hidden">
                <div className="px-3 py-1.5 border-b border-[#f3ecdc]/15 flex items-center justify-between gap-2 font-mono text-[10px] text-[#a69f90]">
                  <span className="tabular-nums">
                    L{preview.startLine}–{preview.endLine} of {preview.totalLines}
                    {preview.truncated ? ' (truncated)' : ''}
                  </span>
                  <span className="uppercase tracking-[0.14em] text-[9px] text-[#e6a829]">
                    {preview.source === 'code_focus' ? 'code focus' : 'packed'}
                  </span>
                </div>
                <div className="overflow-x-auto py-2 font-mono text-[11px] leading-[1.52]">
                  {preview.lines.map((line) => {
                    const isHl =
                      preview.highlightStart !== undefined &&
                      preview.highlightEnd !== undefined &&
                      line.lineNumber >= preview.highlightStart &&
                      line.lineNumber <= preview.highlightEnd;
                    return (
                      <div
                        key={line.lineNumber}
                        className={`flex gap-3 px-3 whitespace-pre ${
                          isHl ? 'bg-[#e6a829]/18 border-l-2 border-[#e6a829] pl-[10px]' : ''
                        }`}
                      >
                        <span className="text-[#787165] select-none min-w-[24px] text-right tabular-nums">
                          {line.lineNumber}
                        </span>
                        <span className="flex-1">
                          {tokenizeLine(line.text, preview.language).map((tok, ti) => (
                            <span key={ti} className={tokenColorClass(tok.kind)}>
                              {tok.text}
                            </span>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {(preview.highlightCaption || preview.hasMoreLines || expanded) && (
                  <div className="px-3 py-1.5 border-t border-[#f3ecdc]/15 flex items-center justify-between gap-3 text-[10.5px] text-[#a69f90]">
                    <span className="truncate">{preview.highlightCaption ?? ''}</span>
                    {(preview.hasMoreLines || expanded) && (
                      <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#e6a829] hover:text-[#f5efe1] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {expanded ? 'Show less' : 'More lines'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-[#e6dec9] border-2 border-[#141311] px-3 py-3 text-[11.5px] text-[#3a362f] leading-snug">
                No packed excerpt is available for this file
                {manifestEntry?.skipReason ? ` (${manifestEntry.skipReason})` : ''}.
              </div>
            )}
          </section>

          {/* Connections */}
          {(data.incoming.length > 0 || data.outgoing.length > 0) && (
            <section aria-label="Graph connections" className="border-t-2 border-[#141311] pt-3 flex flex-col gap-1.5 text-[11px]">
              <div className="font-poster text-[12px] uppercase tracking-[0.08em] text-[#141311] mb-0.5">
                Connections
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[#5c574d]">
                {data.incoming.slice(0, 4).map((c, i) => (
                  <span key={`in-${i}`}>
                    ← <span className="text-[#141311] font-semibold">{c.label}</span>
                    {c.edgeLabel ? ` (${c.edgeLabel})` : ''}
                  </span>
                ))}
                {data.outgoing.slice(0, 4).map((c, i) => (
                  <span key={`out-${i}`}>
                    → <span className="text-[#141311] font-semibold">{c.label}</span>
                    {c.edgeLabel ? ` (${c.edgeLabel})` : ''}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
