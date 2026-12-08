import { useState } from 'preact/hooks';
import { apiPost } from '../../lib';
import { Button } from '../../components/ui';
import type { TelemetryKey } from './types';

export interface FormulaEditorProps {
    value: string;
    deviceId: string;
    availableKeys: TelemetryKey[];
    onChange: (val: string) => void;
}

interface FormulaEvalResult {
    result?: string;
    error?: string;
    success: boolean;
}

export function FormulaEditor({
    value,
    deviceId,
    availableKeys,
    onChange,
}: FormulaEditorProps) {
    const [liveResult, setLiveResult] = useState<FormulaEvalResult | null>(null);
    const [checking, setChecking] = useState(false);
    const [showAutocomplete, setShowAutocomplete] = useState(false);
    const [autocompleteQuery, setAutocompleteQuery] = useState('');
    const [cursorPos, setCursorPos] = useState(0);

    const checkFormula = async (formula: string) => {
        if (!formula) return;
        setChecking(true);
        try {
            const data = await apiPost<FormulaEvalResult>('/plswk/api/config/evaluate-formula', {
                formula,
                deviceId,
            });
            setLiveResult(data);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Evaluation failed';
            setLiveResult({ success: false, error: message });
        } finally {
            setChecking(false);
        }
    };

    const handleInput = (e: Event) => {
        const target = e.target as HTMLInputElement;
        const val = target.value;
        const cursor = target.selectionStart || 0;
        onChange(val);

        const textBeforeCursor = val.substring(0, cursor);
        const lastBracketMatch = textBeforeCursor.match(/\[([^\]]*)$/);

        if (lastBracketMatch) {
            setAutocompleteQuery(lastBracketMatch[1]);
            setShowAutocomplete(true);
            setCursorPos(cursor);
        } else {
            setShowAutocomplete(false);
        }
    };

    const handleSelectKey = (key: string) => {
        const textBeforeCursor = value.substring(0, cursorPos);
        const textAfterCursor = value.substring(cursorPos);
        const textBeforeBracket = textBeforeCursor.replace(/\[([^\]]*)$/, '');

        let remainder = textAfterCursor;
        if (remainder.startsWith(']')) {
            remainder = remainder.substring(1);
        }

        onChange(`${textBeforeBracket}[${key}]${remainder}`);
        setShowAutocomplete(false);
    };

    const filteredKeys =
        availableKeys
            ?.filter((k) =>
                k?.key?.toLowerCase()?.includes((autocompleteQuery || '').toLowerCase())
            )
            .slice(0, 100) || [];

    return (
        <div class="flex flex-col gap-2 relative">
            <label class="text-sm font-semibold text-slate-300">Formula / Calculation</label>
            <div class="flex gap-2">
                <input
                    type="text"
                    class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 font-mono focus:border-sky-500 focus:outline-none"
                    value={value}
                    onInput={handleInput}
                    onClick={handleInput}
                    onKeyUp={handleInput}
                    placeholder="e.g. [meter-main] - [meter-sub]"
                />
                <Button
                    variant="secondary"
                    size="sm"
                    loading={checking}
                    disabled={!value}
                    onClick={() => void checkFormula(value)}
                >
                    Check
                </Button>
            </div>
            {showAutocomplete && filteredKeys.length > 0 && (
                <div class="absolute left-0 right-16 top-[70px] max-h-48 overflow-y-auto bg-slate-800 border border-slate-600 rounded-lg shadow-2xl z-50 flex flex-col custom-scrollbar">
                    {filteredKeys.map((k) => (
                        <div
                            key={k.key}
                            class="px-3 py-2 border-b border-slate-700/50 hover:bg-sky-500/20 cursor-pointer text-sm flex justify-between items-center transition-colors"
                            onClick={() => handleSelectKey(k.key)}
                        >
                            <div class="flex flex-col">
                                <span class="font-mono text-slate-200">{k.key}</span>
                                {k.name && <span class="text-xs text-slate-400">{k.name}</span>}
                            </div>
                            {k.units && (
                                <span class="text-xs bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">
                                    {k.units}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            )}
            {liveResult && (
                <div
                    class={`text-xs p-2 rounded ${
                        liveResult.success
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : 'bg-red-500/10 text-red-400 border border-red-500/20'
                    }`}
                >
                    {liveResult.success ? (
                        <span>
                            <i class="fas fa-check-circle mr-1" aria-hidden="true"></i>
                            Live result: <strong>{liveResult.result}</strong>
                        </span>
                    ) : (
                        <span>
                            <i class="fas fa-exclamation-circle mr-1" aria-hidden="true"></i>
                            Error: {liveResult.error}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
