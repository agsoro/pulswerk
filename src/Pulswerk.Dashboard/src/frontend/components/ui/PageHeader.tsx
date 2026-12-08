import type { ComponentChildren, JSX } from 'preact';

export interface PageHeaderProps {
    title: string;
    subtitle?: string;
    actions?: ComponentChildren;
    className?: string;
}

export function PageHeader({
    title,
    subtitle,
    actions,
    className = '',
}: PageHeaderProps): JSX.Element {
    return (
        <div
            class={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 ${className}`.trim()}
        >
            <div class="min-w-0">
                <h1 class="text-2xl font-bold text-white tracking-tight truncate">{title}</h1>
                {subtitle && <p class="mt-1 text-sm text-slate-400">{subtitle}</p>}
            </div>
            {actions && (
                <div class="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>
            )}
        </div>
    );
}
