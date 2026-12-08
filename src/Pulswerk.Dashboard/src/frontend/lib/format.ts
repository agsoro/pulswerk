/**
 * Formatting and string helpers for the Pulswerk Dashboard.
 */

function getActiveLocale(): string | undefined {
    if (typeof window !== 'undefined' && typeof (window as unknown as { currentLang?: string }).currentLang === 'string') {
        return (window as unknown as { currentLang?: string }).currentLang;
    }
    return undefined;
}

function toDate(value: string | number | Date | null | undefined): Date | null {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a timestamp as a localized date + time string (e.g. "03.12.2026, 14:30:15").
 */
export function formatTimestamp(
    ts: string | number | Date | null | undefined,
    options?: Intl.DateTimeFormatOptions
): string {
    const d = toDate(ts);
    if (!d) return '---';
    return d.toLocaleString(getActiveLocale(), options ?? {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}

/**
 * Formats a timestamp as a localized date-only string.
 */
export function formatDate(
    ts: string | number | Date | null | undefined,
    options?: Intl.DateTimeFormatOptions
): string {
    const d = toDate(ts);
    if (!d) return '---';
    return d.toLocaleDateString(getActiveLocale(), options ?? {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
}

/**
 * Formats a timestamp as a compact relative time string (e.g. "just now", "5m ago", "2h ago", "3d ago").
 */
export function formatTimeAgo(ts: string | number | Date | null | undefined): string {
    const d = toDate(ts);
    if (!d) return '---';
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 0) return 'just now';
    if (diffSec < 10) return 'just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    return formatDate(d);
}

/**
 * Formats a numeric value using the active locale with fixed decimal places.
 */
export function formatNumber(
    val: number | string | null | undefined,
    decimals: number = 2
): string {
    if (val === null || val === undefined || val === '---' || val === '') return '---';
    const num = typeof val === 'number' ? val : Number(val);
    if (Number.isNaN(num)) return String(val);
    return num.toLocaleString(getActiveLocale(), {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

/**
 * Formats an electrical power value with automatic W / kW / MW scaling.
 * Defaults to interpreting the input in kW (matching Pulswerk EMS/Wallbox APIs) unless `inputUnit: 'W'` is specified.
 */
export function formatPower(
    value: number | null | undefined,
    options?: { inputUnit?: 'W' | 'kW'; decimals?: number }
): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '---';
    const inputUnit = options?.inputUnit ?? 'kW';
    const decimals = options?.decimals ?? 2;
    const watts = inputUnit === 'kW' ? value * 1000 : value;
    const abs = Math.abs(watts);

    if (abs >= 1_000_000) {
        return `${formatNumber(watts / 1_000_000, decimals)} MW`;
    }
    if (abs >= 1_000 || inputUnit === 'kW') {
        return `${formatNumber(watts / 1_000, decimals)} kW`;
    }
    return `${formatNumber(watts, Math.min(decimals, 1))} W`;
}

/**
 * Formats an energy value with automatic Wh / kWh / MWh scaling.
 * Defaults to interpreting the input in kWh unless `inputUnit: 'Wh'` is specified.
 */
export function formatEnergy(
    value: number | null | undefined,
    options?: { inputUnit?: 'Wh' | 'kWh'; decimals?: number }
): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '---';
    const inputUnit = options?.inputUnit ?? 'kWh';
    const decimals = options?.decimals ?? 2;
    const wh = inputUnit === 'kWh' ? value * 1000 : value;
    const abs = Math.abs(wh);

    if (abs >= 1_000_000) {
        return `${formatNumber(wh / 1_000_000, decimals)} MWh`;
    }
    if (abs >= 1_000 || inputUnit === 'kWh') {
        return `${formatNumber(wh / 1_000, decimals)} kWh`;
    }
    return `${formatNumber(wh, Math.min(decimals, 1))} Wh`;
}

/**
 * Converts arbitrary text into a URL-safe lowercase slug.
 */
export function slugify(text: string): string {
    return (text ?? '')
        .toString()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

const HTML_ESCAPE_MAP: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/**
 * Escapes HTML special characters safely without requiring DOM allocation.
 */
export function escapeHtml(s: string | null | undefined): string {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}
