import type { ConnectionField, DeviceField } from './types';

export interface FieldRendererProps {
    field: ConnectionField | DeviceField;
    value: unknown;
    onChange: (val: unknown) => void;
    accent: 'amber' | 'sky';
    /** For select fields that depend on external data (e.g. connections). */
    options?: string[];
}

export function FieldRenderer({
    field,
    value,
    onChange,
    accent,
    options,
}: FieldRendererProps) {
    const accentClass = accent === 'amber' ? 'focus:border-amber-500' : 'focus:border-sky-500';
    const baseInput = `bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm ${accentClass} focus:outline-none`;

    const displayValue = Array.isArray(value)
        ? value.join('/')
        : value !== undefined && value !== null
          ? String(value)
          : '';

    return (
        <div class="flex flex-col gap-1.5">
            <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                {field.label}
                {field.required && <span class="text-red-400 ml-0.5">*</span>}
            </label>
            {field.type === 'checkbox' ? (
                <label class="flex items-center gap-2 cursor-pointer select-none py-1">
                    <input
                        type="checkbox"
                        checked={Boolean(value)}
                        onChange={(e) => onChange((e.target as HTMLInputElement).checked)}
                        class="w-4 h-4 rounded accent-amber-500"
                    />
                    <span class="text-sm text-slate-300">Enabled</span>
                </label>
            ) : field.type === 'select' ? (
                <select
                    class={`${baseInput} appearance-none`}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange((e.target as HTMLSelectElement).value)}
                >
                    <option value="">— Select —</option>
                    {(options || field.options || []).map((o) => (
                        <option key={o} value={o}>
                            {o}
                        </option>
                    ))}
                </select>
            ) : (
                <input
                    type={
                        field.type === 'password'
                            ? 'password'
                            : field.type === 'number'
                              ? 'number'
                              : 'text'
                    }
                    class={baseInput}
                    value={displayValue}
                    placeholder={field.placeholder}
                    onInput={(e) => {
                        const v = (e.target as HTMLInputElement).value;
                        onChange(field.type === 'number' ? (v === '' ? undefined : Number(v)) : v);
                    }}
                />
            )}
            {field.help && <span class="text-[11px] text-slate-500 leading-relaxed">{field.help}</span>}
        </div>
    );
}
