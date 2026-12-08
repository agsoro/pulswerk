import type { ComponentChildren, JSX } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect } from 'preact/hooks';
import { useEscapeKey } from '../../hooks/useModal';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    size?: ModalSize;
    /** On mobile viewports, anchor as a bottom sheet when true. */
    mobileSheet?: boolean;
    footer?: ComponentChildren;
    dataTestId?: string;
    children?: ComponentChildren;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
};

/**
 * Accessible Preact Portal modal supporting Escape key, backdrop click-to-close,
 * and preserving `.fixed.inset-0` for E2E test selectors.
 */
export function Modal({
    open,
    onClose,
    title,
    subtitle,
    size = 'md',
    mobileSheet = false,
    footer,
    dataTestId,
    children,
}: ModalProps): JSX.Element | null {
    useEscapeKey(open, onClose);

    useEffect(() => {
        if (!open || typeof document === 'undefined') return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [open]);

    if (!open || typeof document === 'undefined') {
        return null;
    }

    const containerAlign = mobileSheet
        ? 'items-end sm:items-center p-0 sm:p-4'
        : 'items-center p-4';

    const panelShape = mobileSheet
        ? 'rounded-t-2xl sm:rounded-2xl max-h-[90vh]'
        : 'rounded-2xl max-h-[90vh]';

    const handleBackdropClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) {
            onClose();
        }
    };

    const content = (
        <div
            class={`fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex justify-center ${containerAlign} animate-fade-in`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            data-testid={dataTestId}
            onClick={handleBackdropClick}
        >
            <div
                class={`w-full ${SIZE_CLASSES[size]} ${panelShape} bg-slate-900 border border-white/10 shadow-2xl flex flex-col overflow-hidden`}
            >
                {/* Header */}
                <div class="px-6 py-4 border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
                    <div class="min-w-0">
                        <h3 class="text-lg font-bold text-white tracking-tight truncate">
                            {title}
                        </h3>
                        {subtitle && (
                            <p class="mt-0.5 text-xs text-slate-400 truncate">{subtitle}</p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        class="w-8 h-8 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 text-slate-400 hover:text-white border border-white/10 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                        <i class="fas fa-times text-sm" aria-hidden="true" />
                    </button>
                </div>

                {/* Body */}
                <div class="px-6 py-5 overflow-y-auto flex-1">{children}</div>

                {/* Footer */}
                {footer && (
                    <div class="px-6 py-4 bg-slate-800/50 border-t border-white/5 flex items-center justify-end gap-3 shrink-0">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );

    const portalTarget = document.getElementById('modal-root') ?? document.body;
    return createPortal(content, portalTarget);
}
