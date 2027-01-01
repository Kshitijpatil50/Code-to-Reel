import type {
  ArchitectureVisual,
  CodeFocusVisual,
  DependencyMapVisual,
  FileTreeVisual,
  FilmPayload,
  GotchasVisual,
  RequestFlowVisual,
  ScreenplayScene,
  StatsVisual,
  TextFallbackVisual,
  TimelineVisual,
} from '../../shared/types';
import { buildCaptionCues, getActiveCaption } from './captions';
import {
  getCaptionPresentation,
  type CaptionStyleSettings,
} from './captionStyle';
import { formatBytes } from './filePreview';
import { tokenizeLine, type TokenKind } from './highlight';
import { layoutSugiyamaGraph } from './sugiyama';
import {
  clamp01,
  formatTimecode,
  segmentProgress,
  type TimelineMap,
} from './timeline';
import {
  evaluateCubicBezier,
  parseCubicBezierPath,
} from './videoExportConfig';

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const FONT_POSTER = '"Anton", Impact, "Arial Narrow", sans-serif';
const FONT_DISPLAY = '"Fraunces", Georgia, "Times New Roman", serif';
const FONT_SANS = '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const INK = '#141311';
const PAPER = '#efe8d7';
const PAPER_BRIGHT = '#f5efe1';
const MUTED = '#5c574d';
const RED = '#b83227';
const GREEN = '#0e7a4d';
const COBALT = '#134179';
const MARIGOLD = '#e6a829';
const ORANGE = '#d96d27';
const PLUM = '#58498e';

const SCENE_ACCENTS: Record<
  ScreenplayScene['visual']['type'],
  { bg: string; fg: string; kickerBg: string; kickerFg: string }
