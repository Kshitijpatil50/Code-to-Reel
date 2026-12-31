export type CaptionFormat = 'standard' | 'cinema';
export type CaptionSize = 'sm' | 'md' | 'lg' | 'xl';
export type CaptionContrast = 'soft' | 'high' | 'solid';
export type CaptionFontFamily = 'sans' | 'serif' | 'mono' | 'poster';
export type CaptionColorScheme =
  | 'parchment'
  | 'amber'
  | 'white'
  | 'yellow'
  | 'coral'
  | 'mint'
  | 'sky';

export interface CaptionFontMeta {
  key: CaptionFontFamily;
  label: string;
  specimen: string;
  cssFamily: string;
  letterSpacingDesktop: string;
  letterSpacingMobile: string;
  uppercase?: boolean;
  defaultWeight: number;
  highContrastWeight: number;
}

export const CAPTION_FONT_FAMILIES: ReadonlyArray<CaptionFontMeta> = [
  {
    key: 'sans',
    label: 'Sans',
    specimen: 'Aa',
    cssFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    letterSpacingDesktop: '0.01em',
    letterSpacingMobile: '0.01em',
    defaultWeight: 400,
    highContrastWeight: 600,
  },
  {
    key: 'serif',
    label: 'Serif',
    specimen: 'Aa',
    cssFamily: '"Fraunces", Georgia, "Times New Roman", serif',
    letterSpacingDesktop: '0.01em',
    letterSpacingMobile: '0.005em',
    defaultWeight: 500,
    highContrastWeight: 700,
  },
  {
    key: 'mono',
    label: 'Mono',
    specimen: 'Aa',
    cssFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    letterSpacingDesktop: '0em',
    letterSpacingMobile: '0em',
    defaultWeight: 400,
    highContrastWeight: 600,
  },
  {
    key: 'poster',
    label: 'Poster',
    specimen: 'AA',
    cssFamily: '"Anton", Impact, "Arial Narrow", sans-serif',
    letterSpacingDesktop: '0.04em',
    letterSpacingMobile: '0.035em',
    uppercase: true,
    defaultWeight: 400,
    highContrastWeight: 400,
  },
];

export interface CaptionSizeMeta {
  key: CaptionSize;
  label: string;
  pxLabel: string;
  desktopClass: string;
  mobileClass: string;
  desktopPx: string;
  mobilePx: string;
  previewClass: string;
}

export const CAPTION_SIZE_OPTIONS: ReadonlyArray<CaptionSizeMeta> = [
  {
    key: 'sm',
    label: 'S',
    pxLabel: '12px',
    desktopClass: 'text-[12px] leading-[1.38]',
    mobileClass: 'text-[12px] leading-[1.45]',
    desktopPx: '12px',
    mobilePx: '12px',
    previewClass: 'text-[12px] leading-[1.38]',
  },
  {
    key: 'md',
    label: 'M',
    pxLabel: '14px',
    desktopClass: 'text-[13.5px] leading-[1.42]',
    mobileClass: 'text-[13px] leading-[1.5]',
    desktopPx: '13.5px',
    mobilePx: '13px',
    previewClass: 'text-[13.5px] leading-[1.42]',
  },
  {
    key: 'lg',
    label: 'L',
    pxLabel: '16px',
    desktopClass: 'text-[16px] leading-[1.45]',
    mobileClass: 'text-[15.5px] leading-[1.52]',
    desktopPx: '16px',
    mobilePx: '15.5px',
    previewClass: 'text-[16px] leading-[1.42]',
  },
  {
    key: 'xl',
    label: 'XL',
    pxLabel: '20px',
    desktopClass: 'text-[20px] leading-[1.38]',
    mobileClass: 'text-[18px] leading-[1.45]',
    desktopPx: '20px',
    mobilePx: '18px',
    previewClass: 'text-[19px] leading-[1.34]',
  },
];

export interface CaptionColorMeta {
  key: CaptionColorScheme;
  label: string;
  ariaLabel: string;
  hex: string;
  softHex: string;
}

