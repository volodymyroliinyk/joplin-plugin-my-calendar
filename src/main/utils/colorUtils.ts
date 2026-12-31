const HEX_COLOR_SHORT_OR_LONG_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const HEX_COLOR_LONG_RE = /^#[0-9a-fA-F]{6}$/;

// CSS color names and rgb()/hsl() functions. Anything else, notably url(...), must never reach a style.
const SAFE_CSS_COLOR_RE = /^(?:[a-z]{1,32}|(?:rgb|hsl)a?\([\d\s.,%/+-]{1,64}(?:deg)?[\d\s.,%/+-]{0,64}\))$/i;

type NormalizeHexColorOptions = {
    allowShort?: boolean;
};

export function normalizeHexColor(input: unknown, options: NormalizeHexColorOptions = {}): string {
    const allowShort = options.allowShort !== false;
    const raw = String(input ?? '').trim();
    if (!raw) return '';

    const matcher = allowShort ? HEX_COLOR_SHORT_OR_LONG_RE : HEX_COLOR_LONG_RE;
    if (!matcher.test(raw)) return '';
    return raw.toLowerCase();
}

/** Lowercases hex colors, keeps other safe CSS colors as written, and drops everything else. */
export function normalizeColorIfHex(input: unknown, options: NormalizeHexColorOptions = {}): string {
    const raw = String(input ?? '').trim();
    if (!raw) return '';
    return normalizeHexColor(raw, options) || (SAFE_CSS_COLOR_RE.test(raw) ? raw : '');
}
