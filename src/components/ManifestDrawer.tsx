import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type {
  ComputedStats,
  DependencyEdge,
  ManifestEntry,
  RepoMetadata,
  ScreenplayValidationReport,
} from '../../shared/types';
import { formatBytes } from '../lib/filePreview';

interface ManifestDrawerProps {
  meta: RepoMetadata;
  stats: ComputedStats;
  manifest: ManifestEntry[];
  edges: DependencyEdge[];
  validation?: ScreenplayValidationReport;
  warnings?: string[];
  onClose: () => void;
  onGenerateFilm?: () => void;
  initialTab?: TabKey;
}

type TabKey = 'included' | 'truncated' | 'skipped' | 'edges' | 'validation';

export function ManifestDrawer({
  meta,
  stats,
  manifest,
  edges,
  validation,
  warnings,
  onClose,
  onGenerateFilm,
  initialTab = 'included',
}: ManifestDrawerProps) {
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [query, setQuery] = useState('');

  const filteredManifest = useMemo(() => {
    const q = query.trim().toLowerCase();
    return manifest.filter((entry) => {
      if (tab === 'included' && entry.status !== 'included') return false;
      if (tab === 'truncated' && entry.status !== 'truncated') return false;
      if (tab === 'skipped' && entry.status !== 'skipped') return false;
      if (q && !entry.path.toLowerCase().includes(q) && !(entry.skipReason ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [manifest, tab, query]);

  const counts = useMemo(
    () => ({
      included: manifest.filter((m) => m.status === 'included').length,
      truncated: manifest.filter((m) => m.status === 'truncated').length,
      skipped: manifest.filter((m) => m.status === 'skipped').length,
    }),
    [manifest],
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141311]/82 flex items-center justify-center p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Repository ingest manifest"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[86vh] bg-[#f5efe1] text-[#141311] border-[3px] border-[#141311] zine-shadow-lg flex flex-col">
        {/* Header */}
        <div className="px-5 sm:px-7 py-4 bg-[#141311] text-[#f5efe1] border-b-[3px] border-[#141311] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#e6a829]">
              Ingest Manifest · {meta.commitSha.slice(0, 7)}
            </div>
            <h2 className="font-poster uppercase text-[28px] leading-tight tracking-[0.02em] text-[#f5efe1] truncate">
              {meta.fullName}
            </h2>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onGenerateFilm && (
              <button
                type="button"
                onClick={onGenerateFilm}
                className="px-4 py-2 bg-[#b83227] text-[#f5efe1] border-2 border-[#f5efe1] text-[11px] font-bold uppercase tracking-[0.16em] hover:bg-[#e6a829] hover:text-[#141311] cursor-pointer whitespace-nowrap transition-colors"
              >
                Roll film
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close manifest"
              className="p-2 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] hover:bg-[#e6a829] cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Computed Stats Summary Strip */}
        <div className="px-5 sm:px-7 py-3 bg-[#e6dec9] border-b-2 border-[#141311] flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] font-mono font-semibold text-[#3a362f] tabular-nums">
          <span>{stats.totalFilesInTree} files in tree</span>
          <span>{stats.totalLinesPacked.toLocaleString()} lines packed</span>
          <span>{edges.length} import edges</span>
          <span>{stats.commitCount} commits</span>
          {stats.languages[0] && (
            <span className="text-[#134179]">
              {stats.languages.slice(0, 3).map((l) => `${l.language} ${l.percentage}%`).join(' · ')}
            </span>
          )}
        </div>

        {warnings && warnings.length > 0 && (
          <div className="px-5 sm:px-7 py-2.5 bg-[#e6a829]/30 border-b-2 border-[#141311] text-[12px] font-semibold text-[#141311]">
            {warnings.join(' ')}
          </div>
        )}

        {/* Tabs */}
        <div className="px-5 sm:px-7 py-2.5 border-b-2 border-[#141311] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold uppercase tracking-[0.14em]">
            {(
              [
                ['included', `Included (${counts.included})`],
                ['truncated', `Truncated (${counts.truncated})`],
                ['skipped', `Skipped (${counts.skipped})`],
                ['edges', `Imports (${edges.length})`],
                ...(validation ? ([['validation', 'Validation']] as Array<[TabKey, string]>) : []),
              ] as Array<[TabKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`pb-1 border-b-[3px] transition-colors cursor-pointer whitespace-nowrap ${
                  tab === key
                    ? 'text-[#b83227] border-[#b83227]'
                    : 'text-[#5c574d] border-transparent hover:text-[#141311]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab !== 'edges' && tab !== 'validation' && (
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter paths..."
              aria-label="Filter manifest paths"
              className="bg-[#fffaf0] border-2 border-[#141311] focus:border-[#134179] focus:outline-none px-2.5 py-1 font-mono text-[11px] text-[#141311] placeholder:text-[#787165] w-48"
            />
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-3">
          {tab === 'edges' ? (
            edges.length === 0 ? (
              <p className="text-[13px] text-[#5c574d] py-8">
                No internal JS/TS or Python import edges were detected in the fetched source files.
              </p>
            ) : (
              <div className="divide-y divide-[#141311]/12 font-mono text-[12px]">
                {edges.slice(0, 200).map((e, i) => (
                  <div key={`${e.from}-${e.to}-${i}`} className="py-2 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                    <span className="text-[#141311] font-medium truncate">{e.from}</span>
                    <span className="text-[#b83227] font-bold shrink-0">→</span>
                    <span className="text-[#134179] truncate">{e.to}</span>
                  </div>
                ))}
              </div>
            )
          ) : tab === 'validation' && validation ? (
            <div className="flex flex-col gap-4 py-2 text-[13px]">
              <div className="flex flex-wrap gap-6 font-mono text-[11px] font-semibold text-[#5c574d] tabular-nums">
                <span>Repair pass: {validation.repaired ? 'ran' : 'not needed'}</span>
                <span>Initial issues: {validation.initialIssues.length}</span>
                <span>Dropped scenes: {validation.droppedSceneIds.length}</span>
                <span>Downgraded scenes: {validation.downgradedSceneIds.length}</span>
              </div>
              {validation.initialIssues.length === 0 ? (
                <p className="text-[#0e7a4d] font-semibold">
                  Every path, line range, symbol, edge, and commit SHA passed verification on the first pass.
                </p>
              ) : (
                <div className="divide-y divide-[#141311]/12">
                  {validation.initialIssues.map((iss, i) => (
                    <div key={i} className="py-2 text-[12px]">
                      <span className="font-mono font-bold text-[#b83227]">{iss.sceneId}</span>
                      <span className="text-[#5c574d]"> · {iss.field}: </span>
                      <span className="text-[#141311]">{iss.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : filteredManifest.length === 0 ? (
            <p className="text-[13px] text-[#5c574d] py-8">No files match this filter.</p>
          ) : (
            <div className="divide-y divide-[#141311]/12 text-[12px]">
              {filteredManifest.slice(0, 300).map((entry, idx) => (
                <div
                  key={`${entry.path}-${idx}`}
                  className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4"
                >
                  <span className="font-mono font-medium text-[#141311] truncate" title={entry.path}>
                    {entry.path}
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-[#5c574d] font-mono shrink-0 tabular-nums">
                    {entry.status === 'skipped' ? (
                      <span>{entry.skipReason ?? 'skipped'}</span>
                    ) : (
                      <>
                        <span>{entry.reason}</span>
                        <span>
                          {entry.packedLines ?? 0}/{entry.lineCount ?? 0} ln
                        </span>
                      </>
                    )}
                    <span className="text-[#134179] font-semibold">{formatBytes(entry.sizeBytes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
