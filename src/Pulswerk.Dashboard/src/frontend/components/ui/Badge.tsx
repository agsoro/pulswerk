import type { ComponentChildren, JSX } from 'preact';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface StatusBadgeProps {
    variant: BadgeVariant;
    dot?: boolean;
    children: ComponentChildren;
    className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
    success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    warning: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    danger: 'bg-red-500/15 text-red-400 border-red-500/25',
    info: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
    neutral: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
    success: 'bg-emerald-400',
    warning: 'bg-amber-400',
    danger: 'bg-red-400',
    info: 'bg-sky-400',
    neutral: 'bg-slate-400',
};

export function StatusBadge({
    variant,
    dot = false,
    children,
    className = '',
}: StatusBadgeProps): JSX.Element {
    return (
        <span
            class={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${VARIANT_CLASSES[variant]} ${className}`.trim()}
        >
            {dot && (
                <span
                    class={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASSES[variant]}`}
                    aria-hidden="true"
                />
            )}
            {children}
        </span>
    );
}
