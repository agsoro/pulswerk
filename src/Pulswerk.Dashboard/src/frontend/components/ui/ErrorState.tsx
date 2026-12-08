import type { JSX } from 'preact';

export interface ErrorStateProps {
    message: string;
    onRetry?: () => void;
    retryLabel?: string;
    compact?: boolean;
    className?: string;
}

export function ErrorState({
    message,
    onRetry,
    retryLabel = 'Retry',
    compact = false,
    className = '',
}: ErrorStateProps): JSX.Element {
    return (
        <div
            role="alert"
            class={`rounded-xl bg-red-500/10 border border-red-500/20 flex ${
                compact
                    ? 'items-center justify-between gap-3 px-4 py-3'
                    : 'flex-col items-center justify-center text-center py-10 px-6 gap-3'
            } ${className}`.trim()}
        >
            <div class={`flex items-center gap-3 ${compact ? 'min-w-0' : 'flex-col'}`}>
                <i
                    class={`fas fa-exclamation-triangle text-red-400 ${
                        compact ? 'text-base shrink-0' : 'text-2xl'
                    }`}
                    aria-hidden="true"
                />
                <p class="text-sm font-medium text-red-200 break-words">{message}</p>
            </div>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-500/20 text-red-200 border border-red-500/30 hover:bg-red-500/30 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                    <i class="fas fa-redo text-[0.7rem]" aria-hidden="true" />
                    <span>{retryLabel}</span>
                </button>
            )}
        </div>
    );
}