> = {
  architecture: { bg: COBALT, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
  dependency_map: { bg: COBALT, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
  code_focus: { bg: INK, fg: MARIGOLD, kickerBg: RED, kickerFg: PAPER_BRIGHT },
  file_tree: { bg: GREEN, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
  stats: { bg: GREEN, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
  request_flow: { bg: ORANGE, fg: PAPER_BRIGHT, kickerBg: INK, kickerFg: PAPER_BRIGHT },
  timeline: { bg: MARIGOLD, fg: INK, kickerBg: INK, kickerFg: PAPER_BRIGHT },
  gotchas: { bg: RED, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
  text_fallback: { bg: PLUM, fg: PAPER_BRIGHT, kickerBg: MARIGOLD, kickerFg: INK },
};

const NODE_KIND_COLORS: Record<string, { fill: string; text: string; badge: string }> = {
  entry: { fill: RED, text: PAPER_BRIGHT, badge: MARIGOLD },
  module: { fill: PAPER_BRIGHT, text: INK, badge: COBALT },
  service: { fill: COBALT, text: PAPER_BRIGHT, badge: MARIGOLD },
  store: { fill: GREEN, text: PAPER_BRIGHT, badge: MARIGOLD },
  external: { fill: MARIGOLD, text: INK, badge: INK },
  group: { fill: '#e6dfd0', text: INK, badge: MUTED },
};

const LANG_COLORS = [RED, COBALT, GREEN, ORANGE, PLUM, MARIGOLD];

function tokenHex(kind: TokenKind): string {
  switch (kind) {
    case 'keyword':
      return '#e6a829';
    case 'string':
      return '#7fd3a6';
    case 'comment':
      return '#8f887b';
    case 'number':
      return '#f0b978';
    case 'fn':
      return '#6ea5df';
    case 'type':
      return '#d9d0bd';
    case 'operator':
      return '#a69f90';
    default:
      return '#f3ecdc';
  }
}

export interface VideoFrameContext {
  film: FilmPayload;
  timeline: TimelineMap;
  sceneIndex: number;
  sceneTime: number;
  sceneProgress: number;
  showEndingCard: boolean;
  endingProgress: number;
  burnCaptions: boolean;
  captionStyle: CaptionStyleSettings;
}

export interface VideoRendererCache {
  paperPattern: CanvasPattern | null;
  redPattern: CanvasPattern | null;
  dotPatternCache: Map<string, CanvasPattern | null>;
}

function createHalftonePattern(
  ctx: CanvasRenderingContext2D,
  bg: string,
  dotColor: string,
  size: number,
  radius: number,
): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = bg;
  tctx.fillRect(0, 0, size, size);
  tctx.fillStyle = dotColor;
  tctx.beginPath();
  tctx.arc(radius, radius, radius, 0, Math.PI * 2);
  tctx.fill();
  return ctx.createPattern(tile, 'repeat');
}

export function createVideoRendererCache(ctx: CanvasRenderingContext2D): VideoRendererCache {
  return {
    paperPattern: createHalftonePattern(ctx, PAPER, 'rgba(20, 19, 17, 0.065)', 28, 1.5),
    redPattern: createHalftonePattern(ctx, RED, 'rgba(20, 19, 17, 0.09)', 20, 1.1),
    dotPatternCache: new Map(),
  };
}

function getColoredHalftonePattern(
  ctx: CanvasRenderingContext2D,
  cache: VideoRendererCache,
  bg: string,
): CanvasPattern | null {
  if (cache.dotPatternCache.has(bg)) {
    return cache.dotPatternCache.get(bg) ?? null;
  }
  const pat = createHalftonePattern(ctx, bg, 'rgba(20, 19, 17, 0.09)', 20, 1.2);
  cache.dotPatternCache.set(bg, pat);
  return pat;
}

function drawZineBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  borderWidth = 2,
  shadowOffset = 4,
  borderColor = INK,
) {
  if (shadowOffset > 0) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + shadowOffset, y + shadowOffset, w, h);
  }
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (borderWidth > 0) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.strokeRect(x, y, w, h);
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}…`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(fitText(ctx, rest, maxWidth));
        return lines;
      }
      current = words[i];
    }
  }
  lines.push(fitText(ctx, current, maxWidth));
  return lines;
}

function drawCenteredWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
  shadow?: { dx: number; dy: number; color: string },
) {
  const lines = wrapText(ctx, text, maxWidth, maxLines);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;
    if (shadow) {
      ctx.fillStyle = shadow.color;
      ctx.fillText(line, centerX + shadow.dx, y + shadow.dy);
      // Caller sets main fill right before? Pass saved color:
    }
    ctx.fillText(line, centerX, y);
  });
}

function drawSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
) {
  const outer = size;
  const inner = size * 0.34;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outer);
  ctx.lineTo(cx + inner, cy - inner);
  ctx.lineTo(cx + outer, cy);
  ctx.lineTo(cx + inner, cy + inner);
  ctx.lineTo(cx, cy + outer);
  ctx.lineTo(cx - inner, cy + inner);
  ctx.lineTo(cx - outer, cy);
  ctx.lineTo(cx - inner, cy - inner);
  ctx.closePath();
  ctx.fillStyle = MARIGOLD;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawPosterTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string,
  fontSize = 13,
  centered = false,
  shadowOffset = 3,
): { width: number; height: number } {
  ctx.font = `700 ${fontSize}px ${FONT_MONO}`;
  const padX = 14;
  const height = fontSize + 14;
  const width = ctx.measureText(text).width + padX * 2;
  const left = centered ? x - width / 2 : x;
  drawZineBox(ctx, left, y, width, height, bg, 2, shadowOffset);
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y + height / 2 + 0.5);
  return { width, height };
}

function drawVignette(ctx: CanvasRenderingContext2D) {
  const grad = ctx.createRadialGradient(
    LOGICAL_W / 2,
    LOGICAL_H / 2,
    LOGICAL_W * 0.32,
    LOGICAL_W / 2,
    LOGICAL_H / 2,
    LOGICAL_W * 0.68,
  );
  grad.addColorStop(0, 'rgba(20, 19, 17, 0)');
  grad.addColorStop(1, 'rgba(20, 19, 17, 0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
}

/* ---------- Poster Cards (Opening / Chapter / Ending) ---------- */

function drawOpeningCard(
  ctx: CanvasRenderingContext2D,
  cache: VideoRendererCache,
  film: FilmPayload,
  opacity: number,
) {
  ctx.save();
  ctx.globalAlpha = clamp01(opacity);
  ctx.fillStyle = cache.redPattern ?? RED;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, LOGICAL_W - 8, LOGICAL_H - 8);

  drawSparkle(ctx, 84, 78, 22);
  drawSparkle(ctx, LOGICAL_W - 92, LOGICAL_H - 82, 20);

  drawPosterTag(
    ctx,
    `A CODE TO REEL DOCUMENTARY · ${film.meta.fullName.toUpperCase()}`,
    LOGICAL_W / 2,
    180,
    MARIGOLD,
    INK,
    13,
    true,
    4,
  );

  ctx.font = `400 78px ${FONT_POSTER}`;
  const titleLines = wrapText(ctx, film.screenplay.title.toUpperCase(), 1020, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const titleStartY = titleLines.length === 1 ? 260 : 235;
  titleLines.forEach((line, i) => {
    const y = titleStartY + i * 86;
    ctx.fillStyle = INK;
    ctx.fillText(line, LOGICAL_W / 2 + 5, y + 5);
    ctx.fillStyle = PAPER_BRIGHT;
    ctx.fillText(line, LOGICAL_W / 2, y);
  });

  const barY = titleStartY + titleLines.length * 86 + 18;
  ctx.fillStyle = INK;
  ctx.fillRect(LOGICAL_W / 2 - 58, barY, 116, 5);

  ctx.font = `italic 500 24px ${FONT_DISPLAY}`;
  ctx.fillStyle = PAPER_BRIGHT;
  drawCenteredWrappedText(ctx, film.screenplay.logline, LOGICAL_W / 2, barY + 26, 860, 34, 2);
  ctx.restore();
}

function drawChapterCard(
  ctx: CanvasRenderingContext2D,
  cache: VideoRendererCache,
  scene: ScreenplayScene,
  sceneIndex: number,
  totalScenes: number,
  opacity: number,
) {
  const accent = SCENE_ACCENTS[scene.visual.type];
  ctx.save();
  ctx.globalAlpha = clamp01(opacity);
  ctx.fillStyle = getColoredHalftonePattern(ctx, cache, accent.bg) ?? accent.bg;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, LOGICAL_W - 8, LOGICAL_H - 8);

  drawSparkle(ctx, LOGICAL_W - 86, 76, 20);

  const label = `CHAPTER ${String(sceneIndex + 1).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}`;
  drawPosterTag(ctx, label, LOGICAL_W / 2, 224, accent.kickerBg, accent.kickerFg, 13, true, 4);

  ctx.font = `400 68px ${FONT_POSTER}`;
  const titleLines = wrapText(ctx, scene.chapterTitle.toUpperCase(), 980, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const y0 = titleLines.length === 1 ? 298 : 276;
  const shadowColor = accent.fg === PAPER_BRIGHT ? INK : PAPER_BRIGHT;
  titleLines.forEach((line, i) => {
    const y = y0 + i * 76;
    ctx.fillStyle = shadowColor;
    ctx.fillText(line, LOGICAL_W / 2 + 4, y + 4);
    ctx.fillStyle = accent.fg;
    ctx.fillText(line, LOGICAL_W / 2, y);
  });

  const typeY = y0 + titleLines.length * 76 + 24;
  drawPosterTag(
    ctx,
    scene.visual.type.replace(/_/g, ' ').toUpperCase(),
    LOGICAL_W / 2,
    typeY,
    PAPER_BRIGHT,
    INK,
    12,
    true,
    3,
  );
  ctx.restore();
}

function drawEndingCard(
  ctx: CanvasRenderingContext2D,
  cache: VideoRendererCache,
  film: FilmPayload,
  timeline: TimelineMap,
  progress: number,
) {
  const alpha = segmentProgress(progress, 0, 0.18);
  ctx.save();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  ctx.globalAlpha = clamp01(alpha);
  ctx.fillStyle = cache.redPattern ?? RED;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, LOGICAL_W - 8, LOGICAL_H - 8);

  drawSparkle(ctx, 90, 90, 20);
  drawSparkle(ctx, LOGICAL_W - 90, LOGICAL_H - 90, 20);

  drawPosterTag(
    ctx,
    `FIN · ${film.meta.fullName.toUpperCase()} · ${film.meta.commitSha.slice(0, 7).toUpperCase()}`,
    LOGICAL_W / 2,
    210,
    MARIGOLD,
    INK,
    13,
    true,
    4,
  );

  ctx.font = `400 72px ${FONT_POSTER}`;
  const titleLines = wrapText(ctx, film.screenplay.title.toUpperCase(), 1000, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const y0 = titleLines.length === 1 ? 286 : 264;
  titleLines.forEach((line, i) => {
    const y = y0 + i * 80;
    ctx.fillStyle = INK;
    ctx.fillText(line, LOGICAL_W / 2 + 4, y + 4);
    ctx.fillStyle = PAPER_BRIGHT;
    ctx.fillText(line, LOGICAL_W / 2, y);
  });

  const metaY = y0 + titleLines.length * 80 + 26;
  ctx.font = `700 16px ${FONT_MONO}`;
  ctx.fillStyle = PAPER_BRIGHT;
  ctx.fillText(
    `${film.screenplay.scenes.length} CHAPTERS · ${formatTimecode(timeline.totalDuration)} · CODE TO REEL`,
    LOGICAL_W / 2,
    metaY,
  );
  ctx.restore();
}

/* ---------- Scene Body Renderers ---------- */

function drawArchitectureScene(
  ctx: CanvasRenderingContext2D,
  visual: ArchitectureVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const layout = layoutSugiyamaGraph(
    visual.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      kind: n.kind,
      subtitle: n.sourcePaths[0]?.split('/').pop(),
    })),
    visual.edges,
    { canvasWidth: bounds.w - 40, canvasHeight: bounds.h - 40, direction: 'LR' },
  );

  const scale = Math.min(bounds.w / Math.max(1, layout.width), bounds.h / Math.max(1, layout.height), 1.35);
  const offsetX = bounds.x + (bounds.w - layout.width * scale) / 2;
  const offsetY = bounds.y + (bounds.h - layout.height * scale) / 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  // Edges animated in
  visual.edges.forEach((_, idx) => {
    const pe = layout.edges[idx];
    if (!pe) return;
    const ep = segmentProgress(progress, 0.12 + idx * 0.05, 0.42 + idx * 0.05);
    if (ep <= 0) return;
    const coords = parseCubicBezierPath(pe.pathD);
    if (!coords) return;

    ctx.save();
    ctx.globalAlpha = ep;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    const steps = 24;
    for (let s = 0; s <= steps; s += 1) {
      const t = (s / steps) * ep;
      const pt = evaluateCubicBezier(coords, t);
      if (s === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    if (ep > 0.7) {
      const tip = evaluateCubicBezier(coords, ep);
      ctx.save();
      ctx.translate(tip.x, tip.y);
      ctx.rotate(tip.angle);
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-10, -5);
      ctx.lineTo(-10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (pe.label && ep > 0.65) {
      ctx.font = `600 10px ${FONT_MONO}`;
      const lw = ctx.measureText(pe.label).width + 10;
      ctx.fillStyle = PAPER_BRIGHT;
      ctx.fillRect(pe.labelX - lw / 2, pe.labelY - 8, lw, 16);
      ctx.strokeStyle = 'rgba(20, 19, 17, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pe.labelX - lw / 2, pe.labelY - 8, lw, 16);
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pe.label, pe.labelX, pe.labelY + 0.5);
    }
    ctx.restore();
  });

  // Nodes
  layout.nodes.forEach((node, idx) => {
    const np = segmentProgress(progress, idx * 0.05, 0.22 + idx * 0.05);
    if (np <= 0) return;
    const style = NODE_KIND_COLORS[node.kind ?? 'module'] ?? NODE_KIND_COLORS.module;
    const liftY = (1 - np) * 14;

    ctx.save();
    ctx.globalAlpha = np;
    drawZineBox(ctx, node.x, node.y + liftY, node.width, node.height, style.fill, 2.2, 4);

    ctx.font = `700 12.5px ${FONT_SANS}`;
    ctx.fillStyle = style.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelText = fitText(ctx, node.label, node.width - 18);
    if (node.subtitle) {
      ctx.fillText(labelText, node.x + node.width / 2, node.y + liftY + node.height * 0.36);
      ctx.font = `500 10px ${FONT_MONO}`;
      ctx.globalAlpha = np * 0.8;
      ctx.fillText(
        fitText(ctx, node.subtitle, node.width - 16),
        node.x + node.width / 2,
        node.y + liftY + node.height * 0.7,
      );
    } else {
      ctx.fillText(labelText, node.x + node.width / 2, node.y + liftY + node.height / 2);
    }
    ctx.restore();
  });

  ctx.restore();
}

function drawDependencyMapScene(
  ctx: CanvasRenderingContext2D,
  visual: DependencyMapVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const nodes = visual.modulePaths.map((mp) => ({
    id: mp,
    label: mp.split('/').pop() ?? mp,
    kind: 'module',
    subtitle: mp.includes('/') ? mp.split('/').slice(0, -1).join('/') : undefined,
  }));
  const edges = visual.edges ?? [];
  const layout = layoutSugiyamaGraph(nodes, edges, {
    canvasWidth: bounds.w - 40,
    canvasHeight: bounds.h - 40,
    direction: 'LR',
  });

  const scale = Math.min(bounds.w / Math.max(1, layout.width), bounds.h / Math.max(1, layout.height), 1.3);
  const offsetX = bounds.x + (bounds.w - layout.width * scale) / 2;
  const offsetY = bounds.y + (bounds.h - layout.height * scale) / 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  layout.edges.forEach((pe, idx) => {
    const ep = segmentProgress(progress, 0.14 + idx * 0.04, 0.45 + idx * 0.04);
    if (ep <= 0) return;
    const coords = parseCubicBezierPath(pe.pathD);
    if (!coords) return;

    ctx.save();
    ctx.globalAlpha = ep;
    ctx.strokeStyle = COBALT;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let s = 0; s <= 20; s += 1) {
      const pt = evaluateCubicBezier(coords, (s / 20) * ep);
      if (s === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    if (ep > 0.72) {
      const tip = evaluateCubicBezier(coords, ep);
      ctx.translate(tip.x, tip.y);
      ctx.rotate(tip.angle);
      ctx.fillStyle = COBALT;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-9, -4.5);
      ctx.lineTo(-9, 4.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  });

  layout.nodes.forEach((node, idx) => {
    const np = segmentProgress(progress, idx * 0.04, 0.2 + idx * 0.04);
    if (np <= 0) return;
    const liftY = (1 - np) * 12;
    ctx.save();
    ctx.globalAlpha = np;
    drawZineBox(ctx, node.x, node.y + liftY, node.width, node.height, PAPER_BRIGHT, 2, 4);
    ctx.fillStyle = COBALT;
    ctx.fillRect(node.x, node.y + liftY, 6, node.height);
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      fitText(ctx, node.label, node.width - 22),
      node.x + 14,
      node.y + liftY + (node.subtitle ? node.height * 0.36 : node.height * 0.5),
    );
    if (node.subtitle) {
      ctx.font = `500 9.5px ${FONT_MONO}`;
      ctx.fillStyle = MUTED;
      ctx.fillText(
        fitText(ctx, node.subtitle, node.width - 22),
        node.x + 14,
        node.y + liftY + node.height * 0.7,
      );
    }
    ctx.restore();
  });

  ctx.restore();
}

function drawRequestFlowScene(
  ctx: CanvasRenderingContext2D,
  visual: RequestFlowVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  // Title badge
  drawPosterTag(ctx, visual.flowTitle.toUpperCase(), bounds.x, bounds.y + 4, ORANGE, PAPER_BRIGHT, 12, false, 3);

  const steps = visual.steps.slice(0, 5);
  if (steps.length === 0) return;

  const topY = bounds.y + 68;
  const availH = bounds.h - 80;
  const gap = 26;
  const cardW = (bounds.w - gap * (steps.length - 1)) / steps.length;
  const cardH = Math.min(300, availH);
  const startY = topY + (availH - cardH) / 2;

  steps.forEach((step, idx) => {
    const sp = segmentProgress(progress, idx * 0.14, idx * 0.14 + 0.2);
    const active = progress >= idx / steps.length && progress < (idx + 1) / steps.length;
    const x = bounds.x + idx * (cardW + gap);
    const y = startY + (1 - sp) * 18;

    ctx.save();
    ctx.globalAlpha = Math.max(0.18, sp);
    drawZineBox(ctx, x, y, cardW, cardH, active ? '#fff8e8' : PAPER_BRIGHT, active ? 3 : 2, active ? 6 : 4);

    // Header band
    ctx.fillStyle = active ? ORANGE : INK;
    ctx.fillRect(x, y, cardW, 42);
    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = active ? PAPER_BRIGHT : MARIGOLD;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`STEP ${String(idx + 1).padStart(2, '0')}`, x + 14, y + 21);

    // Symbol
    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    const symLines = wrapText(ctx, step.symbol, cardW - 28, 2);
    symLines.forEach((line, li) => {
      ctx.fillText(line, x + 14, y + 58 + li * 22);
    });

    // Path
    const pathY = y + 58 + symLines.length * 22 + 8;
    ctx.font = `600 11px ${FONT_MONO}`;
    ctx.fillStyle = COBALT;
    ctx.fillText(fitText(ctx, step.path, cardW - 28), x + 14, pathY);

    // Divider
    ctx.fillStyle = 'rgba(20, 19, 17, 0.18)';
    ctx.fillRect(x + 14, pathY + 24, cardW - 28, 2);

    // Description
    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillStyle = INK;
    const descLines = wrapText(ctx, step.description, cardW - 28, 5);
    descLines.forEach((line, li) => {
      ctx.fillText(line, x + 14, pathY + 38 + li * 21);
    });

    ctx.restore();

    // Connector arrow to next card
    if (idx < steps.length - 1) {
      const ap = segmentProgress(progress, idx * 0.14 + 0.1, idx * 0.14 + 0.25);
      if (ap > 0) {
        const ax1 = x + cardW + 4;
        const ax2 = x + cardW + gap - 4;
        const ay = startY + cardH / 2;
        ctx.save();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(ax1, ay);
        ctx.lineTo(ax1 + (ax2 - ax1) * ap, ay);
        ctx.stroke();
        if (ap > 0.75) {
          ctx.fillStyle = INK;
          ctx.beginPath();
          ctx.moveTo(ax2, ay);
          ctx.lineTo(ax2 - 8, ay - 5);
          ctx.lineTo(ax2 - 8, ay + 5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }
  });
}

function drawFileTreeScene(
  ctx: CanvasRenderingContext2D,
  visual: FileTreeVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const items = visual.highlightedPaths.slice(0, 7);
  if (items.length === 0) return;

  const leftW = Math.round(bounds.w * 0.44);
  const gap = 28;
  const rightX = bounds.x + leftW + gap;
  const rightW = bounds.w - leftW - gap;

  // Left panel: directory sheet (matched height with right annotation column)
  const cardGap = 12;
  const maxCardH = 74;
  const availRightH = bounds.h - 18;
  const cardH = Math.min(maxCardH, (availRightH - cardGap * Math.max(0, items.length - 1)) / Math.max(1, items.length));
  const contentBlockH = items.length * cardH + Math.max(0, items.length - 1) * cardGap;
  const panelTop = bounds.y + 8 + Math.max(0, Math.round((availRightH - contentBlockH) / 2));

  drawZineBox(ctx, bounds.x, panelTop, leftW, contentBlockH, INK, 2.5, 5);
  ctx.fillStyle = GREEN;
  ctx.fillRect(bounds.x, panelTop, leftW, 38);
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = PAPER_BRIGHT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPOSITORY INDEX', bounds.x + 16, panelTop + 19);
  ctx.textAlign = 'right';
  ctx.fillText(`${items.length} FILES`, bounds.x + leftW - 16, panelTop + 19);
  ctx.textAlign = 'left';

  const rowAreaH = Math.max(40, contentBlockH - 52);
  const rowH = Math.min(54, rowAreaH / Math.max(1, items.length));
  items.forEach((item, idx) => {
    const ip = segmentProgress(progress, idx * 0.08, idx * 0.08 + 0.16);
    const active = idx === Math.min(items.length - 1, Math.floor(progress * items.length));
    const ry = panelTop + 46 + idx * rowH;

    ctx.save();
    ctx.globalAlpha = Math.max(0.32, ip);
    if (active) {
      ctx.fillStyle = 'rgba(230, 168, 41, 0.24)';
      ctx.fillRect(bounds.x + 8, ry, leftW - 16, rowH - 6);
      ctx.fillStyle = MARIGOLD;
      ctx.fillRect(bounds.x + 8, ry, 4, rowH - 6);
    }
    ctx.font = `${active ? 700 : 500} 14px ${FONT_MONO}`;
    ctx.fillStyle = active ? MARIGOLD : PAPER_BRIGHT;
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, item.path, leftW - 44), bounds.x + 22, ry + (rowH - 6) / 2);
    ctx.restore();
  });

  // Right panel: annotation cards aligned with left panel
  items.forEach((item, idx) => {
    const ip = segmentProgress(progress, idx * 0.09, idx * 0.09 + 0.18);
    if (ip <= 0) return;
    const active = idx === Math.min(items.length - 1, Math.floor(progress * items.length));
    const cy = panelTop + idx * (cardH + cardGap) + (1 - ip) * 10;

    ctx.save();
    ctx.globalAlpha = ip;
    drawZineBox(ctx, rightX, cy, rightW, cardH, active ? '#fff8e8' : PAPER_BRIGHT, active ? 2.5 : 2, active ? 4 : 3);
    ctx.fillStyle = active ? GREEN : INK;
    ctx.fillRect(rightX, cy, 7, cardH);

    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = GREEN;
    ctx.textBaseline = 'top';
    ctx.fillText(fitText(ctx, item.path.split('/').pop() ?? item.path, rightW - 30), rightX + 18, cy + 12);

    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillStyle = INK;
    ctx.fillText(fitText(ctx, item.note, rightW - 30), rightX + 18, cy + 35);
    ctx.restore();
  });
}

function drawCodeFocusScene(
  ctx: CanvasRenderingContext2D,
  visual: CodeFocusVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const lines = (visual.excerpt ?? '').split('\n');
  const highlights = visual.highlights ?? [];
  const activeHlIdx =
    highlights.length > 0
      ? Math.min(highlights.length - 1, Math.floor(progress * highlights.length))
      : -1;
  const activeHl = activeHlIdx >= 0 ? highlights[activeHlIdx] : null;

  const captionBandH = activeHl ? 64 : 0;
  const codeH = bounds.h - 14 - (captionBandH > 0 ? captionBandH + 14 : 0);

  // Code card
  drawZineBox(ctx, bounds.x, bounds.y + 6, bounds.w, codeH, '#161513', 2.5, 6);

  // Title bar
  ctx.fillStyle = '#24221f';
  ctx.fillRect(bounds.x, bounds.y + 6, bounds.w, 40);
  ctx.fillStyle = RED;
  ctx.fillRect(bounds.x, bounds.y + 6, 8, 40);
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = MARIGOLD;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${visual.path}  ·  L${visual.startLine}–${visual.endLine}`,
    bounds.x + 22,
    bounds.y + 26,
  );
  if (visual.language) {
    ctx.font = `600 11px ${FONT_MONO}`;
    ctx.fillStyle = '#a69f90';
    ctx.textAlign = 'right';
    ctx.fillText(visual.language.toUpperCase(), bounds.x + bounds.w - 18, bounds.y + 26);
    ctx.textAlign = 'left';
  }

  // Fit lines cleanly inside card
  const availCodeH = codeH - 58;
  const lineH = Math.max(18, Math.min(26, availCodeH / Math.max(1, lines.length)));
  const maxVisibleLines = Math.max(1, Math.floor(availCodeH / lineH));
  const fontSize = Math.max(12, Math.min(15.5, lineH * 0.62));
  const startY = bounds.y + 56;

  // Scroll slightly if excerpt exceeds visible height and active highlight is lower
  let offsetLine = 0;
  if (lines.length > maxVisibleLines && activeHl) {
    const targetRel = activeHl.startLine - visual.startLine;
    offsetLine = Math.max(
      0,
      Math.min(lines.length - maxVisibleLines, targetRel - Math.floor(maxVisibleLines / 3)),
    );
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x + 2, bounds.y + 46, bounds.w - 4, codeH - 48);
  ctx.clip();

  const visibleLines = lines.slice(offsetLine, offsetLine + maxVisibleLines);
  visibleLines.forEach((lineText, idx) => {
    const absLineNum = visual.startLine + offsetLine + idx;
    const ly = startY + idx * lineH;
    const inActiveRange =
      activeHl !== null && absLineNum >= activeHl.startLine && absLineNum <= activeHl.endLine;

    if (inActiveRange) {
      ctx.fillStyle = 'rgba(230, 168, 41, 0.20)';
      ctx.fillRect(bounds.x + 4, ly, bounds.w - 8, lineH);
      ctx.fillStyle = MARIGOLD;
      ctx.fillRect(bounds.x + 4, ly, 4, lineH);
    }

    ctx.font = `500 ${fontSize}px ${FONT_MONO}`;
    ctx.fillStyle = inActiveRange ? MARIGOLD : '#787164';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(absLineNum), bounds.x + 56, ly + lineH / 2);

    ctx.textAlign = 'left';
    const tokens = tokenizeLine(lineText, visual.language ?? 'typescript');
    let cx = bounds.x + 74;
    const maxX = bounds.x + bounds.w - 20;
    for (const tok of tokens) {
      if (cx >= maxX) break;
      ctx.fillStyle = tokenHex(tok.kind);
      ctx.fillText(tok.text, cx, ly + lineH / 2);
      cx += ctx.measureText(tok.text).width;
    }
  });
  ctx.restore();

  // Active highlight callout bar beneath code card
  if (activeHl) {
    const cy = bounds.y + 6 + codeH + 14;
    drawZineBox(ctx, bounds.x, cy, bounds.w, captionBandH, MARIGOLD, 2.2, 4);
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const rangeTag =
      activeHl.startLine === activeHl.endLine
        ? `L${activeHl.startLine}`
        : `L${activeHl.startLine}–${activeHl.endLine}`;
    drawPosterTag(ctx, rangeTag, bounds.x + 14, cy + 16, INK, MARIGOLD, 11.5, false, 0);

    ctx.font = `600 15px ${FONT_SANS}`;
    ctx.fillStyle = INK;
    ctx.fillText(fitText(ctx, activeHl.caption, bounds.w - 135), bounds.x + 114, cy + captionBandH / 2);
  }
}