export const CAPTION_COLOR_SCHEMES: ReadonlyArray<CaptionColorMeta> = [
  {
    key: 'parchment',
    label: 'Parchment',
    ariaLabel: 'Warm Parchment',
    hex: '#ece6d8',
    softHex: 'rgba(236, 230, 216, 0.78)',
  },
  {
    key: 'amber',
    label: 'Amber',
    ariaLabel: 'Amber Gold',
    hex: '#f5c15d',
    softHex: 'rgba(245, 193, 93, 0.82)',
  },
  {
    key: 'white',
    label: 'White',
    ariaLabel: 'Pure White',
    hex: '#ffffff',
    softHex: 'rgba(255, 255, 255, 0.82)',
  },
  {
    key: 'yellow',
    label: 'Yellow',
    ariaLabel: 'High Visibility Yellow',
    hex: '#ffe600',
    softHex: 'rgba(255, 230, 0, 0.84)',
  },
  {
    key: 'coral',
    label: 'Coral',
    ariaLabel: 'Coral Red',
    hex: '#ff8b7b',
    softHex: 'rgba(255, 139, 123, 0.84)',
  },
  {
    key: 'mint',
    label: 'Mint',
    ariaLabel: 'Mint Green',
    hex: '#7de6b3',
    softHex: 'rgba(125, 230, 179, 0.84)',
  },
  {
    key: 'sky',
    label: 'Sky',
    ariaLabel: 'Sky Blue',
    hex: '#8bc6ff',
    softHex: 'rgba(139, 198, 255, 0.84)',
  },
];

export interface CaptionStyleSettings {
  format: CaptionFormat;
  size: CaptionSize;
  contrast: CaptionContrast;
  highContrastMode: boolean;
  colorScheme: CaptionColorScheme;
  fontFamily: CaptionFontFamily;
  customColor: string | null;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyleSettings = {
  format: 'standard',
  size: 'md',
  contrast: 'high',
  highContrastMode: false,
  colorScheme: 'parchment',
  fontFamily: 'sans',
  customColor: null,
};

const STORAGE_KEY = 'reel:caption-style:v1';

const VALID_FORMATS = new Set<CaptionFormat>(['standard', 'cinema']);
const VALID_SIZES = new Set<CaptionSize>(['sm', 'md', 'lg', 'xl']);
const VALID_CONTRASTS = new Set<CaptionContrast>(['soft', 'high', 'solid']);
const VALID_FONTS = new Set<CaptionFontFamily>(['sans', 'serif', 'mono', 'poster']);
const VALID_COLORS = new Set<CaptionColorScheme>([
  'parchment',
  'amber',
  'white',
  'yellow',
  'coral',
  'mint',
  'sky',
]);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function normalizeHexColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = normalizeHexColor(hex);
  if (!clean) return `rgba(236, 230, 216, ${alpha})`;
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getCaptionColorMeta(scheme: CaptionColorScheme): CaptionColorMeta {
  return CAPTION_COLOR_SCHEMES.find((c) => c.key === scheme) ?? CAPTION_COLOR_SCHEMES[0];
}

export function getCaptionFontMeta(fontFamily: CaptionFontFamily): CaptionFontMeta {
  return CAPTION_FONT_FAMILIES.find((f) => f.key === fontFamily) ?? CAPTION_FONT_FAMILIES[0];
}

export function getCaptionSizeMeta(size: CaptionSize): CaptionSizeMeta {
  return CAPTION_SIZE_OPTIONS.find((s) => s.key === size) ?? CAPTION_SIZE_OPTIONS[1];
}

export function getResolvedCaptionBaseHex(style: CaptionStyleSettings): string {
  const custom = normalizeHexColor(style.customColor);
  if (custom) return custom;
  return getCaptionColorMeta(style.colorScheme).hex;
}

export function sanitizeCaptionStyle(raw: unknown): CaptionStyleSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CAPTION_STYLE };
  const obj = raw as Record<string, unknown>;
  return {
    format:
      typeof obj.format === 'string' && VALID_FORMATS.has(obj.format as CaptionFormat)
        ? (obj.format as CaptionFormat)
        : DEFAULT_CAPTION_STYLE.format,
    size:
      typeof obj.size === 'string' && VALID_SIZES.has(obj.size as CaptionSize)
        ? (obj.size as CaptionSize)
        : DEFAULT_CAPTION_STYLE.size,
    contrast:
      typeof obj.contrast === 'string' && VALID_CONTRASTS.has(obj.contrast as CaptionContrast)
        ? (obj.contrast as CaptionContrast)
        : DEFAULT_CAPTION_STYLE.contrast,
    highContrastMode:
      typeof obj.highContrastMode === 'boolean'
        ? obj.highContrastMode
        : DEFAULT_CAPTION_STYLE.highContrastMode,
    colorScheme:
      typeof obj.colorScheme === 'string' && VALID_COLORS.has(obj.colorScheme as CaptionColorScheme)
        ? (obj.colorScheme as CaptionColorScheme)
        : DEFAULT_CAPTION_STYLE.colorScheme,
    fontFamily:
      typeof obj.fontFamily === 'string' && VALID_FONTS.has(obj.fontFamily as CaptionFontFamily)
        ? (obj.fontFamily as CaptionFontFamily)
        : DEFAULT_CAPTION_STYLE.fontFamily,
    customColor: normalizeHexColor(obj.customColor),
  };
}

