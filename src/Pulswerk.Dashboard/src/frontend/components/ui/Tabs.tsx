import type { JSX } from 'preact';

export interface TabItem<T extends string> {
    id: T;
    label: string;
    /** FontAwesome 5 icon class, e.g. "fas fa-chart-line" or "fa-chart-line". */
    icon?: string;
    badge?: number | string;
}

export interface TabsProps<T extends string> {
    items: readonly TabItem<T>[];
    active: T;
    onChange: (id: T) => void;
    className?: string;
}

function normalizeIconClass(icon: string): string {
    const trimmed = icon.trim();
    if (trimmed.startsWith('fas ') || trimmed.startsWith('far ') || trimmed.startsWith('fab ')) {
        return trimmed;
    }
    return `fas ${trimmed}`;
}

export function Tabs<T extends string>({
    items,
    active,
    onChange,
    className = '',
}: TabsProps<T>): JSX.Element {
    return (
        <div
            role="tablist"
            class={`inline-flex items-center gap-1 p-1 rounded-xl bg-slate-950/60 border border-white/5 overflow-x-auto max-w-full ${className}`.trim()}
        >
            {items.map((item) => {
                const isActive = item.id === active;
                return (
                    <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onChange(item.id)}
                        class={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap cursor-pointer ${
                            isActive
                                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30 shadow-sm'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
                        }`}
                    >
                        {item.icon && (
                            <i class={normalizeIconClass(item.icon)} aria-hidden="true" />
                        )}
                        <span>{item.label}</span>
                        {item.badge !== undefined && item.badge !== null && (
                            <span
                                class={`px-1.5 py-0.5 rounded-full text-[0.65rem] font-bold font-mono leading-none ${
                                    isActive
                                        ? 'bg-sky-400/20 text-sky-300'
                                        : 'bg-slate-800 text-slate-400'
                                }`}
                            >
                                {item.badge}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