function drawTimelineScene(
  ctx: CanvasRenderingContext2D,
  visual: TimelineVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const milestones = visual.milestones.slice(0, 6);
  if (milestones.length === 0) return;

  const axisY = bounds.y + bounds.h * 0.48;
  const lineStartX = bounds.x + 70;
  const lineEndX = bounds.x + bounds.w - 70;
  const drawnEnd = lineStartX + (lineEndX - lineStartX) * segmentProgress(progress, 0.02, 0.78);

  // Track background & active fill
  ctx.fillStyle = 'rgba(20, 19, 17, 0.2)';
  ctx.fillRect(lineStartX, axisY - 3, lineEndX - lineStartX, 6);
  ctx.fillStyle = INK;
  ctx.fillRect(lineStartX, axisY - 3, drawnEnd - lineStartX, 6);

  const stepX =
    milestones.length === 1 ? 0 : (lineEndX - lineStartX) / (milestones.length - 1);

  milestones.forEach((m, idx) => {
    const mp = segmentProgress(progress, idx * 0.12, idx * 0.12 + 0.18);
    if (mp <= 0) return;
    const cx = milestones.length === 1 ? bounds.x + bounds.w / 2 : lineStartX + idx * stepX;
    const above = idx % 2 === 0;
    const cardW = Math.min(260, Math.max(165, stepX * 1.35 || 260));
    const cardH = 120;
    const cardX = Math.max(bounds.x + 4, Math.min(bounds.x + bounds.w - cardW - 4, cx - cardW / 2));
    const cardY = above ? axisY - 36 - cardH : axisY + 36;

    ctx.save();
    ctx.globalAlpha = mp;
    // Connector stem
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 1.5, above ? cardY + cardH : axisY, 3, 36);

    // Dot
    ctx.fillStyle = MARIGOLD;
    ctx.beginPath();
    ctx.arc(cx, axisY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Card
    drawZineBox(ctx, cardX, cardY, cardW, cardH, PAPER_BRIGHT, 2, 4);
    ctx.fillStyle = MARIGOLD;
    ctx.fillRect(cardX, cardY, cardW, 30);
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const datePart = m.date ? ` · ${m.date.slice(0, 10)}` : '';
    ctx.fillText(fitText(ctx, `${m.sha.slice(0, 7)}${datePart}`, cardW - 20), cardX + 10, cardY + 15);

    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    const captionLines = wrapText(ctx, m.caption || m.message || '', cardW - 20, 3);
    captionLines.forEach((line, li) => {
      ctx.fillText(line, cardX + 10, cardY + 42 + li * 19);
    });
    ctx.restore();
  });
}

