import type { JSX } from 'preact';

export interface InlineSpinnerProps {
    size?: 'xs' | 'sm' | 'md' | 'lg';
    className?: string;
}

const SIZE_CLASSES: Record<NonNullable<InlineSpinnerProps['size']>, string> = {
    xs: 'text-xs',
    sm: 'text-sm',
    md: 'text-base',
    lg: 'text-xl',
};

export function InlineSpinner({ size = 'sm', className = '' }: InlineSpinnerProps): JSX.Element {
    return (
        <i
            class={`fas fa-spinner fa-spin text-sky-400 ${SIZE_CLASSES[size]} ${className}`.trim()}
            aria-hidden="true"
        />
    );
}

export interface PageLoaderProps {
    label?: string;
    className?: string;
}

export function PageLoader({ label = 'Loading...', className = '' }: PageLoaderProps): JSX.Element {
    return (
        <div
            class={`flex flex-col items-center justify-center gap-3 py-16 px-6 text-slate-400 ${className}`.trim()}
            role="status"
            aria-live="polite"
        >
            <i class="fas fa-spinner fa-spin text-3xl text-sky-400" aria-hidden="true" />
            {label && <p class="text-sm font-medium text-slate-400">{label}</p>}
        </div>
    );
}
