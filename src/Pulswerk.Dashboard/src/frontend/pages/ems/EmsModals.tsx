import type { JSX } from 'preact';
import { t } from '../../i18n';
import { Modal } from '../../components/ui';
import type { EmsConfigFormState, EnergyConsumer } from './types';

export interface SystemConfigModalProps {
    open: boolean;
    config: EmsConfigFormState;
    saving: boolean;
    onChange: (next: EmsConfigFormState) => void;
    onClose: () => void;
    onSubmit: (e: Event) => void;
}

export function SystemConfigModal({
    open,
    config,
    saving,
    onChange,
    onClose,
    onSubmit,
}: SystemConfigModalProps) {
    const update = <K extends keyof EmsConfigFormState>(key: K, value: EmsConfigFormState[K]) => {
        onChange({ ...config, [key]: value });
    };

    return (
        <Modal open={open} onClose={onClose} title={t('ems_configure_system')}>
            <form onSubmit={onSubmit} class="space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-300 mb-1">{t('ems_grid_limit')} (kW)</label>
                    <input
                        type="number"
                        step="0.5"
                        min="1"
                        max="500"
                        value={config.gridMaxKw}
                        onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                            update('gridMaxKw', parseFloat(e.currentTarget.value) || 8.0)
                        }
                        class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                    />
                    <span class="text-[0.65rem] text-slate-500 mt-1 block">{t('ems_grid_limit_hint')}</span>
                </div>

                {/* Battery Storage Options */}
                <div class="bg-slate-800/60 border border-slate-800 rounded-2xl p-3.5 space-y-3">
                    <div class="flex items-center justify-between">
                        <div class="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="hasBattery"
                                checked={config.hasBattery}
                                onChange={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                    update('hasBattery', e.currentTarget.checked)
                                }
                                class="w-4 h-4 rounded accent-sky-500 cursor-pointer"
                            />
                            <label for="hasBattery" class="font-bold text-slate-200 cursor-pointer">
                                {t('ems_has_battery')}
                            </label>
                        </div>
                        <span class="text-[0.65rem] text-slate-500">{t('ems_has_battery_desc')}</span>
                    </div>

                    {config.hasBattery && (
                        <div class="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                            <div>
                                <label class="block font-bold text-slate-300 mb-1">
                                    {t('ems_battery_max_power')}
                                </label>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="1"
                                    max="50"
                                    value={config.battMaxKw}
                                    onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('battMaxKw', parseFloat(e.currentTarget.value) || 5.0)
                                    }
                                    class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                                />
                                <span class="text-[0.65rem] text-slate-500 mt-1 block">
                                    {t('ems_battery_max_hint')}
                                </span>
                            </div>

                            <div>
                                <label class="block font-bold text-slate-300 mb-1">
                                    {t('ems_reserve_headroom')} (kW)
                                </label>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    max="10"
                                    value={config.battReserveKw}
                                    onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('battReserveKw', parseFloat(e.currentTarget.value) || 1.0)
                                    }
                                    class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                                />
                                <span class="text-[0.65rem] text-slate-500 mt-1 block">
                                    {t('ems_reserve_hint')}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                <div class="space-y-3 pt-2 border-t border-slate-800">
                    <div class="text-[0.7rem] uppercase tracking-wider text-slate-400 font-bold">
                        {t('ems_key_mappings')}
                    </div>

                    <div>
                        <label class="block text-slate-400 mb-1">{t('ems_grid_power_key')}</label>
                        <input
                            type="text"
                            value={config.gridKey}
                            onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                update('gridKey', e.currentTarget.value)
                            }
                            class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                        />
                        <div class="flex items-center justify-between mt-1.5">
                            <span class="text-[0.65rem] text-slate-500 font-mono">{t('ems_sign_rule')}</span>
                            <label class="flex items-center gap-1.5 cursor-pointer text-[0.65rem] text-slate-400">
                                <input
                                    type="checkbox"
                                    checked={config.invertGridSign}
                                    onChange={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('invertGridSign', e.currentTarget.checked)
                                    }
                                    class="w-3.5 h-3.5 rounded accent-sky-500 cursor-pointer"
                                />
                                {t('ems_invert_sign')}
                            </label>
                        </div>
                    </div>

                    <div>
                        <label class="block text-slate-400 mb-1">{t('ems_pv_power_key')}</label>
                        <input
                            type="text"
                            value={config.pvKey}
                            onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                update('pvKey', e.currentTarget.value)
                            }
                            class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                        />
                        <div class="flex items-center justify-between mt-1.5">
                            <span class="text-[0.65rem] text-slate-500 font-mono">{t('ems_sign_rule')}</span>
                            <label class="flex items-center gap-1.5 cursor-pointer text-[0.65rem] text-slate-400">
                                <input
                                    type="checkbox"
                                    checked={config.invertPvSign}
                                    onChange={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('invertPvSign', e.currentTarget.checked)
                                    }
                                    class="w-3.5 h-3.5 rounded accent-sky-500 cursor-pointer"
                                />
                                {t('ems_invert_sign')}
                            </label>
                        </div>
                    </div>

                    {config.hasBattery && (
                        <>
                            <div>
                                <label class="block text-slate-400 mb-1">{t('ems_battery_power_key')}</label>
                                <input
                                    type="text"
                                    value={config.battPowerKey}
                                    onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('battPowerKey', e.currentTarget.value)
                                    }
                                    class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                                />
                                <div class="flex items-center justify-between mt-1.5">
                                    <span class="text-[0.65rem] text-slate-500 font-mono">{t('ems_sign_rule')}</span>
                                    <label class="flex items-center gap-1.5 cursor-pointer text-[0.65rem] text-slate-400">
                                        <input
                                            type="checkbox"
                                            checked={config.invertBattSign}
                                            onChange={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                                update('invertBattSign', e.currentTarget.checked)
                                            }
                                            class="w-3.5 h-3.5 rounded accent-sky-500 cursor-pointer"
                                        />
                                        {t('ems_invert_sign')}
                                    </label>
                                </div>
                            </div>
                            <div>
                                <label class="block text-slate-400 mb-1">{t('ems_battery_soc_key')}</label>
                                <input
                                    type="text"
                                    value={config.battSocKey}
                                    onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        update('battSocKey', e.currentTarget.value)
                                    }
                                    class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                                />
                            </div>
                        </>
                    )}
                </div>

                <div class="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                    <button
                        type="button"
                        onClick={onClose}
                        class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition-all"
                    >
                        {t('ems_cancel')}
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        class="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
                    >
                        {saving && <i class="fas fa-spinner fa-spin"></i>}
                        {t('ems_save_changes')}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

