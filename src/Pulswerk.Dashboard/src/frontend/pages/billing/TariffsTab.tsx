import { useState, useEffect } from 'preact/hooks';
import { t } from '../../i18n';
import { apiPost, notify } from '../../lib';
import type { TariffConfig } from './types';

export interface TariffsTabProps {
    tariffs: TariffConfig;
    onUpdated: () => Promise<void>;
}

export function TariffsTab({ tariffs, onUpdated }: TariffsTabProps) {
    const [draft, setDraft] = useState<TariffConfig>(tariffs);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setDraft(tariffs);
    }, [tariffs.ratePerKwh, tariffs.baseMonthlyFee]);

    const handleSubmit = async (e: Event) => {
        e.preventDefault();
        setSaving(true);
        try {
            await apiPost('/plswk/api/billing/tariffs', draft);
            notify.success(t('bill_tariffs_updated'));
            await onUpdated();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div class="glass p-6 rounded-xl border border-slate-700/60 max-w-lg">
            <h3 class="font-bold text-slate-50 text-base mb-4 border-b border-slate-700 pb-2">
                {t('bill_tariffs_settings')}
            </h3>
            <form onSubmit={handleSubmit} class="flex flex-col gap-5">
                <div class="flex flex-col gap-1.5">
                    <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                        {t('bill_rate_kwh')}
                    </label>
                    <div class="relative">
                        <span class="absolute left-3 top-2 text-slate-400 text-sm font-semibold">€</span>
                        <input
                            type="number"
                            step="0.001"
                            required
                            value={draft.ratePerKwh}
                            onInput={(e) =>
                                setDraft({
                                    ...draft,
                                    ratePerKwh: parseFloat((e.target as HTMLInputElement).value),
                                })
                            }
                            class="form-input pl-8 font-mono"
                        />
                    </div>
                    <span class="text-[0.68rem] text-slate-500">{t('bill_rate_desc')}</span>
                </div>

                <div class="flex flex-col gap-1.5">
                    <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                        {t('bill_base_fee')}
                    </label>
                    <div class="relative">
                        <span class="absolute left-3 top-2 text-slate-400 text-sm font-semibold">€</span>
                        <input
                            type="number"
                            step="0.01"
                            required
                            value={draft.baseMonthlyFee}
                            onInput={(e) =>
                                setDraft({
                                    ...draft,
                                    baseMonthlyFee: parseFloat((e.target as HTMLInputElement).value),
                                })
                            }
                            class="form-input pl-8 font-mono"
                        />
                    </div>
                    <span class="text-[0.68rem] text-slate-500">{t('bill_base_desc')}</span>
                </div>

                <button
                    type="submit"
                    disabled={saving}
                    class="py-2.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors mt-2 disabled:opacity-50"
                >
                    <i class={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-check'} mr-1.5`}></i>
                    {t('bill_apply_model')}
                </button>
            </form>
        </div>
    );
}