function drawStatsScene(
  ctx: CanvasRenderingContext2D,
  visual: StatsVisual,
  film: FilmPayload,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const kpis = [
    { label: 'STARS', value: film.meta.stars.toLocaleString(), color: MARIGOLD, fg: INK },
    { label: 'SOURCE FILES', value: String(film.stats.sourceFilesAnalyzed), color: COBALT, fg: PAPER_BRIGHT },
    { label: 'SOURCE SIZE', value: formatBytes(film.stats.totalBytes), color: GREEN, fg: PAPER_BRIGHT },
    { label: 'IMPORT EDGES', value: String(film.stats.dependencyEdgeCount), color: RED, fg: PAPER_BRIGHT },
  ];

  const gap = 22;
  const kpiW = (bounds.w - gap * 3) / 4;
  const kpiH = 128;

  kpis.forEach((k, idx) => {
    const kp = segmentProgress(progress, idx * 0.08, idx * 0.08 + 0.22);
    const x = bounds.x + idx * (kpiW + gap);
    const y = bounds.y + 12 + (1 - kp) * 14;
    ctx.save();
    ctx.globalAlpha = kp;
    drawZineBox(ctx, x, y, kpiW, kpiH, k.color, 2.5, 5);
    ctx.font = `700 11.5px ${FONT_MONO}`;
    ctx.fillStyle = k.fg;
    ctx.globalAlpha = kp * 0.85;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(k.label, x + 18, y + 18);

    ctx.globalAlpha = kp;
    ctx.font = `400 50px ${FONT_POSTER}`;
    ctx.fillText(fitText(ctx, k.value, kpiW - 32), x + 18, y + 48);
    ctx.restore();
  });

  // Language breakdown panel
  const panelY = bounds.y + 168;
  const panelH = Math.min(240, bounds.h - 178);
  drawZineBox(ctx, bounds.x, panelY, bounds.w, panelH, PAPER_BRIGHT, 2.5, 5);

  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('LANGUAGE BREAKDOWN', bounds.x + 24, panelY + 20);

  const langs = film.stats.languages.slice(0, 5);
  const barW = bounds.w - 48;
  const barY = panelY + 50;
  const barH = 30;
  const barReveal = segmentProgress(progress, 0.2, 0.65);

  // Stacked bar
  ctx.fillStyle = '#e0d9c9';
  ctx.fillRect(bounds.x + 24, barY, barW, barH);
  let cursorX = bounds.x + 24;
  langs.forEach((lang, idx) => {
    const segW = Math.max(0, (lang.percentage / 100) * barW * barReveal);
    ctx.fillStyle = LANG_COLORS[idx % LANG_COLORS.length];
    ctx.fillRect(cursorX, barY, segW, barH);
    cursorX += segW;
  });
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(bounds.x + 24, barY, barW, barH);

  // Legend
  let lx = bounds.x + 24;
  const ly = barY + 50;
  langs.forEach((lang, idx) => {
    const text = `${lang.language} ${lang.percentage}%`;
    ctx.fillStyle = LANG_COLORS[idx % LANG_COLORS.length];
    ctx.fillRect(lx, ly, 14, 14);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(lx, ly, 14, 14);
    ctx.font = `600 13px ${FONT_MONO}`;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    ctx.fillText(text, lx + 22, ly);
    lx += ctx.measureText(text).width + 48;
  });

  // Note
  if (visual.note) {
    ctx.font = `italic 500 17px ${FONT_DISPLAY}`;
    ctx.fillStyle = MUTED;
    const noteLines = wrapText(ctx, visual.note, bounds.w - 48, 2);
    noteLines.forEach((line, li) => {
      ctx.fillText(line, bounds.x + 24, ly + 44 + li * 25);
    });
  }
}

