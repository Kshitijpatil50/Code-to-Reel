import type { FilmPayload } from '../../shared/types.ts';
import { buildCaptionCues } from './captions.ts';
import { formatBytes } from './filePreview.ts';
import { buildTimelineMap, formatTimecode } from './timeline.ts';

function slugifyFilePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reel-film';
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Format seconds as SubRip timestamp (HH:MM:SS,mmm).
 */
export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(safeMs / 3_600_000);
  const mins = Math.floor((safeMs % 3_600_000) / 60_000);
  const secs = Math.floor((safeMs % 60_000) / 1_000);
  const ms = safeMs % 1_000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Generate a complete SubRip (.srt) caption track aligned with the film's exact timeline.
 */
export function buildSrtCaptions(film: FilmPayload): string {
  const timeline = buildTimelineMap(film.screenplay.scenes, film.audioClips, film.audioMode);
  const blocks: string[] = [];
  let cueIndex = 1;

  for (let i = 0; i < film.screenplay.scenes.length; i += 1) {
    const scene = film.screenplay.scenes[i];
    const seg = timeline.segments[i];
    if (!seg) continue;

    const cues = buildCaptionCues(scene.narration, seg.duration);
    for (const cue of cues) {
      const start = seg.startTime + cue.startSeconds;
      const end = seg.startTime + cue.endSeconds;
      blocks.push(
        `${cueIndex}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${cue.text}`,
      );
      cueIndex += 1;
    }
  }

  return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '');
}

/**
 * Generate structured Markdown production notes with narration, key code excerpts,
 * file notes, flow steps, timeline milestones, and gotchas.
 */
export function buildMarkdownNotes(film: FilmPayload): string {
  const timeline = buildTimelineMap(film.screenplay.scenes, film.audioClips, film.audioMode);
  const lines: string[] = [];

  lines.push(`# ${film.screenplay.title}`);
  lines.push('');
  lines.push(`> ${film.screenplay.logline}`);
  lines.push('');
  lines.push(`- **Repository**: [${film.meta.fullName}](${film.meta.htmlUrl})`);
  lines.push(`- **Commit**: \`${film.meta.commitSha.slice(0, 7)}\` (${film.meta.defaultBranch})`);
  if (film.meta.license) lines.push(`- **License**: ${film.meta.license}`);
  lines.push(`- **Runtime**: ${formatTimecode(timeline.totalDuration)} (${film.screenplay.scenes.length} chapters)`);
  lines.push(`- **Stars**: ${film.meta.stars.toLocaleString()} · **Files Analyzed**: ${film.stats.sourceFilesAnalyzed} · **Source Size**: ${formatBytes(film.stats.totalBytes)} · **Import Edges**: ${film.stats.dependencyEdgeCount}`);
  if (film.stats.languages.length > 0) {
    const langSummary = film.stats.languages
      .slice(0, 5)
      .map((l) => `${l.language} (${l.percentage}%)`)
      .join(', ');
    lines.push(`- **Languages**: ${langSummary}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');

  for (let i = 0; i < film.screenplay.scenes.length; i += 1) {
    const scene = film.screenplay.scenes[i];
    const seg = timeline.segments[i];
    const num = String(i + 1).padStart(2, '0');
    const stamp = seg ? `\`${formatTimecode(seg.startTime)}–${formatTimecode(seg.endTime)}\`` : '';

    lines.push(`## ${num}. ${scene.chapterTitle}${stamp ? ` · ${stamp}` : ''}`);
    lines.push('');
    lines.push(scene.narration);
    lines.push('');

    const v = scene.visual;
    if (v.type === 'code_focus') {
      lines.push(`**File**: \`${v.path}\` (lines ${v.startLine}–${v.endLine})`);
      if (v.excerpt) {
        const lang = v.language ?? '';
        const longestRun = Math.max(
          2,
          ...(v.excerpt.match(/`+/g) ?? []).map((m) => m.length),
        );
        const fence = '`'.repeat(longestRun + 1);
        lines.push('');
        lines.push(`${fence}${lang}`);
        lines.push(v.excerpt);
        lines.push(fence);
      }
      if (v.highlights.length > 0) {
        lines.push('');
        for (const hl of v.highlights) {
          const range = hl.startLine === hl.endLine ? `L${hl.startLine}` : `L${hl.startLine}–${hl.endLine}`;
          lines.push(`- **${range}**: ${hl.caption}`);
        }
      }
      lines.push('');
    } else if (v.type === 'file_tree' && v.highlightedPaths.length > 0) {
      lines.push('**Key Files**:');
      for (const item of v.highlightedPaths) {
        lines.push(`- \`${item.path}\` — ${item.note}`);
      }
      lines.push('');
    } else if (v.type === 'request_flow' && v.steps.length > 0) {
      lines.push(`**Flow**: ${v.flowTitle}`);
      v.steps.forEach((step, idx) => {
        lines.push(`${idx + 1}. \`${step.symbol}\` (\`${step.path}\`) — ${step.description}`);
      });
      lines.push('');
    } else if (v.type === 'architecture' && v.nodes.length > 0) {
      lines.push('**Architecture Components**:');
      for (const node of v.nodes) {
        const src = node.sourcePaths.length > 0 ? ` (${node.sourcePaths.map((p) => `\`${p}\``).join(', ')})` : '';
        lines.push(`- **${node.label}** [${node.kind}]${src}`);
      }
      lines.push('');
    } else if (v.type === 'dependency_map' && v.modulePaths.length > 0) {
      lines.push(`**Modules**: ${v.modulePaths.map((p) => `\`${p}\``).join(', ')}`);
      lines.push('');
    } else if (v.type === 'timeline' && v.milestones.length > 0) {
      lines.push('**Milestones**:');
      for (const m of v.milestones) {
        const date = m.date ? ` (${m.date.slice(0, 10)})` : '';
        const cleanMsg = m.message ? m.message.replace(/\s+/g, ' ').trim() : '';
        const msg = cleanMsg ? ` ${cleanMsg} —` : '';
        lines.push(`- \`${m.sha}\`${date}:${msg} ${m.caption}`);
      }
      lines.push('');
    } else if (v.type === 'stats') {
      lines.push(`_${v.note}_`);
      lines.push('');
    } else if (v.type === 'gotchas') {
      for (const item of v.items) {
        lines.push(`- **${item.title}**: ${item.detail}`);
      }
      lines.push(`- **What I'd improve — ${v.improvement.title}**: ${v.improvement.detail}`);
      lines.push('');
    } else if (v.type === 'text_fallback') {
      lines.push(`_${v.summary}_`);
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function downloadSrtCaptions(film: FilmPayload): void {
  const filename = `${slugifyFilePart(film.meta.repo)}-captions.srt`;
  triggerDownload(filename, buildSrtCaptions(film), 'application/x-subrip;charset=utf-8');
}

export function downloadMarkdownNotes(film: FilmPayload): void {
  const filename = `${slugifyFilePart(film.meta.repo)}-notes.md`;
  triggerDownload(filename, buildMarkdownNotes(film), 'text/markdown;charset=utf-8');
}
