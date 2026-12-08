import type { ComponentChildren, JSX } from 'preact';

export interface EmptyStateProps {
    /** FontAwesome 5 icon class, e.g. "fas fa-inbox" or "fa-inbox". */
    icon: string;
    title: string;
    description?: string;
    action?: ComponentChildren;
    compact?: boolean;
    className?: string;
}

function normalizeIconClass(icon: string): string {
    const trimmed = icon.trim();
    if (trimmed.startsWith('fas ') || trimmed.startsWith('far ') || trimmed.startsWith('fab ')) {
        return trimmed;
    }
    return `fas ${trimmed}`;
}

export function EmptyState({
    icon,
    title,
    description,
    action,
    compact = false,
    className = '',
}: EmptyStateProps): JSX.Element {
    return (
        <div
            class={`flex flex-col items-center justify-center text-center ${
                compact ? 'py-8 px-4' : 'py-14 px-6'
            } ${className}`.trim()}
        >
            <div
                class={`${
                    compact ? 'w-10 h-10 text-lg mb-3' : 'w-14 h-14 text-2xl mb-4'
                } rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-400`}
            >
                <i class={normalizeIconClass(icon)} aria-hidden="true" />
            </div>
            <h3 class={`${compact ? 'text-sm' : 'text-base'} font-semibold text-slate-200`}>
                {title}
            </h3>
            {description && (
                <p class="mt-1.5 text-sm text-slate-400 max-w-md leading-relaxed">
                    {description}
                </p>
            )}
            {action && <div class="mt-4">{action}</div>}
        </div>
    );
}
