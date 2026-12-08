/**
 * Typed notification and confirmation helpers delegating to window.pwToast / window.pwConfirm
 * with graceful fallbacks when global helpers are not yet attached.
 */

type ToastKind = 'success' | 'error' | 'info';

function showFallbackToast(message: string, kind: ToastKind): void {
    if (typeof document === 'undefined') {
        if (kind === 'error') console.error('[notify]', message);
        else console.info('[notify]', message);
        return;
    }

    let container = document.getElementById('pw-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'pw-toast-container';
        container.className = 'fixed bottom-4 right-4 z-[999999] flex flex-col gap-2 pointer-events-none';
        document.body.appendChild(container);
    }

    const styles: Record<ToastKind, { bg: string; border: string; iconColor: string; icon: string }> = {
        success: {
            bg: 'bg-emerald-500/10',
            border: 'border-emerald-500/20',
            iconColor: 'text-emerald-400',
            icon: 'fa-check-circle',
        },
        error: {
            bg: 'bg-red-500/10',
            border: 'border-red-500/20',
            iconColor: 'text-red-400',
            icon: 'fa-exclamation-circle',
        },
        info: {
            bg: 'bg-sky-500/10',
            border: 'border-sky-500/20',
            iconColor: 'text-sky-400',
            icon: 'fa-info-circle',
        },
    };

    const s = styles[kind];
    const toast = document.createElement('div');
    toast.className = `flex items-center gap-3 px-4 py-3 rounded-xl border ${s.bg} ${s.border} backdrop-blur-md shadow-lg transform translate-y-8 opacity-0 transition-all duration-300 pointer-events-auto`;

    const iconEl = document.createElement('i');
    iconEl.className = `fas ${s.icon} ${s.iconColor} text-lg`;
    const textEl = document.createElement('p');
    textEl.className = 'text-sm font-medium text-slate-200';
    textEl.textContent = message;

    toast.appendChild(iconEl);
    toast.appendChild(textEl);
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.remove('translate-y-8', 'opacity-0');
    });

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-x-8');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

export const notify = {
    success(message: string): void {
        if (typeof window !== 'undefined' && typeof window.pwToast === 'function') {
            window.pwToast(message, 'success');
        } else {
            showFallbackToast(message, 'success');
        }
    },
    error(message: string): void {
        if (typeof window !== 'undefined' && typeof window.pwToast === 'function') {
            window.pwToast(message, 'error');
        } else {
            showFallbackToast(message, 'error');
        }
    },
    info(message: string): void {
        showFallbackToast(message, 'info');
    },
};

export async function confirmAction(
    message: string,
    title: string = 'Confirm Action'
): Promise<boolean> {
    if (typeof window !== 'undefined' && typeof window.pwConfirm === 'function') {
        return window.pwConfirm(message, title);
    }
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        return window.confirm(`${title}\n\n${message}`);
    }
    return false;
}