export function loadCaptionStyle(): CaptionStyleSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_CAPTION_STYLE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CAPTION_STYLE };
    return sanitizeCaptionStyle(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CAPTION_STYLE };
  }
}

export function saveCaptionStyle(style: CaptionStyleSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeCaptionStyle(style)));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function isDefaultCaptionStyle(style: CaptionStyleSettings): boolean {
  return (
    style.format === DEFAULT_CAPTION_STYLE.format &&
    style.size === DEFAULT_CAPTION_STYLE.size &&
    style.contrast === DEFAULT_CAPTION_STYLE.contrast &&
    style.highContrastMode === DEFAULT_CAPTION_STYLE.highContrastMode &&
    style.colorScheme === DEFAULT_CAPTION_STYLE.colorScheme &&
    style.fontFamily === DEFAULT_CAPTION_STYLE.fontFamily &&
    style.customColor === DEFAULT_CAPTION_STYLE.customColor
  );
}

export interface ComputedCaptionPresentation {
  colorHex: string;
  baseHex: string;
  fontFamilyCss: string;
  previewSizeClass: string;
  desktopWrapperClass: string;
  desktopTextClass: string;
  desktopTextStyle: {
    color: string;
    fontFamily: string;
    fontWeight: number;
    letterSpacing: string;
    textTransform?: 'uppercase';
    textShadow?: string;
    backgroundColor?: string;
    borderTopColor?: string;
  };
  mobileWrapperClass: string;
  mobileTextClass: string;
  mobileTextStyle: {
    color: string;
    fontFamily: string;
    fontWeight: number;
    letterSpacing: string;
    textTransform?: 'uppercase';
    textShadow?: string;
    backgroundColor?: string;
  };
}

