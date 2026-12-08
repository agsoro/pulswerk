import type { ComponentChildren, JSX } from 'preact';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends Omit<JSX.HTMLAttributes<HTMLButtonElement>, 'size' | 'icon'> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    /** FontAwesome 5 icon class, e.g. "fas fa-plus" or "fa-plus". */
    icon?: string;
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    children?: ComponentChildren;
    className?: string;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
    primary:
        'bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold border border-sky-400/30 shadow-sm shadow-sky-500/20',
    secondary:
        'bg-slate-800/90 hover:bg-slate-700/90 text-slate-100 font-semibold border border-slate-700/80',
    ghost:
        'bg-transparent hover:bg-white/5 text-slate-300 hover:text-white font-medium border border-transparent',
    danger:
        'bg-red-500/15 hover:bg-red-500/25 text-red-400 hover:text-red-300 font-semibold border border-red-500/25',
    icon:
        'bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 hover:text-white border border-white/10',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-xs gap-1.5',
    md: 'px-4 py-2 text-sm gap-2',
};

const ICON_ONLY_SIZE_CLASSES: Record<ButtonSize, string> = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-9 h-9 text-sm',
};

function normalizeIconClass(icon: string): string {
    const trimmed = icon.trim();
    if (trimmed.startsWith('fas ') || trimmed.startsWith('far ') || trimmed.startsWith('fab ')) {
        return trimmed;
    }
    return `fas ${trimmed}`;
}

export function Button({
    variant = 'primary',
    size = 'md',
    loading = false,
    icon,
    type = 'button',
    disabled = false,
    children,
    className = '',
    ...rest
}: ButtonProps): JSX.Element {
    const isDisabled = disabled || loading;
    const sizeCls = variant === 'icon' ? ICON_ONLY_SIZE_CLASSES[size] : SIZE_CLASSES[size];

    return (
        <button
            type={type}
            disabled={isDisabled}
            class={`inline-flex items-center justify-center rounded-xl transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-sky-400/50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${sizeCls} ${className}`.trim()}
            {...rest}
        >
            {loading ? (
                <i class="fas fa-spinner fa-spin" aria-hidden="true" />
            ) : (
                icon && <i class={normalizeIconClass(icon)} aria-hidden="true" />
            )}
            {children}
        </button>
    );
}