function drawGotchasScene(
  ctx: CanvasRenderingContext2D,
  visual: GotchasVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const items = visual.items.slice(0, 3);
  const gap = 22;
  const rightW = Math.round(bounds.w * 0.36);
  const leftW = bounds.w - rightW - gap;

  const itemGap = 16;
  const itemH = Math.min(126, (bounds.h - 20 - itemGap * Math.max(0, items.length - 1)) / Math.max(1, items.length));

  items.forEach((item, idx) => {
    const ip = segmentProgress(progress, idx * 0.14, idx * 0.14 + 0.2);
    const iy = bounds.y + 10 + idx * (itemH + itemGap) + (1 - ip) * 12;
    ctx.save();
    ctx.globalAlpha = Math.max(0.2, ip);
    drawZineBox(ctx, bounds.x, iy, leftW, itemH, PAPER_BRIGHT, 2.2, 5);
    ctx.fillStyle = RED;
    ctx.fillRect(bounds.x, iy, 10, itemH);

    ctx.font = `700 16px ${FONT_SANS}`;
    ctx.fillStyle = RED;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(fitText(ctx, item.title, leftW - 36), bounds.x + 24, iy + 16);

    ctx.font = `500 13.5px ${FONT_SANS}`;
    ctx.fillStyle = INK;
    const dLines = wrapText(ctx, item.detail, leftW - 36, 3);
    dLines.forEach((line, li) => {
      ctx.fillText(line, bounds.x + 24, iy + 46 + li * 20);
    });
    ctx.restore();
  });

  // Improvement spotlight card
  const impP = segmentProgress(progress, 0.35, 0.6);
  const impX = bounds.x + leftW + gap;
  const impH = Math.min(bounds.h - 20, 340);
  ctx.save();
  ctx.globalAlpha = Math.max(0.25, impP);
  drawZineBox(ctx, impX, bounds.y + 10, rightW, impH, MARIGOLD, 2.5, 6);
  drawPosterTag(ctx, "WHAT I'D IMPROVE", impX + 20, bounds.y + 30, INK, MARIGOLD, 11.5, false, 0);

  ctx.font = `400 32px ${FONT_POSTER}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const tLines = wrapText(ctx, visual.improvement.title.toUpperCase(), rightW - 40, 2);
  tLines.forEach((line, li) => {
    ctx.fillText(line, impX + 20, bounds.y + 78 + li * 36);
  });

  ctx.font = `500 15px ${FONT_SANS}`;
  ctx.fillStyle = INK;
  const bLines = wrapText(ctx, visual.improvement.detail, rightW - 40, 6);
  const bodyY = bounds.y + 84 + tLines.length * 36 + 10;
  bLines.forEach((line, li) => {
    ctx.fillText(line, impX + 20, bodyY + li * 23);
  });
  ctx.restore();
}

function drawTextFallbackScene(
  ctx: CanvasRenderingContext2D,
  chapterTitle: string,
  visual: TextFallbackVisual,
  progress: number,
  bounds: { x: number; y: number; w: number; h: number },
) {
  const reveal = segmentProgress(progress, 0, 0.28);
  const cardW = Math.min(920, bounds.w);
  const cardH = Math.min(310, bounds.h - 30);
  const x = bounds.x + (bounds.w - cardW) / 2;
  const y = bounds.y + (bounds.h - cardH) / 2;

  ctx.save();
  ctx.globalAlpha = reveal;
  drawZineBox(ctx, x, y, cardW, cardH, PAPER_BRIGHT, 3, 7);
  ctx.fillStyle = PLUM;
  ctx.fillRect(x, y, cardW, 14);
  drawSparkle(ctx, x + cardW - 42, y + 54, 15);

  ctx.font = `400 44px ${FONT_POSTER}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const hLines = wrapText(ctx, chapterTitle.toUpperCase(), cardW - 110, 2);
  hLines.forEach((line, li) => {
    ctx.fillText(line, x + 42, y + 48 + li * 48);
  });

  ctx.font = `italic 500 21px ${FONT_DISPLAY}`;
  ctx.fillStyle = MUTED;
  const sLines = wrapText(ctx, visual.summary, cardW - 84, 4);
  sLines.forEach((line, li) => {
    ctx.fillText(line, x + 42, y + 66 + hLines.length * 48 + li * 30);
  });
  ctx.restore();
}

