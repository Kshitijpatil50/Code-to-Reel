import type { ScreenplayScene } from '../../shared/types.ts';
import { normalizeRepoPath } from './sceneLookup.ts';

export interface PreviewLine {
  lineNumber: number;
  text: string;
}

export interface ParsedPackedFile {
  path: string;
  lines: PreviewLine[];
  totalLines: number;
  truncated: boolean;
}

export interface FileNoteEntry {
  source: 'file_tree' | 'request_flow';
  sceneIndex: number;
  chapterTitle: string;
  note: string;
  symbol?: string;
}

export interface FilePreviewExcerpt {
  source: 'packed' | 'code_focus';
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  truncated: boolean;
  hasMoreLines: boolean;
  lines: PreviewLine[];
  highlightCaption?: string;
  highlightStart?: number;
  highlightEnd?: number;
  codeFocusSceneIndex?: number;
}

const FILE_HEADER_RE = /^=== FILE:\s+(.+?)\s+\((.+?)\)\s+===$/;
const NUMBERED_LINE_RE = /^\s*(\d+)\s*\|\s?(.*)$/;
const TRUNCATED_RE = /^\.\.\.\s*\[TRUNCATED AT LINE\s+\d+\s+OF\s+(\d+)\]\s*\.\.\.$/;
const TOTAL_LINES_RE = /(?:of\s+)?(\d+)\s*lines?|\bof\s+(\d+)\b/i;

export function inferLanguageFromPath(filePath: string): string {
  const base = normalizeRepoPath(filePath).toLowerCase().split('/').pop() ?? '';
  const ext = base.includes('.') ? base.split('.').pop() ?? '' : '';
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'py':
      return 'python';
    case 'go':
      return 'go';
    case 'rs':
      return 'rust';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'sh':
    case 'bash':
    case 'zsh':
      return 'bash';
    case 'json':
      return 'json';
    case 'md':
      return 'markdown';
    default:
      return 'typescript';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 10 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Parses `film.packedContext` (produced by `formatNumberedFile` in `rankPack.ts`)
 * back into verbatim, line-numbered file slices keyed by normalized repository path.
 */
export function parsePackedContextFiles(
  packedContext?: string,
): Map<string, ParsedPackedFile> {
  const map = new Map<string, ParsedPackedFile>();
  if (!packedContext || !packedContext.trim()) return map;

  const rawLines = packedContext.replace(/\r\n/g, '\n').split('\n');
  let current: ParsedPackedFile | null = null;

  const flush = () => {
    if (!current) return;
    if (current.totalLines < current.lines.length) {
      current.totalLines = current.lines.length;
    }
    map.set(current.path, current);
    current = null;
  };

  for (const raw of rawLines) {
    const headerMatch = raw.match(FILE_HEADER_RE);
    if (headerMatch) {
      flush();
      const filePath = normalizeRepoPath(headerMatch[1]);
      const meta = headerMatch[2];
      const truncated = meta.toLowerCase().includes('truncated');
      const totalMatch = meta.match(TOTAL_LINES_RE);
      const parsedTotal = totalMatch
        ? Number.parseInt(totalMatch[1] ?? totalMatch[2] ?? '0', 10)
        : 0;
      current = {
        path: filePath,
        lines: [],
        totalLines: Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : 0,
        truncated,
      };
      continue;
    }

    if (!current) continue;

    const truncMatch = raw.match(TRUNCATED_RE);
    if (truncMatch) {
      current.truncated = true;
      const reportedTotal = Number.parseInt(truncMatch[1], 10);
      if (Number.isFinite(reportedTotal) && reportedTotal > current.totalLines) {
        current.totalLines = reportedTotal;
      }
      continue;
    }

    const lineMatch = raw.match(NUMBERED_LINE_RE);
    if (lineMatch) {
      current.lines.push({
        lineNumber: Number.parseInt(lineMatch[1], 10),
        text: lineMatch[2],
      });
    }
  }

  flush();
  return map;
}

/**
 * Collect editorial notes referencing a specific repository path from
 * `file_tree` scenes and `request_flow` steps across the screenplay.
 */
export function getFileNotesForPath(
  scenes: ReadonlyArray<ScreenplayScene>,
  targetPath: string,
): FileNoteEntry[] {
  const norm = normalizeRepoPath(targetPath);
  if (!norm) return [];

  const entries: FileNoteEntry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i];
    const v = scene.visual;

    if (v.type === 'file_tree') {
      for (const hp of v.highlightedPaths) {
        if (normalizeRepoPath(hp.path) !== norm) continue;
        const key = `ft:${i}:${hp.note}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          source: 'file_tree',
          sceneIndex: i,
          chapterTitle: scene.chapterTitle,
          note: hp.note,
        });
      }
    } else if (v.type === 'request_flow') {
      for (const st of v.steps) {
        if (normalizeRepoPath(st.path) !== norm) continue;
        const key = `rf:${i}:${st.symbol}:${st.description}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          source: 'request_flow',
          sceneIndex: i,
          chapterTitle: scene.chapterTitle,
          symbol: st.symbol,
          note: st.description,
        });
      }
    }
  }

  return entries;
}

