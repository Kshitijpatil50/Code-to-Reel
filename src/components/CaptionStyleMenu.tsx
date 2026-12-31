import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  CAPTION_COLOR_SCHEMES,
  CAPTION_FONT_FAMILIES,
  CAPTION_SIZE_OPTIONS,
  DEFAULT_CAPTION_STYLE,
  getCaptionPresentation,
  isDefaultCaptionStyle,
  normalizeHexColor,
  type CaptionContrast,
  type CaptionFormat,
  type CaptionStyleSettings,
} from '../lib/captionStyle';

interface CaptionStyleMenuProps {
  value: CaptionStyleSettings;
  sampleText?: string;
  onChange: (next: CaptionStyleSettings) => void;
  onClose: () => void;
}

const FORMAT_OPTIONS: Array<{ key: CaptionFormat; label: string }> = [
  { key: 'standard', label: 'Standard' },
  { key: 'cinema', label: 'Letterbox' },
];

const CONTRAST_OPTIONS: Array<{ key: CaptionContrast; label: string }> = [
  { key: 'soft', label: 'Soft' },
  { key: 'high', label: 'High' },
  { key: 'solid', label: 'Solid' },
];

export function CaptionStyleMenu({
  value,
  sampleText,
  onChange,
  onClose,
}: CaptionStyleMenuProps) {
  const preview = getCaptionPresentation(value);
  const customized = !isDefaultCaptionStyle(value);
  const [previewTick, setPreviewTick] = useState(0);
  const [hexDraft, setHexDraft] = useState<string>(value.customColor ?? preview.baseHex);

  useEffect(() => {
    setHexDraft(value.customColor ?? preview.baseHex);
  }, [preview.baseHex, value.customColor]);

  // Replay the subtle cue animation whenever key visual attributes change
  useEffect(() => {
    setPreviewTick((t) => t + 1);
  }, [value.fontFamily, value.size, value.colorScheme, value.customColor, value.format, value.contrast, value.highContrastMode]);

  const rawLine =
    sampleText && sampleText.trim().length > 0
      ? sampleText.trim()
      : 'A quiet tour of how the code works.';
  const previewLine =
    rawLine.length > 78
      ? `${rawLine.slice(0, 78).replace(/\s+\S*$/, '')}…`
      : rawLine;

  const updateHexInput = (raw: string) => {
    const cleaned = raw.startsWith('#') ? raw : `#${raw}`;
    setHexDraft(cleaned);
    const valid = normalizeHexColor(cleaned);
    if (valid) {
      onChange({ ...value, customColor: valid });
    }
  };

  return (
    <div
      data-testid="caption-customizer-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#141311]/60"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Subtitle customization overlay"
        className="relative w-full max-w-[540px] max-h-[92vh] overflow-hidden paper-cream-plain text-[#141311] border-[3px] border-[#141311] zine-shadow-lg flex flex-col text-left"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-b-[3px] border-[#141311] bg-[#e6a829]">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-poster text-[21px] sm:text-[23px] leading-none uppercase tracking-[0.03em] text-[#141311]">
              Subtitle Studio
            </h2>
            <span className="hidden sm:inline-block font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#141311]/80">
              Live style
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {customized && (
              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_CAPTION_STYLE })}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#f5efe1] text-[#b83227] border-2 border-[#141311] text-[10px] font-bold uppercase tracking-[0.12em] hover:bg-[#141311] hover:text-[#f5efe1] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close subtitle customization overlay"
              className="p-1.5 bg-[#f5efe1] text-[#141311] border-2 border-[#141311] hover:bg-[#141311] hover:text-[#e6a829] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:px-5 sm:py-4 flex flex-col gap-3.5">
          {/* Live Animated Subtitle Preview */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                Live animated preview
              </span>
              <button
                type="button"
                onClick={() => setPreviewTick((t) => t + 1)}
                className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#134179] hover:text-[#b83227] underline underline-offset-2 cursor-pointer"
              >
                Replay cue
              </button>
            </div>
            <div
              data-testid="caption-preview-stage"
              className="relative w-full min-h-[82px] border-2 border-[#141311] paper-cream overflow-hidden flex flex-col justify-end"
            >
              {/* Subtle mock film strips inside preview */}
              <div
                aria-hidden="true"
                className="pointer-events-none flex items-center justify-between px-3.5 pt-2.5 pb-1 opacity-60"
              >
                <span className="h-1.5 w-20 bg-[#141311]/18" />
                <span className="h-1.5 w-10 bg-[#b83227]/35" />
              </div>

              <div
                className={
                  value.format === 'cinema'
                    ? 'w-full px-3 py-2 text-center border-t'
                    : 'w-full px-3 pb-2.5 pt-1 text-center'
                }
                style={
                  value.format === 'cinema'
                    ? {
                        backgroundColor: preview.desktopTextStyle.backgroundColor,
                        borderTopColor: preview.desktopTextStyle.borderTopColor,
                      }
                    : undefined
                }
              >
                <span
                  key={previewTick}
                  data-testid="caption-preview-text"
                  className={`inline-block max-w-full caption-cue-enter ${preview.previewSizeClass} ${
                    value.format === 'cinema' ? '' : 'px-3 py-1'
                  }`}
                  style={
                    value.format === 'cinema'
                      ? {
                          color: preview.colorHex,
                          fontFamily: preview.desktopTextStyle.fontFamily,
                          fontWeight: preview.desktopTextStyle.fontWeight,
                          letterSpacing: preview.desktopTextStyle.letterSpacing,
                          textTransform: preview.desktopTextStyle.textTransform,
                          textShadow: preview.desktopTextStyle.textShadow,
                        }
                      : {
                          color: preview.colorHex,
                          fontFamily: preview.desktopTextStyle.fontFamily,
                          fontWeight: preview.desktopTextStyle.fontWeight,
                          letterSpacing: preview.desktopTextStyle.letterSpacing,
                          textTransform: preview.desktopTextStyle.textTransform,
                          backgroundColor: preview.desktopTextStyle.backgroundColor,
                          textShadow: preview.desktopTextStyle.textShadow,
                        }
                  }
                >
                  {previewLine}
                </span>
              </div>
            </div>
          </div>

          {/* Font Style Picker */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
              Font style
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 border-2 border-[#141311] bg-[#fffaf0]">
              {CAPTION_FONT_FAMILIES.map((font, idx) => {
                const active = value.fontFamily === font.key;
                const borderClasses = `${idx % 2 === 1 ? 'border-l-2 border-[#141311]' : ''} ${
                  idx >= 2 ? 'border-t-2 border-[#141311] sm:border-t-0 sm:border-l-2' : ''
                }`;
                return (
                  <button
                    key={font.key}
                    type="button"
                    data-testid={`caption-font-${font.key}`}
                    aria-pressed={active}
                    onClick={() => onChange({ ...value, fontFamily: font.key })}
                    className={`px-2.5 py-2 flex flex-col items-center gap-0.5 transition-colors cursor-pointer ${borderClasses} ${
                      active
                        ? 'bg-[#141311] text-[#e6a829]'
                        : 'bg-[#fffaf0] text-[#141311] hover:bg-[#e6dec9]'
                    }`}
                  >
                    <span
                      className="text-[18px] leading-tight"
                      style={{
                        fontFamily: font.cssFamily,
                        fontWeight: font.key === 'poster' ? 400 : 600,
                      }}
                    >
                      {font.specimen}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em]">
                      {font.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Size Picker */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                Font size
              </span>
              <span className="font-mono text-[10px] font-bold text-[#141311] tabular-nums">
                {CAPTION_SIZE_OPTIONS.find((s) => s.key === value.size)?.pxLabel ?? '14px'}
              </span>
            </div>
            <div className="grid grid-cols-4 border-2 border-[#141311] bg-[#fffaf0]">
              {CAPTION_SIZE_OPTIONS.map((opt, idx) => {
                const active = value.size === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`caption-size-${opt.key}`}
                    aria-pressed={active}
                    onClick={() => onChange({ ...value, size: opt.key })}
                    className={`py-1.5 flex flex-col items-center gap-0.5 transition-colors cursor-pointer ${
                      idx > 0 ? 'border-l-2 border-[#141311]' : ''
                    } ${
                      active
                        ? 'bg-[#141311] text-[#e6a829]'
                        : 'bg-[#fffaf0] text-[#141311] hover:bg-[#e6dec9]'
                    }`}
                  >
                    <span className="font-mono text-[12px] font-bold uppercase">{opt.label}</span>
                    <span
                      className={`font-mono text-[9.5px] tabular-nums ${
                        active ? 'text-[#f5efe1]/80' : 'text-[#5c574d]'
                      }`}
                    >
                      {opt.pxLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Palette + Custom Hex Picker */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
              Text color
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 border-2 border-[#141311] bg-[#fffaf0]">
              {CAPTION_COLOR_SCHEMES.map((scheme, idx) => {
                const active = !value.customColor && value.colorScheme === scheme.key;
                const borderClasses = `${idx % 2 === 1 ? 'border-l-2 border-[#141311]' : ''} ${
                  idx >= 2 ? 'border-t-2 border-[#141311]' : ''
                } ${idx >= 4 ? 'sm:border-t-2' : 'sm:border-t-0'} ${
                  idx % 4 !== 0 ? 'sm:border-l-2' : 'sm:border-l-0'
                }`;
                return (
                  <button
                    key={scheme.key}
                    type="button"
                    data-testid={`caption-color-${scheme.key}`}
                    aria-label={scheme.ariaLabel}
                    aria-pressed={active}
                    onClick={() => onChange({ ...value, colorScheme: scheme.key, customColor: null })}
                    className={`px-2.5 py-1.5 flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer ${borderClasses} ${
                      active
                        ? 'bg-[#141311] text-[#f5efe1]'
                        : 'bg-[#fffaf0] text-[#3a362f] hover:bg-[#e6dec9]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0 border border-[#141311]"
                      style={{
                        backgroundColor: scheme.hex,
                        outline: active ? '1.5px solid #e6a829' : 'none',
                        outlineOffset: '1px',
                      }}
                    />
                    <span className="truncate">{scheme.label}</span>
                  </button>
                );
              })}

              {/* Custom color cell completes the 4x2 grid cleanly */}
              <div
                className={`px-2.5 py-1.5 flex items-center gap-2 border-t-2 border-l-2 border-[#141311] transition-colors ${
                  value.customColor
                    ? 'bg-[#141311] text-[#e6a829]'
                    : 'bg-[#fffaf0] text-[#3a362f] hover:bg-[#e6dec9]'
                }`}
              >
                <label
                  title="Pick custom subtitle color"
                  className="relative w-3.5 h-3.5 shrink-0 border border-[#141311] cursor-pointer block"
                  style={{
                    backgroundColor: preview.baseHex,
                    outline: value.customColor ? '1.5px solid #e6a829' : 'none',
                    outlineOffset: '1px',
                  }}
                >
                  <input
                    type="color"
                    aria-label="Pick custom subtitle color"
                    value={preview.baseHex}
                    onChange={(e) => {
                      const valid = normalizeHexColor(e.target.value);
                      if (valid) {
                        setHexDraft(valid);
                        onChange({ ...value, customColor: valid });
                      }
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </label>
                <input
                  type="text"
                  aria-label="Custom subtitle hex color"
                  value={hexDraft}
                  maxLength={7}
                  onChange={(e) => updateHexInput(e.target.value)}
                  onBlur={() => setHexDraft(value.customColor ?? preview.baseHex)}
                  className={`w-full min-w-0 font-mono text-[10px] font-bold uppercase bg-transparent focus:outline-none ${
                    value.customColor ? 'text-[#e6a829]' : 'text-[#141311]'
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Layout Format, Backdrop & High-Contrast */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                Format
              </span>
              <div className="grid grid-cols-2 border-2 border-[#141311]">
                {FORMAT_OPTIONS.map((opt, idx) => {
                  const active = value.format === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChange({ ...value, format: opt.key })}
                      className={`py-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                        idx > 0 ? 'border-l-2 border-[#141311]' : ''
                      } ${
                        active
                          ? 'bg-[#141311] text-[#e6a829]'
                          : 'bg-[#fffaf0] text-[#3a362f] hover:bg-[#e6dec9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#5c574d]">
                Backdrop
              </span>
              <div className="grid grid-cols-3 border-2 border-[#141311]">
                {CONTRAST_OPTIONS.map((opt, idx) => {
                  const active = value.contrast === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChange({ ...value, contrast: opt.key })}
                      className={`py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                        idx > 0 ? 'border-l-2 border-[#141311]' : ''
                      } ${
                        active
                          ? 'bg-[#141311] text-[#e6a829]'
                          : 'bg-[#fffaf0] text-[#3a362f] hover:bg-[#e6dec9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* High-Contrast Weight Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={value.highContrastMode}
            onClick={() => onChange({ ...value, highContrastMode: !value.highContrastMode })}
            className={`flex items-center justify-between px-3.5 py-2 border-2 border-[#141311] transition-colors cursor-pointer ${
              value.highContrastMode
                ? 'bg-[#0e7a4d] text-[#f5efe1]'
                : 'bg-[#fffaf0] text-[#141311] hover:bg-[#e6dec9]'
            }`}
          >
            <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
              High-contrast bold & shadow
            </span>
            <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.12em]">
              {value.highContrastMode ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-t-2 border-[#141311]/25 bg-[#efe8d7]">
          <span className="font-mono text-[10px] text-[#5c574d]">
            Saved automatically in this browser
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 bg-[#141311] text-[#e6a829] border-2 border-[#141311] zine-shadow-xs hover:bg-[#b83227] hover:text-[#f5efe1] text-[11px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