/* ---------- Burned-in Caption Renderer ---------- */

function drawBurnedCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  captionStyle: CaptionStyleSettings,
) {
  const pres = getCaptionPresentation(captionStyle);
  const sizePxMap: Record<CaptionStyleSettings['size'], number> = {
    sm: 17,
    md: 20,
    lg: 23,
    xl: 27,
  };
  const fontSize = sizePxMap[captionStyle.size] ?? 20;
  const displayText = captionStyle.fontFamily === 'poster' ? text.toUpperCase() : text;
  ctx.save();
  ctx.font = `${pres.desktopTextStyle.fontWeight} ${fontSize}px ${pres.fontFamilyCss}`;

  const maxWidth = captionStyle.format === 'cinema' ? 1040 : 980;
  const lines = wrapText(ctx, displayText, maxWidth, 2);
  const lineH = fontSize * 1.38;
  const textBlockH = lines.length * lineH;

  if (captionStyle.format === 'cinema') {
    const barH = Math.max(66, textBlockH + 26);
    const barY = LOGICAL_H - barH;
    ctx.fillStyle = pres.desktopTextStyle.backgroundColor ?? 'rgba(10, 9, 7, 0.85)';
    ctx.fillRect(0, barY, LOGICAL_W, barH);
    ctx.fillStyle = pres.desktopTextStyle.borderTopColor ?? 'rgba(236, 230, 216, 0.16)';
    ctx.fillRect(0, barY, LOGICAL_W, 1.5);

    ctx.fillStyle = pres.colorHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const ly = barY + barH / 2 + (idx - (lines.length - 1) / 2) * lineH;
      ctx.fillText(line, LOGICAL_W / 2, ly);
    });
  } else {
    const padX = 24;
    const padY = 10;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const boxW = Math.min(LOGICAL_W - 80, widest + padX * 2);
    const boxH = textBlockH + padY * 2;
    const boxX = (LOGICAL_W - boxW) / 2;
    const boxY = LOGICAL_H - boxH - 22;

    ctx.fillStyle = pres.desktopTextStyle.backgroundColor ?? 'rgba(13, 12, 10, 0.88)';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = pres.colorHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const ly = boxY + boxH / 2 + (idx - (lines.length - 1) / 2) * lineH;
      ctx.fillText(line, LOGICAL_W / 2, ly);
    });
  }
  ctx.restore();
}

