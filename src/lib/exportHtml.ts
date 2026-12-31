import type { FilmPayload } from '../../shared/types.ts';
import {
  CAPTION_COLOR_SCHEMES,
  CAPTION_FONT_FAMILIES,
  CAPTION_SIZE_OPTIONS,
  DEFAULT_CAPTION_STYLE,
  sanitizeCaptionStyle,
  type CaptionStyleSettings,
} from './captionStyle.ts';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely embed arbitrary JSON inside an inline <script> tag by neutralizing </script>,
 * HTML comment tokens, and JS line separators.
 */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(fullName: string): string {
  return fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reel-film';
}

export function downloadScreenplayJson(film: FilmPayload): void {
  const payload = {
    version: film.version,
    title: film.screenplay.title,
    logline: film.screenplay.logline,
    repo: film.meta.fullName,
    commitSha: film.meta.commitSha,
    generatedAt: film.generatedAt,
    audioMode: film.audioMode,
    stats: film.stats,
    validation: film.validation,
    scenes: film.screenplay.scenes,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `${safeSlug(film.meta.fullName)}-screenplay.json`);
}

export function buildStandaloneHtml(
  film: FilmPayload,
  initialCaptionStyle?: CaptionStyleSettings,
): string {
  const captionStyle = sanitizeCaptionStyle(initialCaptionStyle ?? DEFAULT_CAPTION_STYLE);
  // Exclude packedContext and "Ask the director" completely from the offline export.
  const exportData = {
    title: film.screenplay.title,
    logline: film.screenplay.logline,
    audioMode: film.audioMode,
    voiceLabel: film.voiceLabel,
    initialCaptionStyle: captionStyle,
    colorSchemes: CAPTION_COLOR_SCHEMES,
    fontFamilies: CAPTION_FONT_FAMILIES,
    sizeOptions: CAPTION_SIZE_OPTIONS,
    meta: {
      fullName: film.meta.fullName,
      commitSha: film.meta.commitSha,
      defaultBranch: film.meta.defaultBranch,
      stars: film.meta.stars,
      license: film.meta.license,
      htmlUrl: film.meta.htmlUrl,
    },
    stats: film.stats,
    scenes: film.screenplay.scenes,
    audioClips: film.audioMode === 'gemini' ? film.audioClips : {},
  };

  const titleEsc = escapeHtml(film.screenplay.title);
  const repoEsc = escapeHtml(film.meta.fullName);
  const shaEsc = escapeHtml(film.meta.commitSha.slice(0, 7));
  const speechNotice =
    film.audioMode === 'webspeech'
      ? '<p class="speech-note">Note: This film uses your browser\'s built-in Web Speech voice for narration because studio audio was unavailable during export.</p>'
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Anton&family=Fraunces:ital,opsz,wght@1,9..144,400;1,9..144,600&family=JetBrains+Mono:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
<title>${titleEsc} — Code to Reel</title>
<style>
  :root {
    --paper: #efe8d7;
    --paper-bright: #f5efe1;
    --bg: #1f1e1c;
    --bg-deep: #151412;
    --ink: #141311;
    --text: #f3ecdc;
    --muted: #5c574d;
    --muted-dark: #a69f90;
    --red: #b83227;
    --green: #0e7a4d;
    --cobalt: #134179;
    --accent: #e6a829;
    --orange: #d96d27;
    --plum: #58498e;
    --line: rgba(243,236,220,0.22);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    background-color: var(--bg);
    background-image: radial-gradient(rgba(243,236,220,0.035) 1px, transparent 1.2px);
    background-size: 18px 18px;
    color: var(--text);
    font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
    min-height: 100vh;
    overflow-x: hidden;
  }
  .poster { font-family: "Anton", Impact, "Arial Narrow", sans-serif; text-transform: uppercase; letter-spacing: 0.02em; }
  .serif { font-family: "Fraunces", Georgia, "Times New Roman", serif; }
  .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; }
  body {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
  }
  .grain {
    position: fixed; inset: 0; pointer-events: none; z-index: 50; opacity: 0.038;
    background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  }
  .shell { width: 100%; max-width: 1180px; }
  .topbar {
    display: flex; justify-content: space-between; align-items: center;
    padding-bottom: 12px; border-bottom: 2px solid var(--line); margin-bottom: 16px;
    gap: 12px; flex-wrap: wrap;
  }
  .topbar .brand { display: flex; align-items: center; gap: 10px; font-size: 20px; }
  .brand-stamp {
    display: inline-block; padding: 3px 8px;
    background: var(--red); color: var(--paper-bright);
    border: 2px solid var(--ink); box-shadow: 2px 2px 0 var(--accent);
    font-size: 14px; line-height: 1; letter-spacing: 0.05em; white-space: nowrap;
  }
  .brand-title { font-size: 18px; color: var(--text); font-weight: 400; letter-spacing: 0.02em; }
  .topbar-right { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .topbar .meta { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted-dark); font-weight: 600; }
  .stage {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    min-height: 280px;
    background-color: var(--paper);
    background-image:
      radial-gradient(rgba(20, 19, 17, 0.085) 2px, transparent 2.2px),
      radial-gradient(rgba(20, 19, 17, 0.03) 1px, transparent 1.2px);
    background-size: 32px 32px, 13px 13px;
    background-position: 0 0, 7px 9px;
    color: var(--ink);
    border: 3px solid var(--text);
    box-shadow: 5px 5px 0 var(--accent);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  @media (min-width: 768px) {
    .stage { aspect-ratio: 2.39 / 1; min-height: 0; }
  }
  .vignette {
    position: absolute; inset: 0; pointer-events: none; z-index: 2;
    background: radial-gradient(ellipse at center, transparent 74%, rgba(20,19,17,0.14) 100%);
  }
  .scene-body {
    position: relative; z-index: 3; width: 100%; height: 100%;
    padding: 18px 32px 78px; display: flex; flex-direction: column; justify-content: space-between;
  }
  .scene-head {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 14px;
    border-bottom: 3px solid var(--ink); padding-bottom: 8px; margin-bottom: 12px; flex-shrink: 0;
  }
  .scene-head-left { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; }
  .scene-progress {
    position: absolute; left: 0; right: 0; bottom: 0; height: 4px; z-index: 6;
    background: rgba(20,19,17,0.15); pointer-events: none;
  }
  .scene-progress-fill { height: 100%; width: 0%; background: var(--red); }
  .chapter-kicker {
    display: inline-block; padding: 2px 6px;
    background: var(--cobalt); color: var(--paper-bright);
    border: 1.5px solid var(--ink);
    font-size: 9.5px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase;
    line-height: 1.2;
  }
  .scene-type-badge {
    padding: 4px 8px; border: 2px solid var(--ink); box-shadow: 2px 2px 0 var(--ink);
    font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase;
    white-space: nowrap; flex-shrink: 0;
  }
  .chapter-title {
    font-size: clamp(24px, 3.2vw, 38px); line-height: 1; color: var(--ink);
    font-weight: 400; letter-spacing: 0.015em;
  }
  .content-area { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: auto; }
  .caption-bar {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 5;
    padding: 12px 48px 12px; text-align: center;
    pointer-events: none;
  }
  .caption-text {
    display: inline-block; max-width: 820px; padding: 4px 12px;
    font-size: 13.5px; line-height: 1.42; color: var(--text);
    background: rgba(13,12,10,0.90);
    border: 1px solid rgba(243,236,220,0.2);
  }
  .caption-bar.cinema {
    padding: 11px 48px; border-top: 2px solid rgba(243,236,220,0.2);
    background: rgba(10,9,7,0.88);
  }
  @keyframes captionCueEnter {
    0% { opacity: 0; transform: translateY(5px); }
    100% { opacity: 1; transform: translateY(0); }
  }
  .caption-cue-enter { animation: captionCueEnter 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
  .caption-bar.cinema .caption-text {
    background: transparent !important; border: none; padding: 0; letter-spacing: 0.02em;
  }
  @media (max-width: 767px) {
    .scene-body { padding: 14px 16px 16px; }
    .scene-type-badge { display: none; }
    .caption-bar {
      position: static;
      background: var(--bg-deep);
      padding: 8px 8px 6px;
      min-height: 44px;
      border-bottom: 2px solid var(--line);
      border-top: none;
      pointer-events: auto;
    }
    .caption-bar.cinema {
      border-top: 2px solid rgba(243,236,220,0.18);
      padding: 8px 12px;
    }
    .caption-text { font-size: 13px; padding: 2px 6px; border: none; }
  }
  .end-slate {
    position: absolute; inset: 0; z-index: 12;
    display: none; flex-direction: column; align-items: center; justify-content: center;
    background-color: var(--red);
    background-image: radial-gradient(rgba(20,19,17,0.09) 1px, transparent 1.2px);
    background-size: 20px 20px;
    border: 4px solid var(--ink);
    color: var(--paper-bright);
    padding: 24px; text-align: center; gap: 10px;
  }
  .end-slate.open { display: flex; }
  .end-slate h2 {
    font-size: clamp(32px, 5vw, 54px); font-weight: 400; color: var(--paper-bright);
    line-height: 0.96; text-shadow: 3px 3px 0 var(--ink);
  }
  .controls {
    display: flex; flex-direction: column; gap: 10px;
    padding-top: 14px; border-top: 2px solid var(--line); margin-top: 16px;
  }
  .scrubber-wrap { position: relative; height: 18px; display: flex; align-items: center; }
  .scrubber-track { width: 100%; height: 6px; background: rgba(243,236,220,0.16); border: 1.5px solid var(--ink); position: relative; }
  .scrubber-fill { height: 100%; background: var(--accent); width: 0%; }
  .marker { position: absolute; top: -4px; width: 2px; height: 12px; background: rgba(243,236,220,0.6); }
  input[type="range"] {
    position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer;
  }
  .ctrl-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ctrl-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  button {
    background: var(--bg-deep); border: 2px solid var(--text); color: var(--text);
    padding: 6px 11px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
    cursor: pointer; font-family: inherit; box-shadow: 2px 2px 0 rgba(20,19,17,0.8);
    transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  button:hover { background: var(--accent); color: var(--ink); border-color: var(--ink); }
  button.primary { background: var(--red); color: var(--paper-bright); border-color: var(--text); font-weight: 800; }
  button.primary:hover { background: var(--accent); color: var(--ink); border-color: var(--ink); }
  button.active { background: var(--accent); color: var(--ink); border-color: var(--ink); }
  .time { font-size: 11px; font-weight: 600; color: var(--muted-dark); font-variant-numeric: tabular-nums; margin-left: 4px; }
  .style-wrap { position: relative; display: flex; }
  .style-wrap button + button { border-left: none; }
  .style-popover {
    display: none; position: absolute; right: 0; bottom: 40px; z-index: 30;
    width: 280px; background: var(--paper-bright); color: var(--ink);
    border: 2px solid var(--ink); box-shadow: 5px 5px 0 var(--ink);
    padding: 14px; flex-direction: column; gap: 12px; text-align: left;
  }
  .style-popover.open { display: flex; }
  .style-popover button {
    background: var(--paper); color: var(--ink); border-color: var(--ink); box-shadow: none;
  }
  .style-popover button:hover { background: var(--ink); color: var(--accent); }
  .style-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--ink); padding-bottom: 8px; }
  .style-kicker { font-size: 10px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--muted); }
  .style-grid-2 { display: grid; grid-template-columns: 1fr 1fr; border: 2px solid var(--ink); }
  .style-grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; border: 2px solid var(--ink); }
  .style-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .seg-btn { border: none; padding: 6px 4px; font-size: 10px; letter-spacing: 0.1em; color: var(--ink); }
  .seg-btn + .seg-btn { border-left: 2px solid var(--ink); }
  .seg-btn.sel { background: var(--accent) !important; color: var(--ink) !important; }
  .swatch-btn {
    padding: 6px 2px; border: 2px solid var(--ink); display: flex; flex-direction: column;
    align-items: center; gap: 4px; font-size: 9px; letter-spacing: 0.08em; color: var(--ink);
  }
  .swatch-btn.sel { background: var(--ink) !important; color: var(--accent) !important; }
  .swatch-bar { width: 100%; height: 8px; display: block; border: 1px solid var(--ink); }
  .hc-row { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 600; color: var(--ink); }
  .drawer-backdrop {
    display: none; position: fixed; inset: 0; z-index: 40;
    background: rgba(20,19,17,0.72);
  }
  .drawer-backdrop.open { display: block; }
  .drawer {
    position: fixed; top: 0; right: 0; bottom: 0; z-index: 45;
    width: 100%; max-width: 400px;
    background: var(--paper-bright); color: var(--ink);
    border-left: 3px solid var(--ink);
    box-shadow: -6px 0 0 rgba(20,19,17,0.35);
    display: none; flex-direction: column;
  }
  .drawer.open { display: flex; }
  .drawer-head {
    padding: 18px 22px; border-bottom: 3px solid var(--ink); background: var(--paper);
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
  }
  .drawer-head button { background: var(--paper-bright); color: var(--ink); border: 2px solid var(--ink); box-shadow: 2px 2px 0 var(--ink); }
  .drawer-list { flex: 1; overflow-y: auto; padding: 6px 0; }
  .chapter-row {
    width: 100%; background: transparent; color: var(--ink); border: none; box-shadow: none;
    border-bottom: 1px solid rgba(20,19,17,0.14);
    border-left: 5px solid transparent; padding: 12px 20px;
    display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
    text-align: left; text-transform: none; letter-spacing: 0;
  }
  .chapter-row:hover { background: var(--paper); color: var(--ink); }
  .chapter-row.cur { border-left-color: var(--red); background: rgba(230,168,41,0.22); }
  .chapter-row .num { font-size: 10.5px; color: var(--muted); min-width: 24px; font-weight: 700; }
  .chapter-row.cur .num { color: var(--red); }
  .chapter-row .ctitle { font-size: 17px; color: var(--ink); flex: 1; font-weight: 400; letter-spacing: 0.015em; }
  .chapter-row .ctime { font-size: 10.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .code-box {
    width: 100%; max-height: 100%; overflow: auto; font-size: 11px; line-height: 1.38;
    background: #1a1917; color: var(--text);
    border: 2px solid var(--ink); box-shadow: 4px 4px 0 var(--ink);
  }
  .code-head {
    padding: 6px 12px; background: var(--ink); border-bottom: 2px solid var(--accent);
    font-size: 10.5px; font-weight: 700; color: var(--paper-bright);
    display: flex; justify-content: space-between; gap: 12px;
  }
  .code-lines { padding: 6px 0; }
  .code-line { display: flex; gap: 14px; padding: 1px 10px; white-space: pre; border-left: 3px solid transparent; }
  .code-line.hl { background: rgba(230,168,41,0.16); border-left-color: var(--accent); }
  .ln { color: var(--muted-dark); min-width: 28px; text-align: right; user-select: none; }
  .code-caption {
    padding: 6px 12px; background: var(--paper-bright); color: var(--ink);
    border-top: 2px solid var(--ink); font-family: "Plus Jakarta Sans", sans-serif;
    font-size: 11.5px; font-weight: 600;
  }
  .flow-row { display: flex; gap: 14px; width: 100%; overflow-x: auto; align-items: stretch; padding: 2px 2px 6px; }
  .flow-step {
    min-width: 165px; flex: 1; background: var(--paper-bright); color: var(--ink);
    border: 2px solid var(--ink); border-top: 5px solid var(--cobalt);
    box-shadow: 3px 3px 0 var(--ink); padding: 10px 12px;
  }
  .flow-step.active { border-top-color: var(--red); background: rgba(230,168,41,0.28); }
  .flow-step .step-sym { font-size: 12.5px; font-weight: 700; color: var(--ink); margin-bottom: 3px; }
  .flow-step .step-path { font-size: 10px; font-weight: 600; color: var(--cobalt); margin-bottom: 5px; }
  .flow-step .step-desc { font-size: 11.5px; color: #3a362f; line-height: 1.42; }
  .tree-list { width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; padding: 2px; }
  .tree-item {
    background: var(--paper-bright); color: var(--ink);
    border: 2px solid var(--ink); border-left: 5px solid var(--green);
    box-shadow: 2px 2px 0 var(--ink); padding: 8px 10px; font-size: 12px;
  }
  .tree-item .tree-path { font-weight: 700; color: var(--green); margin-bottom: 3px; }
  .stats-grid { width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; padding: 2px; }
  .stat-card {
    background: var(--paper-bright); color: var(--ink);
    border: 2px solid var(--ink); border-top: 6px solid var(--green);
    box-shadow: 3px 3px 0 var(--ink); padding: 12px;
  }
  .stat-val { font-size: 38px; color: var(--ink); line-height: 1; margin-top: 6px; font-weight: 400; font-variant-numeric: tabular-nums; }
  .gotchas-grid { width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; padding: 2px; }
  .gotcha-item {
    background: var(--paper-bright); color: var(--ink);
    border: 2px solid var(--ink); border-top: 6px solid var(--red);
    box-shadow: 3px 3px 0 var(--ink); padding: 10px 12px; font-size: 12px; line-height: 1.45;
  }
  .gotcha-item.imp { border-top-color: var(--green); }
  .gotcha-title { font-size: 19px; color: var(--ink); line-height: 1.06; margin: 6px 0 4px; font-weight: 400; }
  .fallback-card {
    max-width: 760px; background: var(--plum); color: var(--paper-bright);
    border: 3px solid var(--ink); box-shadow: 6px 6px 0 var(--ink);
    padding: 24px 32px; text-align: center;
    font-size: clamp(20px, 2.8vw, 30px); line-height: 1.28; font-style: italic;
  }
  .footer-note {
    margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line);
    display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    font-size: 11px; color: var(--muted-dark);
  }
  .speech-note { margin-top: 10px; font-size: 12px; color: var(--accent); font-weight: 600; }
  .note-small { font-size: 11px; color: #3a362f; margin-top: 4px; line-height: 1.4; }
  .end-slate .note-small { color: rgba(245,239,225,0.9); font-size: 12px; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
</style>
</head>
<body>
  <div class="grain"></div>
  <div class="shell">
    <div class="topbar">
      <div class="brand">
        <span class="brand-stamp poster">CODE TO REEL</span>
        <span class="brand-title poster">${titleEsc}</span>
      </div>
      <div class="topbar-right">
        <span class="meta mono">${repoEsc} · ${shaEsc}</span>
        <button id="chaptersBtn" aria-label="Open chapters index">Chapters</button>
      </div>
    </div>

    <div class="stage" id="stage">
      <div class="vignette"></div>
      <div class="scene-body" id="sceneBody"></div>
      <div class="scene-progress"><div class="scene-progress-fill" id="sceneProgressFill"></div></div>
      <div class="caption-bar" id="desktopCaptionBar"><span class="caption-text" id="desktopCaptionText"></span></div>
      <div class="end-slate" id="endSlate">
        <div class="chapter-kicker mono" style="background:var(--accent);color:var(--ink);box-shadow:2px 2px 0 var(--ink)">Fin · ${repoEsc} · ${shaEsc}</div>
        <h2 class="poster">${titleEsc}</h2>
        <div class="note-small mono" id="endMeta"></div>
        <div style="display:flex;gap:10px;margin-top:12px">
          <button id="replayBtn" style="background:var(--accent);color:var(--ink);border-color:var(--ink);box-shadow:3px 3px 0 var(--ink)">Replay film</button>
          <button id="endChaptersBtn" style="background:var(--paper-bright);color:var(--ink);border-color:var(--ink);box-shadow:3px 3px 0 var(--ink)">Chapters</button>
        </div>
      </div>
    </div>
    <div class="caption-bar" id="mobileCaptionBar" style="display:none"><span class="caption-text" id="mobileCaptionText"></span></div>

    <div class="controls">
      <div class="scrubber-wrap">
        <div class="scrubber-track" id="track"><div class="scrubber-fill" id="fill"></div></div>
        <input type="range" id="scrubber" min="0" max="100" step="0.1" value="0" aria-label="Timeline scrubber" />
      </div>
      <div class="ctrl-row">
        <div class="ctrl-group">
          <button id="prevBtn" aria-label="Previous chapter">Prev</button>
          <button id="playBtn" class="primary" aria-label="Play or pause">Play</button>
          <button id="nextBtn" aria-label="Next chapter">Next</button>
          <span class="time mono" id="timeLabel">0:00 / 0:00</span>
        </div>
        <div class="ctrl-group">
          <button id="speedBtn" aria-label="Playback speed">1x</button>
          <button id="muteBtn" aria-label="Toggle mute">Mute</button>
          <div class="style-wrap" id="styleWrap">
            <button id="ccBtn" class="active" aria-label="Toggle captions">CC On</button>
            <button id="styleBtn" aria-label="Subtitle style settings" aria-expanded="false">Style</button>
            <div class="style-popover" id="stylePopover" role="dialog" aria-label="Subtitle style settings">
              <div class="style-head">
                <span class="style-kicker">Subtitle Style</span>
                <button id="resetStyleBtn" style="padding:2px 6px;font-size:9px">Reset</button>
              </div>
              <div class="hc-row">
                <span>High-contrast font</span>
                <button id="hcBtn" role="switch" aria-checked="false" style="padding:4px 8px;font-size:10px">Off</button>
              </div>
              <div>
                <div class="style-kicker" style="margin-bottom:5px">Font Style</div>
                <div class="style-grid-4" id="fontGrid" style="gap:0;border:2px solid var(--ink)"></div>
              </div>
              <div>
                <div class="style-kicker" style="margin-bottom:5px">Color Scheme</div>
                <div class="style-grid-4" id="colorGrid"></div>
              </div>
              <div>
                <div class="style-kicker" style="margin-bottom:5px">Format</div>
                <div class="style-grid-2">
                  <button class="seg-btn" data-fmt="standard">Standard</button>
                  <button class="seg-btn" data-fmt="cinema">Letterbox</button>
                </div>
              </div>
              <div>
                <div class="style-kicker" style="margin-bottom:5px">Size</div>
                <div class="style-grid-4" style="gap:0;border:2px solid var(--ink)">
                  <button class="seg-btn" data-sz="sm">S</button>
                  <button class="seg-btn" data-sz="md">M</button>
                  <button class="seg-btn" data-sz="lg">L</button>
                  <button class="seg-btn" data-sz="xl">XL</button>
                </div>
              </div>
              <div>
                <div class="style-kicker" style="margin-bottom:5px">Backdrop</div>
                <div class="style-grid-3">
                  <button class="seg-btn" data-ct="soft">Soft</button>
                  <button class="seg-btn" data-ct="high">High</button>
                  <button class="seg-btn" data-ct="solid">Solid</button>
                </div>
              </div>
            </div>
          </div>
          <button id="fsBtn" aria-label="Toggle fullscreen">Fullscreen</button>
        </div>
      </div>
    </div>
    <div class="footer-note">
      <span id="voiceNote"></span>
      <span class="mono" style="font-size:10px;letter-spacing:0.08em">Space play · ← → ch · M index · V mute · C captions · R replay · F fullscreen</span>
    </div>
    ${speechNotice}
  </div>

  <div class="drawer-backdrop" id="drawerBackdrop"></div>
  <aside class="drawer" id="chaptersDrawer" aria-label="Chapter index">
    <div class="drawer-head">
      <div>
        <div class="style-kicker mono" style="color:var(--red)">Index</div>
        <div class="poster" style="font-size:24px;color:var(--ink)">${titleEsc}</div>
      </div>
      <button id="closeChaptersBtn" aria-label="Close chapters">Close</button>
    </div>
    <div class="drawer-list" id="chapterList"></div>
  </aside>

  <script id="reel-data" type="application/json">${safeJsonForScript(exportData)}</script>
  <script>
  (function() {
    var data = JSON.parse(document.getElementById('reel-data').textContent);
    var scenes = data.scenes || [];
    var audioClips = data.audioClips || {};
    var audioMode = data.audioMode === 'gemini' ? 'gemini' : 'webspeech';
    var colorSchemes = data.colorSchemes || [];
    var fontFamilies = data.fontFamilies || [];
    var sizeOptions = data.sizeOptions || [];
    var DEFAULT_STYLE = { format: 'standard', size: 'md', contrast: 'high', highContrastMode: false, colorScheme: 'parchment', fontFamily: 'sans', customColor: null };
    var capStyle = Object.assign({}, DEFAULT_STYLE, data.initialCaptionStyle || {});

    var timeline = [];
    var totalDur = 0;
    scenes.forEach(function(s, i) {
      var clip = audioClips[s.id];
      var dur = (audioMode === 'gemini' && clip && clip.durationSeconds > 0)
        ? clip.durationSeconds : Math.max(4, s.estimatedSeconds || 12);
      timeline.push({ idx: i, scene: s, start: totalDur, end: totalDur + dur, dur: dur });
      totalDur += dur;
    });
    if (totalDur <= 0) totalDur = 1;

    var stage = document.getElementById('stage');
    var sceneBody = document.getElementById('sceneBody');
    var sceneProgressFill = document.getElementById('sceneProgressFill');
    var desktopCaptionBar = document.getElementById('desktopCaptionBar');
    var desktopCaptionText = document.getElementById('desktopCaptionText');
    var mobileCaptionBar = document.getElementById('mobileCaptionBar');
    var mobileCaptionText = document.getElementById('mobileCaptionText');
    var endSlate = document.getElementById('endSlate');
    var endMeta = document.getElementById('endMeta');
    var replayBtn = document.getElementById('replayBtn');
    var endChaptersBtn = document.getElementById('endChaptersBtn');
    var track = document.getElementById('track');
    var fill = document.getElementById('fill');
    var scrubber = document.getElementById('scrubber');
    var timeLabel = document.getElementById('timeLabel');
    var playBtn = document.getElementById('playBtn');
    var prevBtn = document.getElementById('prevBtn');
    var nextBtn = document.getElementById('nextBtn');
    var speedBtn = document.getElementById('speedBtn');
    var muteBtn = document.getElementById('muteBtn');
    var ccBtn = document.getElementById('ccBtn');
    var styleWrap = document.getElementById('styleWrap');
    var styleBtn = document.getElementById('styleBtn');
    var stylePopover = document.getElementById('stylePopover');
    var resetStyleBtn = document.getElementById('resetStyleBtn');
    var hcBtn = document.getElementById('hcBtn');
    var fontGrid = document.getElementById('fontGrid');
    var colorGrid = document.getElementById('colorGrid');
    var fsBtn = document.getElementById('fsBtn');
    var chaptersBtn = document.getElementById('chaptersBtn');
    var closeChaptersBtn = document.getElementById('closeChaptersBtn');
    var drawerBackdrop = document.getElementById('drawerBackdrop');
    var chaptersDrawer = document.getElementById('chaptersDrawer');
    var chapterList = document.getElementById('chapterList');
    var voiceNote = document.getElementById('voiceNote');

    voiceNote.textContent = audioMode === 'gemini'
      ? ('Narration: ' + (data.voiceLabel || 'Studio voice'))
      : 'Narration: Browser Web Speech';
    endMeta.textContent = scenes.length + ' chapters · ' + fmt(totalDur);

    scrubber.max = String(totalDur);
    timeline.forEach(function(seg) {
      var m = document.createElement('div');
      m.className = 'marker';
      m.style.left = ((seg.start / totalDur) * 100) + '%';
      track.appendChild(m);
    });

    var speeds = [0.75, 1, 1.25, 1.5];
    var speedIdx = 1;
    var showCaptions = true;
    var isMuted = false;
    var playing = false;
    var globalTime = 0;
    var lastFrame = 0;
    var activeIdx = -1;
    var speechToken = 0;
    var pendingSeek = null;
    var ALLOWED_MIME = { 'audio/wav': true, 'audio/mpeg': true, 'audio/ogg': true, 'audio/webm': true };
    var audio = new Audio();
    audio.addEventListener('loadedmetadata', function() {
      if (pendingSeek !== null) {
        try {
          var target = Math.max(0, Math.min(pendingSeek, isFinite(audio.duration) ? audio.duration : pendingSeek));
          audio.currentTime = target;
        } catch (err) {}
        pendingSeek = null;
      }
    });
    audio.addEventListener('ended', function() {
      if (!playing || audioMode !== 'gemini') return;
      var curSeg = timeline[activeIdx];
      if (!curSeg) return;
      if (curSeg.idx + 1 < timeline.length) {
        jumpTo(timeline[curSeg.idx + 1].start);
      } else {
        globalTime = totalDur;
        setPlaying(false);
        updateCaption(curSeg, curSeg.dur);
        syncChrome();
      }
    });

    function el(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    }

    function fmt(sec) {
      sec = Math.max(0, Math.floor(sec));
      return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    }

    function locate(t) {
      t = Math.max(0, Math.min(t, totalDur));
      for (var i = 0; i < timeline.length; i++) {
        if (t < timeline[i].end || i === timeline.length - 1) {
          return { seg: timeline[i], local: Math.max(0, t - timeline[i].start) };
        }
      }
      return { seg: timeline[0], local: 0 };
    }

    function isMobileView() {
      return window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
    }

    function getColorMeta(key) {
      for (var i = 0; i < colorSchemes.length; i++) {
        if (colorSchemes[i].key === key) return colorSchemes[i];
      }
      return { key: 'parchment', label: 'Parchment', hex: '#ece6d8', softHex: 'rgba(236,230,216,0.78)' };
    }

    function getFontMeta(key) {
      for (var i = 0; i < fontFamilies.length; i++) {
        if (fontFamilies[i].key === key) return fontFamilies[i];
      }
      return { key: 'sans', label: 'Sans', cssFamily: '"Plus Jakarta Sans", sans-serif', letterSpacingDesktop: '0.01em', letterSpacingMobile: '0.01em', defaultWeight: 400, highContrastWeight: 600 };
    }

    function getSizeMeta(key) {
      for (var i = 0; i < sizeOptions.length; i++) {
        if (sizeOptions[i].key === key) return sizeOptions[i];
      }
      return { key: 'md', desktopPx: '13.5px', mobilePx: '13px' };
    }

    function hexToRgba(hex, alpha) {
      var r = parseInt(hex.slice(1, 3), 16);
      var g = parseInt(hex.slice(3, 5), 16);
      var b = parseInt(hex.slice(5, 7), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
    }

    function isValidHex(raw) {
      return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw.trim());
    }

    function applyCaptionStyle() {
      var meta = getColorMeta(capStyle.colorScheme);
      var fontMeta = getFontMeta(capStyle.fontFamily);
      var sizeMeta = getSizeMeta(capStyle.size);
      var useFull = capStyle.highContrastMode || capStyle.contrast !== 'soft';
      var customHex = isValidHex(capStyle.customColor) ? capStyle.customColor.trim().toLowerCase() : null;
      var ink = customHex
        ? (useFull ? customHex : hexToRgba(customHex, 0.82))
        : (useFull ? meta.hex : meta.softHex);
      var weight = String(capStyle.highContrastMode ? fontMeta.highContrastWeight : fontMeta.defaultWeight);
      var hcShadow = '0 1px 2px rgba(0,0,0,1), 0 0 8px rgba(0,0,0,0.9)';
      var isCinema = capStyle.format === 'cinema';

      desktopCaptionBar.className = 'caption-bar' + (isCinema ? ' cinema' : '');
      mobileCaptionBar.className = 'caption-bar' + (isCinema ? ' cinema' : '');

      var cinemaBg = capStyle.highContrastMode ? 'rgba(0,0,0,0.92)'
        : (capStyle.contrast === 'soft' ? 'rgba(13,12,10,0.56)'
          : (capStyle.contrast === 'solid' ? 'rgba(7,6,5,0.96)' : 'rgba(10,9,7,0.80)'));
      var boxBg = capStyle.highContrastMode ? 'rgba(0,0,0,0.95)'
        : (capStyle.contrast === 'soft' ? 'rgba(13,12,10,0.62)'
          : (capStyle.contrast === 'solid' ? 'rgba(6,5,4,0.98)' : 'rgba(13,12,10,0.88)'));

      desktopCaptionBar.style.backgroundColor = isCinema ? cinemaBg : 'transparent';
      desktopCaptionBar.style.borderTopColor = isCinema
        ? (capStyle.highContrastMode ? 'rgba(255,255,255,0.30)' : 'rgba(236,230,216,0.14)')
        : 'transparent';
      desktopCaptionText.style.color = ink;
      desktopCaptionText.style.fontFamily = fontMeta.cssFamily;
      desktopCaptionText.style.fontSize = sizeMeta.desktopPx;
      desktopCaptionText.style.fontWeight = weight;
      desktopCaptionText.style.letterSpacing = fontMeta.letterSpacingDesktop;
      desktopCaptionText.style.textTransform = fontMeta.uppercase ? 'uppercase' : 'none';
      desktopCaptionText.style.backgroundColor = isCinema ? 'transparent' : boxBg;
      desktopCaptionText.style.textShadow = capStyle.highContrastMode ? hcShadow : (isCinema ? '0 1px 3px rgba(0,0,0,0.9)' : 'none');

      mobileCaptionBar.style.backgroundColor = isCinema ? cinemaBg : '#0d0c0a';
      mobileCaptionText.style.color = ink;
      mobileCaptionText.style.fontFamily = fontMeta.cssFamily;
      mobileCaptionText.style.fontSize = sizeMeta.mobilePx;
      mobileCaptionText.style.fontWeight = weight;
      mobileCaptionText.style.letterSpacing = fontMeta.letterSpacingMobile;
      mobileCaptionText.style.textTransform = fontMeta.uppercase ? 'uppercase' : 'none';
      mobileCaptionText.style.backgroundColor = (!isCinema && (capStyle.highContrastMode || capStyle.contrast === 'solid')) ? 'rgba(0,0,0,0.94)' : 'transparent';
      mobileCaptionText.style.textShadow = capStyle.highContrastMode ? hcShadow : 'none';

      hcBtn.textContent = capStyle.highContrastMode ? 'On' : 'Off';
      hcBtn.className = capStyle.highContrastMode ? 'active' : '';
      hcBtn.setAttribute('aria-checked', capStyle.highContrastMode ? 'true' : 'false');

      Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-fmt]'), function(b) {
        b.className = 'seg-btn' + (b.getAttribute('data-fmt') === capStyle.format ? ' sel' : '');
      });
      Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-sz]'), function(b) {
        b.className = 'seg-btn' + (b.getAttribute('data-sz') === capStyle.size ? ' sel' : '');
      });
      Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-ct]'), function(b) {
        b.className = 'seg-btn' + (b.getAttribute('data-ct') === capStyle.contrast ? ' sel' : '');
      });
      Array.prototype.forEach.call(fontGrid.querySelectorAll('[data-font]'), function(b) {
        b.className = 'seg-btn' + (b.getAttribute('data-font') === capStyle.fontFamily ? ' sel' : '');
      });
      Array.prototype.forEach.call(colorGrid.querySelectorAll('[data-color]'), function(b) {
        b.className = 'swatch-btn' + (!customHex && b.getAttribute('data-color') === capStyle.colorScheme ? ' sel' : '');
      });
    }

    function buildFontButtons() {
      fontGrid.textContent = '';
      fontFamilies.forEach(function(ff) {
        var b = el('button', 'seg-btn', ff.label);
        b.setAttribute('data-font', ff.key);
        b.style.fontFamily = ff.cssFamily;
        b.addEventListener('click', function() {
          capStyle.fontFamily = ff.key;
          showCaptions = true;
          ccBtn.textContent = 'CC On';
          ccBtn.className = 'active';
          applyCaptionStyle();
        });
        fontGrid.appendChild(b);
      });
    }

    function buildColorSwatches() {
      colorGrid.textContent = '';
      colorSchemes.forEach(function(cs) {
        var b = el('button', 'swatch-btn');
        b.setAttribute('data-color', cs.key);
        b.setAttribute('aria-label', cs.ariaLabel || cs.label);
        var sw = el('span', 'swatch-bar');
        sw.style.backgroundColor = cs.hex;
        b.appendChild(sw);
        b.appendChild(el('span', '', cs.label));
        b.addEventListener('click', function() {
          capStyle.colorScheme = cs.key;
          capStyle.customColor = null;
          showCaptions = true;
          ccBtn.textContent = 'CC On';
          ccBtn.className = 'active';
          applyCaptionStyle();
          var loc = locate(globalTime);
          updateCaption(loc.seg, loc.local);
        });
        colorGrid.appendChild(b);
      });
      var pickerWrap = el('label', 'swatch-btn');
      pickerWrap.style.cursor = 'pointer';
      var picker = document.createElement('input');
      picker.type = 'color';
      picker.setAttribute('aria-label', 'Custom subtitle color');
      picker.style.width = '100%';
      picker.style.height = '12px';
      picker.style.border = 'none';
      picker.style.padding = '0';
      picker.value = isValidHex(capStyle.customColor) ? capStyle.customColor : getColorMeta(capStyle.colorScheme).hex;
      picker.addEventListener('input', function() {
        if (isValidHex(picker.value)) {
          capStyle.customColor = picker.value.toLowerCase();
          showCaptions = true;
          ccBtn.textContent = 'CC On';
          ccBtn.className = 'active';
          applyCaptionStyle();
        }
      });
      pickerWrap.appendChild(picker);
      pickerWrap.appendChild(el('span', '', 'Custom'));
      colorGrid.appendChild(pickerWrap);
    }

    function renderChapterList() {
      chapterList.textContent = '';
      timeline.forEach(function(seg) {
        var row = el('button', 'chapter-row' + (seg.idx === activeIdx ? ' cur' : ''));
        row.appendChild(el('span', 'num mono', String(seg.idx + 1).padStart(2, '0')));
        row.appendChild(el('span', 'ctitle poster', seg.scene.chapterTitle));
        row.appendChild(el('span', 'ctime mono', fmt(seg.start)));
        row.addEventListener('click', function() {
          jumpTo(seg.start);
          toggleChapters(false);
        });
        chapterList.appendChild(row);
      });
    }

    function toggleChapters(open) {
      var next = typeof open === 'boolean' ? open : !chaptersDrawer.classList.contains('open');
      if (next) {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(function() {});
        }
        renderChapterList();
        chaptersDrawer.classList.add('open');
        drawerBackdrop.classList.add('open');
      } else {
        chaptersDrawer.classList.remove('open');
        drawerBackdrop.classList.remove('open');
      }
    }

    function layoutGraph(nodes, edges) {
      var capped = nodes.slice(0, 12);
      var idSet = {};
      capped.forEach(function(n) { idSet[n.id] = true; });
      var validEdges = edges.filter(function(e) { return idSet[e.from] && idSet[e.to] && e.from !== e.to; });
      var inDeg = {};
      capped.forEach(function(n) { inDeg[n.id] = 0; });
      validEdges.forEach(function(e) { inDeg[e.to] = (inDeg[e.to] || 0) + 1; });
      var layers = [];
      var placed = {};
      var queue = capped.filter(function(n) { return (inDeg[n.id] || 0) === 0; }).map(function(n) { return n.id; });
      if (queue.length === 0 && capped[0]) queue.push(capped[0].id);
      while (queue.length > 0) {
        layers.push(queue.slice());
        var next = [];
        queue.forEach(function(u) {
          placed[u] = true;
          validEdges.forEach(function(e) {
            if (e.from === u && !placed[e.to] && next.indexOf(e.to) === -1) next.push(e.to);
          });
        });
        queue = next;
      }
      var leftover = capped.filter(function(n) { return !placed[n.id]; }).map(function(n) { return n.id; });
      if (leftover.length) layers.push(leftover);
      var W = 900, H = 260;
      var pos = {};
      var colW = W / Math.max(1, layers.length);
      layers.forEach(function(col, ci) {
        var rowH = H / Math.max(1, col.length);
        col.forEach(function(id, ri) {
          pos[id] = { x: ci * colW + colW / 2, y: ri * rowH + rowH / 2 };
        });
      });
      return { nodes: capped, edges: validEdges, pos: pos, W: W, H: H };
    }

    var lastSceneRenderKey = '';
    function getSceneRenderKey(seg, progress) {
      var v = (seg && seg.scene && seg.scene.visual) || {};
      if (v.type === 'code_focus') {
        var hls = v.highlights || [];
        var activeHlIdx = hls.length ? Math.min(hls.length - 1, Math.floor(progress * hls.length)) : -1;
        return seg.idx + ':cf:' + activeHlIdx;
      }
      if (v.type === 'request_flow') {
        var steps = v.steps || [];
        var activeStepIdx = steps.length ? Math.min(steps.length - 1, Math.floor(progress * steps.length)) : -1;
        return seg.idx + ':rf:' + activeStepIdx;
      }
      if (v.type === 'architecture' || v.type === 'dependency_map') {
        return seg.idx + ':g:' + (progress > 0.35 ? '1' : '0');
      }
      return String(seg ? seg.idx : -1);
    }

    function renderSceneIfChanged(seg, progress) {
      var key = getSceneRenderKey(seg, progress);
      if (key === lastSceneRenderKey) return;
      renderScene(seg, progress);
    }

    var SCENE_THEME = {
      architecture: { bg: '#134179', fg: '#f5efe1' },
      dependency_map: { bg: '#134179', fg: '#f5efe1' },
      code_focus: { bg: '#141311', fg: '#e6a829' },
      file_tree: { bg: '#0e7a4d', fg: '#f5efe1' },
      stats: { bg: '#0e7a4d', fg: '#f5efe1' },
      request_flow: { bg: '#d96d27', fg: '#f5efe1' },
      timeline: { bg: '#e6a829', fg: '#141311' },
      gotchas: { bg: '#b83227', fg: '#f5efe1' },
      text_fallback: { bg: '#58498e', fg: '#f5efe1' }
    };

    function renderScene(seg, progress) {
      lastSceneRenderKey = getSceneRenderKey(seg, progress);
      sceneBody.textContent = '';
      var s = seg.scene;
      var v = s.visual || {};
      var th = SCENE_THEME[v.type] || { bg: '#134179', fg: '#f5efe1' };
      var head = el('div', 'scene-head');
      var headLeft = el('div', 'scene-head-left');
      var kicker = el('div', 'chapter-kicker mono', 'Ch ' + String(seg.idx + 1).padStart(2, '0') + ' / ' + String(timeline.length).padStart(2, '0'));
      kicker.style.backgroundColor = th.bg;
      kicker.style.color = th.fg;
      headLeft.appendChild(kicker);
      headLeft.appendChild(el('h2', 'chapter-title poster', s.chapterTitle));
      head.appendChild(headLeft);
      var badge = el('span', 'scene-type-badge mono', (v.type || 'scene').replace(/_/g, ' '));
      badge.style.backgroundColor = th.bg;
      badge.style.color = th.fg;
      head.appendChild(badge);
      sceneBody.appendChild(head);
      var area = el('div', 'content-area');

      if (v.type === 'code_focus') {
        var wrap = el('div', 'code-box mono');
        var chead = el('div', 'code-head');
        chead.appendChild(el('span', '', v.path || ''));
        chead.appendChild(el('span', '', 'Lines ' + v.startLine + '-' + v.endLine));
        wrap.appendChild(chead);
        var clines = el('div', 'code-lines');
        var lines = (v.excerpt || '').split('\\n');
        var hls = v.highlights || [];
        var activeHl = hls.length ? hls[Math.min(hls.length - 1, Math.floor(progress * hls.length))] : null;
        lines.forEach(function(ln, i) {
          var lineNo = (v.startLine || 1) + i;
          var isHl = activeHl && lineNo >= activeHl.startLine && lineNo <= activeHl.endLine;
          var row = el('div', 'code-line' + (isHl ? ' hl' : ''));
          row.appendChild(el('span', 'ln', lineNo));
          row.appendChild(el('span', '', ln));
          clines.appendChild(row);
        });
        wrap.appendChild(clines);
        if (activeHl) {
          wrap.appendChild(el('div', 'code-caption', activeHl.caption));
        }
        area.appendChild(wrap);
      } else if (v.type === 'architecture' || v.type === 'dependency_map') {
        var rawNodes = v.type === 'architecture'
          ? (v.nodes || [])
          : (v.modulePaths || []).map(function(p) { return { id: p, label: p.split('/').pop() || p }; });
        var rawEdges = v.edges || [];
        var g = layoutGraph(rawNodes, rawEdges);
        var svgNS = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
        svg.style.width = '100%'; svg.style.height = '100%';
        var kindPalette = { entry: '#b83227', router: '#134179', service: '#134179', store: '#0e7a4d', util: '#e6a829', config: '#e6a829', external: '#58498e', group: '#58498e' };
        g.edges.forEach(function(e, eIdx) {
          var a = g.pos[e.from], b = g.pos[e.to];
          if (!a || !b) return;
          var p = document.createElementNS(svgNS, 'path');
          if (a.x < b.x) {
            var x1 = a.x + 66, x2 = b.x - 66;
            var mx = (x1 + x2) / 2;
            p.setAttribute('d', 'M ' + x1 + ' ' + a.y + ' C ' + mx + ' ' + a.y + ', ' + mx + ' ' + b.y + ', ' + x2 + ' ' + b.y);
          } else {
            var below = eIdx % 2 === 1;
            var sy = below ? a.y + 18 : a.y - 18;
            var ey = below ? b.y + 18 : b.y - 18;
            var bend = below
              ? Math.min(g.H - 6, Math.max(a.y, b.y) + 52 + (eIdx % 3) * 8)
              : Math.max(6, Math.min(a.y, b.y) - 52 - (eIdx % 3) * 8);
            p.setAttribute('d', 'M ' + a.x + ' ' + sy + ' C ' + a.x + ' ' + bend + ', ' + b.x + ' ' + bend + ', ' + b.x + ' ' + ey);
            p.setAttribute('stroke-dasharray', '4 3');
          }
          p.setAttribute('fill', 'none');
          p.setAttribute('stroke', progress > 0.35 ? '#b83227' : '#134179');
          p.setAttribute('stroke-opacity', '0.9');
          p.setAttribute('stroke-width', progress > 0.35 ? '2.2' : '1.7');
          svg.appendChild(p);
        });
        g.nodes.forEach(function(n) {
          var c = g.pos[n.id];
          if (!c) return;
          var sh = document.createElementNS(svgNS, 'rect');
          sh.setAttribute('x', c.x - 63); sh.setAttribute('y', c.y - 15);
          sh.setAttribute('width', 132); sh.setAttribute('height', 36);
          sh.setAttribute('fill', '#141311');
          svg.appendChild(sh);
          var r = document.createElementNS(svgNS, 'rect');
          r.setAttribute('x', c.x - 66); r.setAttribute('y', c.y - 18);
          r.setAttribute('width', 132); r.setAttribute('height', 36);
          r.setAttribute('fill', '#f5efe1'); r.setAttribute('stroke', '#141311');
          r.setAttribute('stroke-width', '1.8');
          svg.appendChild(r);
          var strip = document.createElementNS(svgNS, 'rect');
          strip.setAttribute('x', c.x - 65); strip.setAttribute('y', c.y - 17);
          strip.setAttribute('width', 130); strip.setAttribute('height', 5);
          strip.setAttribute('fill', kindPalette[n.kind] || '#134179');
          svg.appendChild(strip);
          var t = document.createElementNS(svgNS, 'text');
          t.setAttribute('x', c.x); t.setAttribute('y', c.y + 6);
          t.setAttribute('text-anchor', 'middle');
          t.setAttribute('fill', '#141311');
          t.setAttribute('font-size', '11');
          t.setAttribute('font-weight', '700');
          t.setAttribute('font-family', 'JetBrains Mono, monospace');
          t.textContent = (n.label || n.id).slice(0, 18);
          svg.appendChild(t);
        });
        area.appendChild(svg);
      } else if (v.type === 'request_flow') {
        var row = el('div', 'flow-row');
        var steps = v.steps || [];
        var active = Math.min(steps.length - 1, Math.floor(progress * steps.length));
        steps.forEach(function(st, i) {
          var card = el('div', 'flow-step' + (i === active ? ' active' : ''));
          card.appendChild(el('div', 'mono step-sym', st.symbol));
          card.appendChild(el('div', 'mono step-path', st.path));
          card.appendChild(el('div', 'step-desc', st.description));
          row.appendChild(card);
        });
        area.appendChild(row);
      } else if (v.type === 'file_tree') {
        var list = el('div', 'tree-list');
        (v.highlightedPaths || []).forEach(function(hp) {
          var item = el('div', 'tree-item');
          item.appendChild(el('div', 'mono tree-path', hp.path));
          item.appendChild(el('div', 'note-small', hp.note));
          list.appendChild(item);
        });
        area.appendChild(list);
      } else if (v.type === 'timeline') {
        var row = el('div', 'flow-row');
        (v.milestones || []).forEach(function(m, mi) {
          var card = el('div', 'flow-step' + (mi === 0 ? ' active' : ''));
          card.appendChild(el('div', 'mono step-sym', m.sha + (m.date ? ' · ' + m.date.slice(0, 10) : '')));
          card.appendChild(el('div', 'step-desc', m.message || ''));
          card.appendChild(el('div', 'note-small', m.caption));
          row.appendChild(card);
        });
        area.appendChild(row);
      } else if (v.type === 'stats') {
        var grid = el('div', 'stats-grid');
        var st = data.stats || {};
        var statColors = ['#b83227', '#0e7a4d', '#134179', '#e6a829'];
        [['Files in tree', st.totalFilesInTree], ['Lines packed', st.totalLinesPacked], ['Commits read', st.commitCount], ['Import edges', st.dependencyEdgeCount]].forEach(function(pair, si) {
          var box = el('div', 'stat-card');
          box.style.borderTopColor = statColors[si % statColors.length];
          var sk = el('div', 'mono', pair[0]);
          sk.style.fontSize = '9.5px'; sk.style.fontWeight = '700'; sk.style.textTransform = 'uppercase'; sk.style.letterSpacing = '0.14em'; sk.style.color = '#5c574d';
          box.appendChild(sk);
          box.appendChild(el('div', 'stat-val poster', pair[1] !== undefined ? pair[1] : '—'));
          grid.appendChild(box);
        });
        area.appendChild(grid);
      } else if (v.type === 'gotchas') {
        var ggrid = el('div', 'gotchas-grid');
        (v.items || []).forEach(function(it, i) {
          var box = el('div', 'gotcha-item');
          var gk = el('div', 'chapter-kicker mono', 'Gotcha ' + (i + 1));
          gk.style.backgroundColor = '#b83227'; gk.style.color = '#f5efe1';
          box.appendChild(gk);
          box.appendChild(el('div', 'gotcha-title poster', it.title));
          box.appendChild(el('div', 'note-small', it.detail));
          ggrid.appendChild(box);
        });
        if (v.improvement) {
          var imp = el('div', 'gotcha-item imp');
          var ik = el('div', 'chapter-kicker mono', "What I'd improve");
          ik.style.backgroundColor = '#0e7a4d'; ik.style.color = '#f5efe1';
          imp.appendChild(ik);
          imp.appendChild(el('div', 'gotcha-title poster', v.improvement.title));
          imp.appendChild(el('div', 'note-small', v.improvement.detail));
          ggrid.appendChild(imp);
        }
        area.appendChild(ggrid);
      } else {
        area.appendChild(el('p', 'fallback-card serif', (v.summary || s.narration || '')));
      }

      sceneBody.appendChild(area);
    }

    function splitSentences(raw) {
      var cleaned = (raw || '').replace(/\\s+/g, ' ').trim();
      if (!cleaned) return [];
      var out = [], buf = '';
      for (var i = 0; i < cleaned.length; i++) {
        var ch = cleaned[i];
        buf += ch;
        if (ch !== '.' && ch !== '!' && ch !== '?') continue;
        var next = cleaned[i + 1];
        if (next === '.' || next === '!' || next === '?') continue;
        if (next !== undefined && next !== ' ') continue;
        var t = buf.trim();
        var lw = (t.split(' ').pop() || '').toLowerCase();
        if (lw === 'e.g.' || lw === 'i.e.' || lw === 'vs.' || lw === 'mr.' || lw === 'dr.' || lw === 'no.') continue;
        if (/[A-Za-z0-9]/.test(t)) out.push(t);
        buf = '';
      }
      var rem = buf.trim();
      if (rem && /[A-Za-z0-9]/.test(rem)) out.push(rem);
      return out.length ? out : [cleaned];
    }

    function updateCaption(seg, local) {
      var mobile = isMobileView();
      var ended = !playing && globalTime >= totalDur - 0.1;
      if (!showCaptions || ended || !seg) {
        desktopCaptionBar.style.display = 'none';
        mobileCaptionBar.style.display = 'none';
        return;
      }
      var sentences = splitSentences(seg.scene.narration || '');
      var pick = '';
      if (sentences.length) {
        var total = sentences.reduce(function(sum, s) { return sum + Math.max(8, s.length); }, 0);
        var ratio = Math.max(0, Math.min(1, local / Math.max(1, seg.dur)));
        var acc = 0;
        pick = sentences[0];
        for (var i = 0; i < sentences.length; i++) {
          var w = Math.max(8, sentences[i].length) / total;
          if (ratio <= acc + w || i === sentences.length - 1) { pick = sentences[i]; break; }
          acc += w;
        }
      }
      if (desktopCaptionText.textContent !== pick) {
        desktopCaptionText.textContent = pick;
        mobileCaptionText.textContent = pick;
        desktopCaptionText.classList.remove('caption-cue-enter');
        mobileCaptionText.classList.remove('caption-cue-enter');
        void desktopCaptionText.offsetWidth;
        desktopCaptionText.classList.add('caption-cue-enter');
        mobileCaptionText.classList.add('caption-cue-enter');
      }
      desktopCaptionBar.style.display = mobile ? 'none' : 'block';
      mobileCaptionBar.style.display = mobile ? 'block' : 'none';
    }

    function startSceneAudio(seg, local) {
      if (audioMode === 'gemini') {
        var clip = audioClips[seg.scene.id];
        if (!clip || !clip.audioBase64 || !ALLOWED_MIME[clip.mimeType]) {
          audio.pause();
          return;
        }
        var targetSrc = 'data:' + clip.mimeType + ';base64,' + clip.audioBase64;
        var seekTarget = Math.min(Math.max(0, local), clip.durationSeconds || local);
        if (audio.src !== targetSrc) {
          pendingSeek = seekTarget;
          audio.src = targetSrc;
        } else {
          pendingSeek = null;
          try { audio.currentTime = seekTarget; } catch (err) {}
        }
        audio.muted = isMuted;
        audio.playbackRate = speeds[speedIdx];
        audio.play().catch(function() {});
      } else if ('speechSynthesis' in window) {
        if (isMuted) return;
        var token = ++speechToken;
        window.speechSynthesis.cancel();
        var utter = new SpeechSynthesisUtterance(seg.scene.narration);
        utter.rate = speeds[speedIdx];
        utter.onend = function() {
          if (token !== speechToken || !playing) return;
          if (seg.idx + 1 < timeline.length) {
            jumpTo(timeline[seg.idx + 1].start);
          } else {
            globalTime = totalDur;
            setPlaying(false);
            syncChrome();
          }
        };
        utter.onerror = function() {
          if (token !== speechToken) return;
        };
        window.speechSynthesis.speak(utter);
      }
    }

    function stopAudio() {
      speechToken += 1;
      pendingSeek = null;
      audio.pause();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    }

    function setPlaying(next) {
      if (!timeline.length) return;
      playing = next;
      playBtn.textContent = playing ? 'Pause' : 'Play';
      if (playing) {
        if (globalTime >= totalDur - 0.1) globalTime = 0;
        lastFrame = performance.now();
        var loc = locate(globalTime);
        activeIdx = loc.seg.idx;
        startSceneAudio(loc.seg, loc.local);
        syncChrome();
        requestAnimationFrame(tick);
      } else {
        stopAudio();
        syncChrome();
      }
    }

    function jumpTo(t) {
      if (!timeline.length) return;
      globalTime = Math.max(0, Math.min(t, totalDur));
      var loc = locate(globalTime);
      activeIdx = loc.seg.idx;
      var prog = loc.local / Math.max(1, loc.seg.dur);
      renderSceneIfChanged(loc.seg, prog);
      sceneProgressFill.style.width = Math.min(100, Math.max(0, prog * 100)) + '%';
      updateCaption(loc.seg, loc.local);
      syncChrome();
      if (playing) startSceneAudio(loc.seg, loc.local);
    }

    function syncChrome() {
      var ended = !playing && timeline.length > 0 && globalTime >= totalDur - 0.1;
      fill.style.width = ((globalTime / totalDur) * 100) + '%';
      scrubber.value = String(globalTime);
      timeLabel.textContent = fmt(globalTime) + ' / ' + fmt(totalDur);
      endSlate.className = ended ? 'end-slate open' : 'end-slate';
    }

    function tick(now) {
      if (!playing) return;
      var rawDt = Math.min(0.25, Math.max(0, (now - lastFrame) / 1000));
      var dt = rawDt * speeds[speedIdx];
      lastFrame = now;

      if (audioMode === 'gemini' && !audio.paused && audio.readyState >= 2 && pendingSeek === null) {
        var curSeg = timeline[activeIdx] || timeline[0];
        if (curSeg && audio.currentTime < curSeg.dur) {
          globalTime = Math.min(totalDur, curSeg.start + audio.currentTime);
        } else {
          globalTime = Math.min(totalDur, globalTime + dt);
        }
      } else if (audioMode === 'webspeech' && !isMuted && 'speechSynthesis' in window) {
        var wsSeg = timeline[activeIdx] || timeline[0];
        var cap = wsSeg ? Math.max(wsSeg.start, wsSeg.end - Math.max(0.1, wsSeg.dur * 0.02)) : totalDur;
        globalTime = Math.min(cap, globalTime + dt);
      } else {
        globalTime = Math.min(totalDur, globalTime + dt);
      }

      var loc = locate(globalTime);
      if (loc.seg.idx !== activeIdx) {
        activeIdx = loc.seg.idx;
        if (audioMode === 'gemini') startSceneAudio(loc.seg, loc.local);
      }
      var prog = loc.local / Math.max(1, loc.seg.dur);
      renderSceneIfChanged(loc.seg, prog);
      sceneProgressFill.style.width = Math.min(100, Math.max(0, prog * 100)) + '%';
      updateCaption(loc.seg, loc.local);
      syncChrome();
      if (globalTime >= totalDur && (audioMode !== 'webspeech' || isMuted)) {
        setPlaying(false);
        return;
      }
      requestAnimationFrame(tick);
    }

    playBtn.addEventListener('click', function() { setPlaying(!playing); });
    replayBtn.addEventListener('click', function() { globalTime = 0; setPlaying(true); });
    endChaptersBtn.addEventListener('click', function() { toggleChapters(true); });
    chaptersBtn.addEventListener('click', function() { toggleChapters(); });
    closeChaptersBtn.addEventListener('click', function() { toggleChapters(false); });
    drawerBackdrop.addEventListener('click', function() { toggleChapters(false); });

    prevBtn.addEventListener('click', function() {
      if (!timeline.length) return;
      var loc = locate(globalTime);
      jumpTo(timeline[Math.max(0, loc.seg.idx - 1)].start);
    });
    nextBtn.addEventListener('click', function() {
      if (!timeline.length) return;
      var loc = locate(globalTime);
      jumpTo(timeline[Math.min(timeline.length - 1, loc.seg.idx + 1)].start);
    });
    speedBtn.addEventListener('click', function() {
      speedIdx = (speedIdx + 1) % speeds.length;
      speedBtn.textContent = speeds[speedIdx] + 'x';
      audio.playbackRate = speeds[speedIdx];
    });
    muteBtn.addEventListener('click', function() {
      isMuted = !isMuted;
      audio.muted = isMuted;
      muteBtn.textContent = isMuted ? 'Muted' : 'Mute';
      muteBtn.className = isMuted ? 'active' : '';
      if (isMuted && audioMode === 'webspeech' && 'speechSynthesis' in window) {
        speechToken += 1;
        window.speechSynthesis.cancel();
      } else if (!isMuted && audioMode === 'webspeech' && playing) {
        var loc = locate(globalTime);
        startSceneAudio(loc.seg, loc.local);
      }
    });
    ccBtn.addEventListener('click', function() {
      showCaptions = !showCaptions;
      ccBtn.textContent = showCaptions ? 'CC On' : 'CC Off';
      ccBtn.className = showCaptions ? 'active' : '';
      if (!timeline.length) return;
      var loc = locate(globalTime);
      updateCaption(loc.seg, loc.local);
    });
    styleBtn.addEventListener('click', function() {
      var open = stylePopover.classList.toggle('open');
      styleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('mousedown', function(e) {
      if (stylePopover.classList.contains('open') && !styleWrap.contains(e.target)) {
        stylePopover.classList.remove('open');
        styleBtn.setAttribute('aria-expanded', 'false');
      }
    });
    hcBtn.addEventListener('click', function() {
      capStyle.highContrastMode = !capStyle.highContrastMode;
      applyCaptionStyle();
    });
    resetStyleBtn.addEventListener('click', function() {
      capStyle = Object.assign({}, DEFAULT_STYLE);
      applyCaptionStyle();
    });
    Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-fmt]'), function(b) {
      b.addEventListener('click', function() {
        capStyle.format = b.getAttribute('data-fmt');
        applyCaptionStyle();
      });
    });
    Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-sz]'), function(b) {
      b.addEventListener('click', function() {
        capStyle.size = b.getAttribute('data-sz');
        applyCaptionStyle();
      });
    });
    Array.prototype.forEach.call(stylePopover.querySelectorAll('[data-ct]'), function(b) {
      b.addEventListener('click', function() {
        capStyle.contrast = b.getAttribute('data-ct');
        applyCaptionStyle();
      });
    });
    fsBtn.addEventListener('click', function() {
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen().catch(function() {});
      } else if (stage.requestFullscreen) {
        stage.requestFullscreen().catch(function() {});
      }
    });
    scrubber.addEventListener('input', function() { jumpTo(parseFloat(scrubber.value) || 0); });
    window.addEventListener('resize', function() {
      if (!timeline.length) return;
      var loc = locate(globalTime);
      updateCaption(loc.seg, loc.local);
    });
    window.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        if (stylePopover.classList.contains('open')) {
          stylePopover.classList.remove('open');
          styleBtn.setAttribute('aria-expanded', 'false');
        } else if (chaptersDrawer.classList.contains('open')) {
          toggleChapters(false);
        }
        return;
      }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
      else if (e.code === 'ArrowLeft') prevBtn.click();
      else if (e.code === 'ArrowRight') nextBtn.click();
      else if (e.key === 'm' || e.key === 'M') toggleChapters();
      else if (e.key === 'v' || e.key === 'V') muteBtn.click();
      else if (e.key === 'c' || e.key === 'C') ccBtn.click();
      else if (e.key === 'r' || e.key === 'R') {
        if (!playing && timeline.length > 0 && globalTime >= totalDur - 0.15) {
          globalTime = 0;
          setPlaying(true);
        }
      }
      else if (e.key === 'f' || e.key === 'F') fsBtn.click();
    });

    buildFontButtons();
    buildColorSwatches();
    applyCaptionStyle();
    jumpTo(0);
  })();
  </script>
</body>
</html>`;
}

export async function downloadStandaloneHtml(
  film: FilmPayload,
  initialCaptionStyle?: CaptionStyleSettings,
): Promise<void> {
  let preparedFilm = film;
  if (film.audioMode === 'gemini') {
    const entries = Object.entries(film.audioClips);
    const needsFetch = entries.some(([, c]) => !c.audioBase64 && c.audioUrl);
    if (needsFetch) {
      const nextClips: FilmPayload['audioClips'] = { ...film.audioClips };
      await Promise.all(
        entries.map(async ([key, clip]) => {
          if (clip.audioBase64 || !clip.audioUrl || !clip.audioUrl.startsWith('/') || clip.audioUrl.startsWith('//') || clip.audioUrl.includes('..')) return;
          try {
            const res = await fetch(clip.audioUrl);
            if (!res.ok) return;
            const buf = await res.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            nextClips[key] = { ...clip, audioBase64: btoa(binary) };
          } catch {
            // Keep clip metadata even if offline fetch fails
          }
        }),
      );
      preparedFilm = { ...film, audioClips: nextClips };
    }
  }
  const html = buildStandaloneHtml(preparedFilm, initialCaptionStyle);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(film.meta.fullName)}-reel.html`);
}
