import type { ComponentChildren, JSX } from 'preact';

export interface FormFieldProps {
    label: string;
    htmlFor?: string;
    error?: string | null;
    hint?: string;
    required?: boolean;
    children: ComponentChildren;
    className?: string;
}

export function FormField({
    label,
    htmlFor,
    error,
    hint,
    required = false,
    children,
    className = '',
}: FormFieldProps): JSX.Element {
    return (
        <div class={`flex flex-col gap-1.5 ${className}`.trim()}>
            <label
                for={htmlFor}
                class="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1"
            >
                <span>{label}</span>
                {required && (
                    <span class="text-red-400" aria-hidden="true">
                        *
                    </span>
                )}
            </label>
            {children}
            {error ? (
                <p class="text-xs font-medium text-red-400 flex items-center gap-1.5" role="alert">
                    <i class="fas fa-exclamation-circle text-[0.7rem]" aria-hidden="true" />
                    <span>{error}</span>
                </p>
            ) : (
                hint && <p class="text-xs text-slate-400">{hint}</p>
            )}
        </div>
    );
}