/* ---------- Public Entry Point ---------- */

export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  cache: VideoRendererCache,
  canvasWidth: number,
  canvasHeight: number,
  frame: VideoFrameContext,
): void {
  const { film, timeline, sceneIndex, sceneTime, sceneProgress, showEndingCard, endingProgress } = frame;
  const scaleX = canvasWidth / LOGICAL_W;
  const scaleY = canvasHeight / LOGICAL_H;

  ctx.save();
  ctx.scale(scaleX, scaleY);

  if (showEndingCard) {
    drawEndingCard(ctx, cache, film, timeline, endingProgress);
    ctx.restore();
    return;
  }

  const scene = film.screenplay.scenes[sceneIndex];
  const segment = timeline.segments[sceneIndex];
  if (!scene || !segment) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.restore();
    return;
  }

  const p = clamp01(sceneProgress);
  const accent = SCENE_ACCENTS[scene.visual.type];

  // Cream halftone paper backdrop
  ctx.fillStyle = cache.paperPattern ?? PAPER;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // Chapter header
  const padX = 52;
  const headerTop = 34;
  const badge = drawPosterTag(
    ctx,
    `CH ${String(sceneIndex + 1).padStart(2, '0')} / ${String(film.screenplay.scenes.length).padStart(2, '0')}`,
    padX,
    headerTop,
    accent.bg,
    accent.fg,
    11.5,
    false,
    0,
  );
  ctx.font = `600 11.5px ${FONT_MONO}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    film.meta.fullName.toUpperCase(),
    padX + badge.width + 14,
    headerTop + badge.height / 2,
  );

  ctx.font = `400 38px ${FONT_POSTER}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(fitText(ctx, scene.chapterTitle.toUpperCase(), 920), padX, headerTop + 34);

  ctx.font = `700 11.5px ${FONT_MONO}`;
  const typeLabel = scene.visual.type.replace(/_/g, ' ').toUpperCase();
  const typeW = ctx.measureText(typeLabel).width + 28;
  drawPosterTag(ctx, typeLabel, LOGICAL_W - padX - typeW, headerTop + 38, accent.bg, accent.fg, 11.5, false, 3);

  // Header divider rule
  const ruleY = headerTop + 82;
  ctx.fillStyle = INK;
  ctx.fillRect(padX, ruleY, LOGICAL_W - padX * 2, 3.5);

  // Visual body bounds (reserving bottom space for burned-in captions)
  const bottomReserve = frame.burnCaptions ? 104 : 36;
  const bodyBounds = {
    x: padX,
    y: ruleY + 18,
    w: LOGICAL_W - padX * 2,
    h: LOGICAL_H - (ruleY + 18) - bottomReserve,
  };

  switch (scene.visual.type) {
    case 'architecture':
      drawArchitectureScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'dependency_map':
      drawDependencyMapScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'request_flow':
      drawRequestFlowScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'file_tree':
      drawFileTreeScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'code_focus':
      drawCodeFocusScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'timeline':
      drawTimelineScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'stats':
      drawStatsScene(ctx, scene.visual, film, p, bodyBounds);
      break;
    case 'gotchas':
      drawGotchasScene(ctx, scene.visual, p, bodyBounds);
      break;
    case 'text_fallback':
      drawTextFallbackScene(ctx, scene.chapterTitle, scene.visual, p, bodyBounds);
      break;
  }

  // Subtle paper vignette
  drawVignette(ctx);

  // Opening documentary title poster card (Scene 1)
  const showingOpeningCard = sceneIndex === 0 && p < 0.16;
  if (showingOpeningCard) {
    const openingOpacity =
      p < 0.11 ? segmentProgress(p, 0, 0.04) : Math.max(0, 1 - (p - 0.11) / 0.05);
    drawOpeningCard(ctx, cache, film, openingOpacity);
  }

  // Chapter transition poster card between scenes
  const showingChapterCard = sceneIndex > 0 && p < 0.12;
  if (showingChapterCard) {
    const cardOpacity =
      p < 0.025
        ? segmentProgress(p, 0, 0.025)
        : p > 0.08
          ? Math.max(0, 1 - (p - 0.08) / 0.04)
          : 1;
    drawChapterCard(ctx, cache, scene, sceneIndex, film.screenplay.scenes.length, cardOpacity);
  }

  // Burned-in synced captions (kept off full-bleed poster title/transition cards)
  if (frame.burnCaptions && !showingOpeningCard && !showingChapterCard) {
    const cues = buildCaptionCues(scene.narration, segment.duration);
    const active = getActiveCaption(cues, sceneTime);
    if (active) {
      drawBurnedCaption(ctx, active.text, frame.captionStyle);
    }
  }

  // Hairline scene progress bar along bottom edge
  ctx.fillStyle = 'rgba(20, 19, 17, 0.18)';
  ctx.fillRect(0, LOGICAL_H - 5, LOGICAL_W, 5);
  ctx.fillStyle = RED;
  ctx.fillRect(0, LOGICAL_H - 5, LOGICAL_W * p, 5);

  ctx.restore();
}
