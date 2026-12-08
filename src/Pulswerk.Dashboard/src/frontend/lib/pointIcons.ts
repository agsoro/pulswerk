/**
 * Single-source FontAwesome 5 Free icon mapping for telemetry points and BACnet object types.
 * Preserves mappings from app-utils.ts and pages/assets.tsx.
 */

const TEMP_UNITS = new Set(['°c', '°f', '°k', 'c', 'f', 'k', 'celsius', 'fahrenheit', 'kelvin']);
const POWER_UNITS = new Set(['w', 'kw', 'mw', 'wh', 'kwh', 'mwh', 'va', 'kva', 'var', 'kvar', 'v', 'a', 'ma', 'hz']);
const PRESSURE_UNITS = new Set(['pa', 'kpa', 'mpa', 'bar', 'mbar', 'psi']);
const FLOW_UNITS = new Set(['l/s', 'l/min', 'l/h', 'm3/h', 'm³/h', 'm3/s', 'm³/s', 'm3', 'm³', 'l']);

/**
 * Returns a FontAwesome 5 Free icon class (e.g. `"fas fa-bolt"`) for a telemetry point key/type and optional unit.
 */
export function getPointIconClass(keyOrType: string, unit?: string): string {
    const u = (unit ?? '').trim().toLowerCase();
    if (u) {
        if (TEMP_UNITS.has(u)) return 'fas fa-thermometer-half';
        if (POWER_UNITS.has(u)) return 'fas fa-bolt';
        if (PRESSURE_UNITS.has(u)) return 'fas fa-tachometer-alt';
        if (FLOW_UNITS.has(u)) return 'fas fa-tint';
    }

    if (!keyOrType) return 'fas fa-tag';
    const t = keyOrType.toLowerCase();

    // Domain-specific keywords (checked before generic BACnet types)
    if (t.includes('temp')) return 'fas fa-thermometer-half';
    if (t.includes('power') || t.includes('energy') || t.includes('kw')) return 'fas fa-bolt';
    if (t.includes('water') || t.includes('flow')) return 'fas fa-tint';
    if (t.includes('pressure')) return 'fas fa-tachometer-alt';
    if (t.includes('fan') || t.includes('air')) return 'fas fa-wind';
    if (t.includes('pump')) return 'fas fa-fill-drip';
    if (t.includes('calendar')) return 'fas fa-calendar-alt';
    if (t.includes('schedule')) return 'fas fa-clock';

    // BACnet object types (matches app-utils.ts & pages/assets.tsx)
    if (t.includes('binary') || t.includes('bool') || t.includes('digital') || t.includes('status')) {
        return 'fas fa-toggle-on';
    }
    if (t.includes('multistate') || t.includes('multi_state') || t.includes('multi') || t.includes('enum')) {
        return 'fas fa-list-ul';
    }
    if (t.includes('analog') || t.includes('input') || t.includes('value')) {
        return 'fas fa-microchip';
    }

    return 'fas fa-tag';
}

/**
 * Compatibility wrapper returning an HTML `<i>` tag string for legacy DOM templates.
 */
export function getPointIconHtml(keyOrType: string, unit?: string): string {
    return `<i class="${getPointIconClass(keyOrType, unit)}"></i>`;
}
