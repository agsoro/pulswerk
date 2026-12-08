import type { ComponentChildren, JSX } from 'preact';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps {
    children?: ComponentChildren;
    padding?: CardPadding;
    className?: string;
    /** Use elevated glass surface by default; set false for solid panel surface. */
    glass?: boolean;
}

const PADDING_CLASSES: Record<CardPadding, string> = {
    none: '',
    sm: 'p-3',
    md: 'p-5',
    lg: 'p-6',
};

export function Card({
    children,
    padding = 'md',
    className = '',
    glass = true,
}: CardProps): JSX.Element {
    const surface = glass
        ? 'glass border border-white/10'
        : 'bg-slate-800/80 border border-slate-700/80';

    return (
        <div class={`rounded-xl ${surface} ${PADDING_CLASSES[padding]} ${className}`.trim()}>
            {children}
        </div>
    );
}

export type KpiAccent = 'sky' | 'cyan' | 'emerald' | 'amber' | 'red' | 'slate';

export interface KpiCardProps {
    label: string;
    value: ComponentChildren;
    subValue?: ComponentChildren;
    /** FontAwesome 5 icon class, e.g. "fas fa-bolt" or "fa-bolt". */
    icon?: string;
    accent?: KpiAccent;
    className?: string;
}

const ACCENT_ICON_STYLES: Record<KpiAccent, string> = {
    sky: 'bg-sky-500/15 text-sky-400 border-sky-500/20',
    cyan: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/20',
    emerald: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20',
    amber: 'bg-amber-500/15 text-amber-400 border-amber-500/20',
    red: 'bg-red-500/15 text-red-400 border-red-500/20',
    slate: 'bg-slate-700/60 text-slate-300 border-white/10',
};

const ACCENT_VALUE_STYLES: Record<KpiAccent, string> = {
    sky: 'text-sky-400',
    cyan: 'text-cyan-400',
    emerald: 'text-emerald-400',
    amber: 'text-amber-400',
    red: 'text-red-400',
    slate: 'text-slate-100',
};

function normalizeIconClass(icon: string): string {
    const trimmed = icon.trim();
    if (trimmed.startsWith('fas ') || trimmed.startsWith('far ') || trimmed.startsWith('fab ')) {
        return trimmed;
    }
    return `fas ${trimmed}`;
}

/**
 * KPI metric card preserving `.glass` and `.text-2xl` classes for E2E selector compatibility.
 */
export function KpiCard({
    label,
    value,
    subValue,
    icon,
    accent = 'sky',
    className = '',
}: KpiCardProps): JSX.Element {
    return (
        <div class={`glass rounded-xl border border-white/10 p-5 flex items-start justify-between gap-4 ${className}`.trim()}>
            <div class="min-w-0 flex-1">
                <div class="text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                    {label}
                </div>
                <div class={`mt-2 text-2xl font-bold font-mono tracking-tight ${ACCENT_VALUE_STYLES[accent]}`}>
                    {value}
                </div>
                {subValue !== undefined && subValue !== null && (
                    <div class="mt-1 text-xs text-slate-400 truncate">{subValue}</div>
                )}
            </div>
            {icon && (
                <div
                    class={`w-10 h-10 rounded-xl border flex items-center justify-center text-lg shrink-0 ${ACCENT_ICON_STYLES[accent]}`}
                >
                    <i class={normalizeIconClass(icon)} aria-hidden="true" />
                </div>
            )}
        </div>
    );
}