/**
 * Build a verbatim syntax-ready file preview excerpt for the node inspector popover.
 * Prefers a `code_focus` excerpt slice when requested and available, otherwise returns
 * the leading lines of the packed file.
 */
export function getFilePreviewExcerpt(input: {
  path: string;
  scenes: ReadonlyArray<ScreenplayScene>;
  packedFilesMap: Map<string, ParsedPackedFile>;
  maxLines?: number;
  mode?: 'focus' | 'top';
}): FilePreviewExcerpt | null {
  const norm = normalizeRepoPath(input.path);
  if (!norm) return null;

  const maxLines = Math.max(1, input.maxLines ?? 16);
  const mode = input.mode ?? 'focus';
  const packed = input.packedFilesMap.get(norm);

  // Locate the first matching code_focus scene (if any)
  let focusSceneIndex: number | undefined;
  let focusVisual: Extract<ScreenplayScene['visual'], { type: 'code_focus' }> | undefined;
  for (let i = 0; i < input.scenes.length; i += 1) {
    const v = input.scenes[i].visual;
    if (v.type === 'code_focus' && normalizeRepoPath(v.path) === norm) {
      focusSceneIndex = i;
      focusVisual = v;
      break;
    }
  }

  // If mode === 'focus' and we have a code_focus excerpt, return it directly
  if (mode === 'focus' && focusVisual) {
    if (focusVisual.excerpt) {
      const rawLines = focusVisual.excerpt.replace(/\r\n/g, '\n').split('\n');
      const sliced = rawLines.slice(0, maxLines).map((text, idx) => ({
        lineNumber: focusVisual.startLine + idx,
        text,
      }));
      const firstHl = focusVisual.highlights[0];
      return {
        source: 'code_focus',
        path: norm,
        language: focusVisual.language || inferLanguageFromPath(norm),
        startLine: sliced[0]?.lineNumber ?? focusVisual.startLine,
        endLine: sliced[sliced.length - 1]?.lineNumber ?? focusVisual.endLine,
        totalLines: packed?.totalLines ?? Math.max(focusVisual.endLine, rawLines.length),
        truncated: Boolean(packed?.truncated),
        hasMoreLines: rawLines.length > maxLines,
        lines: sliced,
        highlightCaption: firstHl?.caption,
        highlightStart: firstHl?.startLine,
        highlightEnd: firstHl?.endLine,
        codeFocusSceneIndex: focusSceneIndex,
      };
    }

    if (packed) {
      const inRange = packed.lines.filter(
        (l) => l.lineNumber >= focusVisual.startLine && l.lineNumber <= focusVisual.endLine,
      );
      if (inRange.length > 0) {
        const sliced = inRange.slice(0, maxLines);
        const firstHl = focusVisual.highlights[0];
        return {
          source: 'packed',
          path: norm,
          language: focusVisual.language || inferLanguageFromPath(norm),
          startLine: sliced[0].lineNumber,
          endLine: sliced[sliced.length - 1].lineNumber,
          totalLines: packed.totalLines,
          truncated: packed.truncated,
          hasMoreLines: packed.lines.length > sliced.length || packed.truncated,
          lines: sliced,
          highlightCaption: firstHl?.caption,
          highlightStart: firstHl?.startLine,
          highlightEnd: firstHl?.endLine,
          codeFocusSceneIndex: focusSceneIndex,
        };
      }
    }
  }

  // Fallback / 'top' mode: leading lines from packedContext
  if (packed && packed.lines.length > 0) {
    const sliced = packed.lines.slice(0, maxLines);
    return {
      source: 'packed',
      path: norm,
      language: inferLanguageFromPath(norm),
      startLine: sliced[0].lineNumber,
      endLine: sliced[sliced.length - 1].lineNumber,
      totalLines: packed.totalLines,
      truncated: packed.truncated,
      hasMoreLines: packed.lines.length > sliced.length || packed.truncated,
      lines: sliced,
      codeFocusSceneIndex: focusSceneIndex,
    };
  }

  // Final fallback if packedContext was omitted
  if (focusVisual && focusVisual.excerpt) {
    const rawLines = focusVisual.excerpt.replace(/\r\n/g, '\n').split('\n');
    const sliced = rawLines.slice(0, maxLines).map((text, idx) => ({
      lineNumber: focusVisual.startLine + idx,
      text,
    }));
    const firstHl = focusVisual.highlights[0];
    return {
      source: 'code_focus',
      path: norm,
      language: focusVisual.language || inferLanguageFromPath(norm),
      startLine: sliced[0]?.lineNumber ?? focusVisual.startLine,
      endLine: sliced[sliced.length - 1]?.lineNumber ?? focusVisual.endLine,
      totalLines: Math.max(focusVisual.endLine, rawLines.length),
      truncated: false,
      hasMoreLines: rawLines.length > maxLines,
      lines: sliced,
      highlightCaption: firstHl?.caption,
      highlightStart: firstHl?.startLine,
      highlightEnd: firstHl?.endLine,
      codeFocusSceneIndex: focusSceneIndex,
    };
  }

  return null;
}