export function getCaptionPresentation(
  style: CaptionStyleSettings,
): ComputedCaptionPresentation {
  const colorMeta = getCaptionColorMeta(style.colorScheme);
  const customHex = normalizeHexColor(style.customColor);
  const fontMeta = getCaptionFontMeta(style.fontFamily);
  const sizeMeta = getCaptionSizeMeta(style.size);

  const useFullInk = style.highContrastMode || style.contrast !== 'soft';
  const baseHex = customHex ?? colorMeta.hex;
  const colorHex = customHex
    ? useFullInk
      ? customHex
      : hexToRgba(customHex, 0.82)
    : useFullInk
      ? colorMeta.hex
      : colorMeta.softHex;

  const fontWeight = style.highContrastMode
    ? fontMeta.highContrastWeight
    : fontMeta.defaultWeight;
  const weightClass = style.highContrastMode ? 'font-semibold' : 'font-normal';
  const textTransform = fontMeta.uppercase ? 'uppercase' : undefined;
  const highContrastShadow = '0 1px 2px rgba(0, 0, 0, 1), 0 0 8px rgba(0, 0, 0, 0.9)';

  if (style.format === 'cinema') {
    const cinemaBg = style.highContrastMode
      ? 'rgba(0, 0, 0, 0.92)'
      : style.contrast === 'soft'
        ? 'rgba(13, 12, 10, 0.56)'
        : style.contrast === 'solid'
          ? 'rgba(7, 6, 5, 0.96)'
          : 'rgba(10, 9, 7, 0.80)';

    const cinemaShadow = style.highContrastMode
      ? highContrastShadow
      : style.contrast === 'soft'
        ? '0 1px 4px rgba(0, 0, 0, 0.85)'
        : '0 1px 2px rgba(0, 0, 0, 0.95), 0 0 10px rgba(0, 0, 0, 0.72)';

    const borderTopColor = style.highContrastMode
      ? 'rgba(255, 255, 255, 0.30)'
      : style.contrast === 'solid'
        ? 'rgba(236, 230, 216, 0.22)'
        : 'rgba(236, 230, 216, 0.12)';

    return {
      colorHex,
      baseHex,
      fontFamilyCss: fontMeta.cssFamily,
      previewSizeClass: sizeMeta.previewClass,
      desktopWrapperClass:
        'hidden md:flex pointer-events-none absolute left-0 right-0 bottom-0 z-20 items-center justify-center px-12 py-3 text-center border-t',
      desktopTextClass: `max-w-4xl ${sizeMeta.desktopClass} ${weightClass}`,
      desktopTextStyle: {
        color: colorHex,
        fontFamily: fontMeta.cssFamily,
        fontWeight,
        letterSpacing: fontMeta.letterSpacingDesktop,
        ...(textTransform ? { textTransform } : {}),
        textShadow: cinemaShadow,
        backgroundColor: cinemaBg,
        borderTopColor,
      },
      mobileWrapperClass: 'md:hidden px-3 py-2 text-center border-t border-b border-[#ece6d8]/18',
      mobileTextClass: `${sizeMeta.mobileClass} ${weightClass}`,
      mobileTextStyle: {
        color: colorHex,
        fontFamily: fontMeta.cssFamily,
        fontWeight,
        letterSpacing: fontMeta.letterSpacingMobile,
        ...(textTransform ? { textTransform } : {}),
        textShadow: cinemaShadow,
        backgroundColor: cinemaBg,
      },
    };
  }

  // Standard compact pill-free subtitle bar
  const boxBg = style.highContrastMode
    ? 'rgba(0, 0, 0, 0.95)'
    : style.contrast === 'soft'
      ? 'rgba(13, 12, 10, 0.62)'
      : style.contrast === 'solid'
        ? 'rgba(6, 5, 4, 0.98)'
        : 'rgba(13, 12, 10, 0.88)';

  const boxShadow = style.highContrastMode
    ? highContrastShadow
    : style.contrast === 'soft'
      ? '0 1px 2px rgba(0,0,0,0.6)'
      : undefined;

  return {
    colorHex,
    baseHex,
    fontFamilyCss: fontMeta.cssFamily,
    previewSizeClass: sizeMeta.previewClass,
    desktopWrapperClass:
      'hidden md:block pointer-events-none absolute left-0 right-0 bottom-0 z-20 px-14 pb-3 pt-4 text-center',
    desktopTextClass: `inline-block max-w-4xl px-3.5 py-1 ${sizeMeta.desktopClass} ${weightClass}`,
    desktopTextStyle: {
      color: colorHex,
      fontFamily: fontMeta.cssFamily,
      fontWeight,
      letterSpacing: fontMeta.letterSpacingDesktop,
      ...(textTransform ? { textTransform } : {}),
      backgroundColor: boxBg,
      textShadow: boxShadow,
    },
    mobileWrapperClass: 'md:hidden px-2 py-1.5 text-center border-b border-[#ece6d8]/12',
    mobileTextClass: `inline-block px-2 py-0.5 ${sizeMeta.mobileClass} ${weightClass}`,
    mobileTextStyle: {
      color: colorHex,
      fontFamily: fontMeta.cssFamily,
      fontWeight,
      letterSpacing: fontMeta.letterSpacingMobile,
      ...(textTransform ? { textTransform } : {}),
      backgroundColor:
        style.highContrastMode || style.contrast === 'solid'
          ? 'rgba(0, 0, 0, 0.94)'
          : 'transparent',
      textShadow: style.highContrastMode ? highContrastShadow : undefined,
    },
  };
}
