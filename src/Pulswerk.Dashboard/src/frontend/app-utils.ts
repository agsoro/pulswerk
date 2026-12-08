/**
 * Global utility functions for the Pulswerk Dashboard
 */

import { getPointIconHtml } from './lib/pointIcons';

function getActiveLocale(): string | undefined {
    if (typeof window !== 'undefined' && typeof window.currentLang === 'string') {
        return window.currentLang;
    }
    return typeof currentLang !== 'undefined' ? currentLang : undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PulswerkValue — Bidirectional value+type → display conversion
//
//  JavaScript counterpart of C# BacnetValueConverter.
//  Ensures binary objects display as "0" / "1" (or StateText),
//  analog objects display with locale-formatted decimals, and
//  parsing back from display text produces the correct numeric type.
// ─────────────────────────────────────────────────────────────────────────────

export interface PulswerkValueHelper {
    isBinary: (type: string) => boolean;
    isMultiState: (type: string) => boolean;
    isSchedule: (type: string) => boolean;
    formatDisplay: (val: unknown, type: string, decimals?: number) => string;
    parseDisplay: (displayVal: string, type: string) => number;
    valueClass: (type: string) => string;
}

const PulswerkValue: PulswerkValueHelper = (() => {
    /**
     * Returns true if the BACnet object type is a binary type.
     */
    function isBinary(type: string): boolean {
        if (!type) return false;
        const t = type.toUpperCase();
        return t.includes('BINARY') || t === 'OBJECT_CALENDAR';
    }

    /**
     * Returns true if the BACnet object type is a multi-state type.
     */
    function isMultiState(type: string): boolean {
        if (!type) return false;
        return type.toUpperCase().includes('MULTI_STATE');
    }

    /**
     * Returns true if the object type is a schedule.
     */
    function isSchedule(type: string): boolean {
        if (!type) return false;
        return type.toUpperCase().includes('SCHEDULE');
    }

    /**
     * Format a raw value for display, respecting the object type.
     *
     * @param val      - The raw value (number, string, null, undefined)
     * @param type     - BACnet object type string (e.g. "OBJECT_BINARY_VALUE")
     * @param decimals - Decimal places for analog values (default 2)
     * @returns The formatted display string
     */
    function formatDisplay(val: unknown, type: string, decimals: number = 2): string {
        // Null / missing → placeholder
        if (val === null || val === undefined || val === '---' || val === '') return '---';

        // Schedule → label only (rendered separately)
        if (isSchedule(type)) return 'Schedule';

        // Non-numeric strings (state text from backend) → pass through as-is
        const s = String(val);
        const num = typeof val === 'number' ? val : parseFloat(s);

        if (Number.isNaN(num)) {
            // It's a StateText string like "Ein" or "Auto" → show as-is
            return s;
        }

        // Binary objects → integer display (0 or 1), never decimals
        if (isBinary(type)) {
            return String(Math.round(num));
        }

        // Multi-state that arrived as a raw number → show as integer
        if (isMultiState(type)) {
            return String(Math.round(num));
        }

        // Analog/integer → locale-formatted with decimals
        return num.toLocaleString(
            getActiveLocale(),
            { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
        );
    }

    /**
     * Parse a display string back to a numeric value for writing.
     * Handles locale-formatted numbers (e.g. "21,50" → 21.5).
     *
     * @param displayVal - The display string from the UI
     * @param type       - BACnet object type string
     * @returns The parsed numeric value
     */
    function parseDisplay(displayVal: string, type: string): number {
        if (!displayVal || displayVal === '---') return 0;
        const s = String(displayVal).trim();

        // Binary: check for common boolean labels
        if (isBinary(type)) {
            const lower = s.toLowerCase();
            if (['on', '1', 'true', 'active', 'ein', 'ja', 'yes'].includes(lower)) return 1;
            if (['off', '0', 'false', 'inactive', 'aus', 'nein', 'no'].includes(lower)) return 0;
            const n = parseFloat(s);
            return (!Number.isNaN(n) && n !== 0) ? 1 : 0;
        }

        // Analog: handle locale separators (replace comma with dot if needed)
        let cleaned = s.replace(/\s/g, '');
        // If the string has both '.' and ',', determine which is the decimal separator
        if (cleaned.includes(',') && cleaned.includes('.')) {
            // e.g. "1.234,56" (de) or "1,234.56" (en)
            if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
                // comma is decimal separator
                cleaned = cleaned.replace(/\./g, '').replace(',', '.');
            } else {
                // dot is decimal separator
                cleaned = cleaned.replace(/,/g, '');
            }
        } else if (cleaned.includes(',')) {
            // Single comma → treat as decimal separator
            cleaned = cleaned.replace(',', '.');
        }

        const n = parseFloat(cleaned);
        return Number.isNaN(n) ? 0 : n;
    }

    /**
     * Returns the CSS class for a value based on type.
     */
    function valueClass(type: string): string {
        if (isBinary(type)) return 'pw-val-binary';
        if (isMultiState(type)) return 'pw-val-multistate';
        if (isSchedule(type)) return 'pw-val-schedule';
        return 'pw-val-analog';
    }

    // Public API
    return { isBinary, isMultiState, isSchedule, formatDisplay, parseDisplay, valueClass };
})();

// ─────────────────────────────────────────────────────────────────────────────
//  Legacy compat: formatNumber still available but delegates to PulswerkValue
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @deprecated Use PulswerkValue.formatDisplay(val, type, decimals) instead.
 * Kept for backward compatibility in chart axis formatters etc.
 */
function formatNumber(val: unknown, decimals: number = 2): string {
    if (val === null || val === undefined || val === '---') return '---';
    const num = typeof val === 'number' ? val : parseFloat(String(val));
    if (Number.isNaN(num)) return String(val);
    return num.toLocaleString(getActiveLocale(), {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

// ─────────────────────────────────────────────────────────────────────────────
//  Point icon helper (delegates to single-source lib/pointIcons)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns a FontAwesome icon HTML string based on the point type and optional unit.
 */
function getPointIcon(type: string, unit?: string): string {
    return getPointIconHtml(type, unit);
}

// ─────────────────────────────────────────────────────────────────────────────
//  Favorites (localStorage)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Toggles a key in localStorage favorites and updates the UI star
 */
function toggleFavorite(key: string, btn?: HTMLElement): void {
    const rawFavs = pw_fav.get('deziko_favorites');
    const favs: string[] = Array.isArray(rawFavs) ? [...rawFavs] : [];
    const index = favs.indexOf(key);

    if (index > -1) {
        favs.splice(index, 1);
        if (btn) {
            const iEl = btn.querySelector('i');
            if (iEl) iEl.className = 'far fa-star';
            btn.classList.remove('active');
        }
    } else {
        favs.push(key);
        if (btn) {
            const iEl = btn.querySelector('i');
            if (iEl) iEl.className = 'fas fa-star text-amber-400';
            btn.classList.add('active');
        }
    }

    pw_fav.set('deziko_favorites', favs);

    // If we are on the Index page, reload the favorites list
    const loadFavs = window.loadFavorites;
    if (typeof loadFavs === 'function') {
        loadFavs();
    }
}

/**
 * Updates the star icon state based on localStorage
 */
function updateStarState(key: string, btn?: HTMLElement): void {
    if (!btn) return;
    const rawFavs = pw_fav.get('deziko_favorites');
    const favs: string[] = Array.isArray(rawFavs) ? rawFavs : [];
    const iEl = btn.querySelector('i');
    if (favs.includes(key)) {
        if (iEl) iEl.className = 'fas fa-star text-amber-400';
        btn.classList.add('active');
    } else {
        if (iEl) iEl.className = 'far fa-star';
        btn.classList.remove('active');
    }
}

window.PulswerkValue = PulswerkValue;
window.formatNumber = formatNumber;
window.getPointIcon = getPointIcon;
window.toggleFavorite = toggleFavorite;
window.updateStarState = updateStarState;

export { PulswerkValue, formatNumber, getPointIcon, toggleFavorite, updateStarState };