export interface ConsumerModalProps {
    open: boolean;
    consumer: Partial<EnergyConsumer> | null;
    saving: boolean;
    onChange: (next: Partial<EnergyConsumer>) => void;
    onClose: () => void;
    onSubmit: (e: Event) => void;
}

export function ConsumerModal({
    open,
    consumer,
    saving,
    onChange,
    onClose,
    onSubmit,
}: ConsumerModalProps) {
    if (!consumer) return null;

    const title = consumer.id ? t('ems_edit_consumer') : t('ems_add_consumer');

    return (
        <Modal
            open={open}
            onClose={onClose}
            title={title}
            subtitle={consumer.name ? `(${consumer.name})` : undefined}
        >
            <form onSubmit={onSubmit} class="space-y-4 text-xs">
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block font-bold text-slate-300 mb-1">{t('ems_consumer_name')}</label>
                        <input
                            type="text"
                            required
                            value={consumer.name || ''}
                            onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                onChange({ ...consumer, name: e.currentTarget.value })
                            }
                            placeholder={t('ems_consumer_name_placeholder')}
                            class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                        />
                    </div>

                    <div>
                        <label class="block font-bold text-slate-300 mb-1">{t('ems_priority')}</label>
                        <input
                            type="number"
                            min="1"
                            max="10"
                            value={consumer.priority ?? 1}
                            onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                onChange({ ...consumer, priority: parseInt(e.currentTarget.value, 10) || 1 })
                            }
                            class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                        />
                        <span class="text-[0.65rem] text-slate-500 mt-0.5 block">{t('ems_priority_hint')}</span>
                    </div>
                </div>

                {/* Tier 1: Uncontrollable Base Power */}
                <div class="bg-slate-800/60 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                    <div class="flex items-center justify-between">
                        <label class="font-bold text-slate-200">{t('ems_base_tier')}</label>
                        <span class="text-[0.65rem] text-purple-400 font-mono">{t('ems_tier1_badge')}</span>
                    </div>
                    <div class="flex items-center gap-3">
                        <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={consumer.basePowerKw ?? 0.0}
                            onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                onChange({ ...consumer, basePowerKw: parseFloat(e.currentTarget.value) || 0.0 })
                            }
                            class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                        />
                        <span class="text-xs font-bold text-slate-400">kW</span>
                    </div>
                    <span class="text-[0.65rem] text-slate-500 block">{t('ems_base_tier_hint')}</span>
                </div>

                {/* Tier 2: Optional Controllable Tier */}
                <div class="bg-slate-800/60 border border-slate-800 rounded-2xl p-3.5 space-y-3">
                    <div class="flex items-center justify-between">
                        <div class="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="hasOptionalTier"
                                checked={consumer.hasOptionalTier ?? true}
                                onChange={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                    onChange({ ...consumer, hasOptionalTier: e.currentTarget.checked })
                                }
                                class="w-4 h-4 rounded accent-sky-500 cursor-pointer"
                            />
                            <label for="hasOptionalTier" class="font-bold text-slate-200 cursor-pointer">
                                {t('ems_optional_tier')}
                            </label>
                        </div>
                        <span class="text-[0.65rem] text-cyan-400 font-mono">{t('ems_tier2_badge')}</span>
                    </div>

                    {consumer.hasOptionalTier && (
                        <div class="space-y-3 pt-2 border-t border-slate-800">
                            <div class="grid grid-cols-3 gap-3">
                                <div>
                                    <label class="block font-bold text-slate-300 mb-1">
                                        {t('ems_max_power')} (kW)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.5"
                                        value={consumer.maxOptionalKw ?? 8.0}
                                        onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                            onChange({
                                                ...consumer,
                                                maxOptionalKw: parseFloat(e.currentTarget.value) || 8.0,
                                            })
                                        }
                                        class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                                    />
                                    <span class="text-[0.6rem] text-slate-500 mt-0.5 block">
                                        {t('ems_max_optional_hint')}
                                    </span>
                                </div>

                                <div>
                                    <label class="block font-bold text-slate-300 mb-1">
                                        {t('ems_min_power')} (kW)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={consumer.minOptionalKw ?? 0.0}
                                        onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                            onChange({
                                                ...consumer,
                                                minOptionalKw: parseFloat(e.currentTarget.value) || 0.0,
                                            })
                                        }
                                        class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                                    />
                                    <span class="text-[0.6rem] text-slate-500 mt-0.5 block">
                                        {t('ems_min_optional_hint')}
                                    </span>
                                </div>

                                <div>
                                    <label class="block font-bold text-slate-300 mb-1">
                                        {t('ems_standby_power')}
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={consumer.standbyOptionalKw ?? 0.0}
                                        onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                            onChange({
                                                ...consumer,
                                                standbyOptionalKw: parseFloat(e.currentTarget.value) || 0.0,
                                            })
                                        }
                                        class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:border-sky-500 outline-none"
                                    />
                                    <span class="text-[0.6rem] text-slate-500 mt-0.5 block">
                                        {t('ems_standby_hint')}
                                    </span>
                                </div>
                            </div>

                            <div>
                                <label class="block text-slate-400 mb-1">{t('ems_force_power_key')}</label>
                                <input
                                    type="text"
                                    value={consumer.forcePowerKey || ''}
                                    onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                                        onChange({ ...consumer, forcePowerKey: e.currentTarget.value })
                                    }
                                    placeholder={t('ems_force_key_placeholder')}
                                    class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                                />
                            </div>
                        </div>
                    )}
                </div>

                <div>
                    <label class="block text-slate-400 mb-1">{t('ems_actual_power_key')}</label>
                    <input
                        type="text"
                        value={consumer.actualPowerKey || ''}
                        onInput={(e: JSX.TargetedEvent<HTMLInputElement>) =>
                            onChange({ ...consumer, actualPowerKey: e.currentTarget.value })
                        }
                        placeholder={t('ems_actual_key_placeholder')}
                        class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono focus:border-sky-500 outline-none"
                    />
                </div>

                <div class="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                    <button
                        type="button"
                        onClick={onClose}
                        class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition-all"
                    >
                        {t('ems_cancel')}
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        class="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
                    >
                        {saving && <i class="fas fa-spinner fa-spin"></i>}
                        {consumer.id ? t('ems_save_changes') : t('ems_add_consumer')}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
