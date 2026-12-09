import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { RollingEnergyLine } from './RollingEnergyLine';
import { formatKwh, getConsumerIconConfig, openTelemetryDetails } from './types';
import type { ConsumerControlMode, EnergyConsumer, EnergySystemSnapshot } from './types';

function isWallboxConsumer(c: EnergyConsumer): boolean {
    const n = (c.name || '').toLowerCase();
    const id = (c.id || '').toLowerCase();
    const fk = (c.forcePowerKey || '').toLowerCase();
    return (
        fk.endsWith('_force_power') ||
        n.includes('wallbox') ||
        n.includes('ev') ||
        n.includes('charger') ||
        n.includes('lade') ||
        id.startsWith('wb-') ||
        id.includes('wallbox')
    );
}

export interface ConsumersSectionProps {
    snapshot: EnergySystemSnapshot | null;
    onAddConsumer: () => void;
    onEditConsumer: (consumer: EnergyConsumer) => void;
    onDeleteConsumer: (id: string, name: string) => void;
    onChangeMode: (id: string, mode: ConsumerControlMode) => void;
    updatingModeId?: string | null;
}

export function ConsumersSection({
    snapshot,
    onAddConsumer,
    onEditConsumer,
    onDeleteConsumer,
    onChangeMode,
    updatingModeId,
}: ConsumersSectionProps) {
    const [wallboxesExpanded, setWallboxesExpanded] = useState(false);

    const controllableConsumers = snapshot?.consumers?.filter(c => c.hasOptionalTier) ?? [];
    const uncontrollableConsumers = snapshot?.consumers?.filter(c => !c.hasOptionalTier) ?? [];

    const wallboxConsumers = controllableConsumers.filter(isWallboxConsumer);
    const groupWallboxes = wallboxConsumers.length > 1;
    const individualControllable = groupWallboxes
        ? controllableConsumers.filter(c => !isWallboxConsumer(c))
        : controllableConsumers;

    // Summed metrics for grouped wallboxes
    const wbTotalAllocated = wallboxConsumers.reduce((s, c) => s + (c.allocatedPowerKw ?? 0), 0);
    const wbTotalActual = wallboxConsumers.reduce((s, c) => s + (c.actualPowerKw ?? 0), 0);
    const wbTotal24h = wallboxConsumers.reduce((s, c) => s + (c.energy24hKwh ?? 0), 0);
    const wbTotal30d = wallboxConsumers.reduce((s, c) => s + (c.energy30dKwh ?? 0), 0);
    const wbTotal1y = wallboxConsumers.reduce((s, c) => s + (c.energy1yKwh ?? 0), 0);
    const wbActiveCount = wallboxConsumers.filter(c => c.isActivelyDemanding || (c.actualPowerKw ?? 0) > 0.1).length;
    const wbFullCount = wallboxConsumers.filter(c => (c.mode ?? 'Auto') === 'FullPower').length;
    const wbOffCount = wallboxConsumers.filter(c => (c.mode ?? 'Auto') === 'Off').length;
    const wbAutoCount = wallboxConsumers.length - wbFullCount - wbOffCount;

    const sortedWallboxes = groupWallboxes
        ? [...wallboxConsumers].sort((a, b) => {
              const aActive = a.isActivelyDemanding || (a.actualPowerKw ?? 0) > 0.1 ? 1 : 0;
              const bActive = b.isActivelyDemanding || (b.actualPowerKw ?? 0) > 0.1 ? 1 : 0;
              if (aActive !== bActive) return bActive - aActive;
              if (a.priority !== b.priority) return a.priority - b.priority;
              return (a.name || a.id).localeCompare(b.name || b.id, undefined, {
                  numeric: true,
                  sensitivity: 'base',
              });
          })
        : [];

    return (
        <div class="space-y-4">
            <div class="flex items-center justify-between px-1">
                <h2 class="text-xs uppercase tracking-widest font-black text-slate-400 flex items-center gap-2">
                    <i class="fas fa-charging-station text-cyan-400"></i>
                    {t('ems_consumers_title')}
                </h2>
                <div class="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onAddConsumer}
                        class="text-xs font-bold text-sky-400 hover:text-sky-300 transition-colors flex items-center gap-1"
                    >
                        <i class="fas fa-plus"></i>
                        {t('ems_add_consumer')}
                    </button>
                </div>
            </div>

            {/* Summed Wallboxes Summary Card (expandable to compact rows) */}
            {groupWallboxes && (
                <div
                    class={`bg-slate-900/70 border rounded-2xl p-5 shadow-lg relative overflow-hidden transition-all ${
                        wbActiveCount > 0
                            ? 'border-cyan-500/40 shadow-cyan-500/5'
                            : 'border-slate-800/90 hover:border-cyan-500/30'
                    }`}
                >
                    <div
                        onClick={() => setWallboxesExpanded(prev => !prev)}
                        class="flex items-center justify-between gap-2 mb-3 cursor-pointer select-none group/wbhdr"
                    >
                        <div class="flex items-center gap-2.5 min-w-0">
                            <div
                                class={`w-8 h-8 rounded-xl flex items-center justify-center text-xs border shrink-0 ${
                                    wbActiveCount > 0
                                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                                        : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400'
                                }`}
                            >
                                <i class="fas fa-charging-station"></i>
                            </div>
                            <div class="min-w-0">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <h3 class="text-sm font-bold text-slate-200 group-hover/wbhdr:text-white transition-colors">
                                        Wallboxes
                                    </h3>
                                    <span class="px-1.5 py-0.5 rounded text-[0.65rem] font-bold font-mono bg-slate-800 text-slate-300 border border-slate-700">
                                        {wallboxConsumers.length}
                                    </span>
                                    {wbActiveCount > 0 && (
                                        <span class="text-[0.65rem] font-bold px-2 py-0.5 rounded border bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                                            {wbActiveCount} aktiv
                                        </span>
                                    )}
                                </div>
                                <div class="text-[0.65rem] text-slate-400 font-mono mt-0.5 flex items-center gap-2 flex-wrap">
                                    <span>{wbAutoCount} {t('ems_mode_auto')}</span>
                                    {wbFullCount > 0 && (
                                        <span class="text-cyan-400">· {wbFullCount} {t('ems_mode_full')}</span>
                                    )}
                                    {wbOffCount > 0 && (
                                        <span class="text-rose-400">· {wbOffCount} {t('ems_mode_off')}</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={e => {
                                e.stopPropagation();
                                setWallboxesExpanded(prev => !prev);
                            }}
                            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-[0.7rem] font-bold text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                            aria-expanded={wallboxesExpanded}
                        >
                            <span>{wallboxesExpanded ? '−' : `+ ${wallboxConsumers.length}`}</span>
                            <i
                                class={`fas fa-chevron-${wallboxesExpanded ? 'up' : 'down'} text-[0.6rem] text-slate-400`}
                            ></i>
                        </button>
                    </div>

                    <div class="grid grid-cols-2 gap-4 mt-2">
                        <div>
                            <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                {t('ems_allocated_power')}
                            </div>
                            <div
                                onClick={() => openTelemetryDetails('ems_total_optional_load')}
                                class="cursor-pointer group/wballoc inline-flex items-baseline hover:opacity-85 transition-all"
                                title="View telemetry details: ems_total_optional_load"
                            >
                                <span class="text-2xl font-black text-slate-100 group-hover/wballoc:text-sky-400 transition-colors tabular-nums">
                                    {wbTotalAllocated.toFixed(1)}
                                </span>
                                <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                            </div>
                        </div>

                        <div>
                            <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                {t('ems_actual_power')}
                            </div>
                            <div
                                onClick={() => openTelemetryDetails('ems_controllable_load')}
                                class="cursor-pointer group/wbact inline-flex items-baseline hover:opacity-85 transition-all"
                                title="View telemetry details: ems_controllable_load"
                            >
                                <span class="text-2xl font-black text-cyan-400 group-hover/wbact:text-cyan-300 transition-colors tabular-nums">
                                    {wbTotalActual.toFixed(1)}
                                </span>
                                <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                                <i class="fas fa-chart-area text-[0.65rem] text-slate-600 group-hover/wbact:text-cyan-400 ml-1.5 opacity-0 group-hover/wbact:opacity-100 transition-all"></i>
                            </div>
                        </div>
                    </div>

                    {/* Summed Rolling Energy Footer */}
                    <div class="mt-3 pt-3 border-t border-slate-800/80">
                        <RollingEnergyLine
                            label={t('ems_consumed')}
                            h24={wbTotal24h}
                            d30={wbTotal30d}
                            y1={wbTotal1y}
                            accentClass="text-cyan-400"
                            onOpen={openTelemetryDetails}
                            telemetryKey="ems_controllable_24h"
                        />
                    </div>

                    {/* Expanded Compact Wallbox List */}
                    {wallboxesExpanded && (
                        <div class="mt-3 pt-3 border-t border-slate-800/80 space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                            {sortedWallboxes.map(consumer => {
                                const mode: ConsumerControlMode = consumer.mode ?? 'Auto';
                                const isFullPower = mode === 'FullPower';
                                const isOff = mode === 'Off';
                                const isActive = consumer.isActivelyDemanding || (consumer.actualPowerKw ?? 0) > 0.1;
                                const modeBusy = updatingModeId === consumer.id;
                                const cleanId = (consumer.id || '').toLowerCase().replace(/-/g, '_');
                                const actualKey =
                                    consumer.actualPowerKey || (cleanId ? `ems_${cleanId}_actual_power` : '');
                                const allocatedKey =
                                    consumer.forcePowerKey || (cleanId ? `ems_${cleanId}_allocated_power` : '');

                                return (
                                    <div
                                        key={consumer.id}
                                        class={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
                                            isActive
                                                ? 'bg-cyan-500/5 border-cyan-500/30'
                                                : 'bg-slate-950/50 border-slate-800/70 hover:border-slate-700'
                                        }`}
                                    >
                                        {/* Name + Priority + Status */}
                                        <div class="flex items-center gap-2 min-w-0 flex-1">
                                            <span
                                                class={`w-2 h-2 rounded-full shrink-0 ${
                                                    isActive
                                                        ? 'bg-emerald-400'
                                                        : isOff
                                                          ? 'bg-rose-400/70'
                                                          : 'bg-slate-600'
                                                }`}
                                            ></span>
                                            <span
                                                class="font-semibold text-slate-200 truncate"
                                                title={`${consumer.name} (${consumer.status || ''})`}
                                            >
                                                {consumer.name || consumer.id}
                                            </span>
                                            <span class="px-1 py-0.25 rounded text-[0.6rem] font-mono font-bold bg-slate-800 text-slate-400 border border-slate-700/80 shrink-0">
                                                P{consumer.priority}
                                            </span>
                                        </div>

                                        {/* Compact Mode Switch */}
                                        <div class="inline-flex items-center gap-0.5 bg-slate-900/90 border border-slate-800 rounded-lg p-0.5 shrink-0">
                                            {(
                                                [
                                                    { key: 'Auto' as const, label: t('ems_mode_auto'), icon: 'fa-sun', active: 'bg-emerald-500/20 text-emerald-300' },
                                                    { key: 'FullPower' as const, label: t('ems_mode_full'), icon: 'fa-bolt', active: 'bg-cyan-500/20 text-cyan-300' },
                                                    { key: 'Off' as const, label: t('ems_mode_off'), icon: 'fa-power-off', active: 'bg-rose-500/20 text-rose-300' },
                                                ]
                                            ).map(opt => {
                                                const selected = mode === opt.key;
                                                return (
                                                    <button
                                                        key={opt.key}
                                                        type="button"
                                                        disabled={modeBusy || selected}
                                                        onClick={() => onChangeMode(consumer.id, opt.key)}
                                                        title={opt.label}
                                                        class={`inline-flex items-center justify-center w-6 h-6 rounded text-[0.65rem] transition-colors ${
                                                            selected
                                                                ? opt.active
                                                                : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'
                                                        } disabled:cursor-default`}
                                                    >
                                                        <i class={`fas ${opt.icon}`}></i>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Setpoint / Actual Power */}
                                        <div class="flex items-center gap-2 font-mono tabular-nums shrink-0 text-[0.72rem]">
                                            <button
                                                type="button"
                                                onClick={() => openTelemetryDetails(allocatedKey)}
                                                title={`Sollwert: ${allocatedKey}`}
                                                class={`hover:underline underline-offset-2 cursor-pointer ${
                                                    isFullPower ? 'text-cyan-400 font-bold' : 'text-slate-400'
                                                }`}
                                            >
                                                {consumer.allocatedPowerKw.toFixed(1)}
                                            </button>
                                            <span class="text-slate-600">/</span>
                                            <button
                                                type="button"
                                                onClick={() => openTelemetryDetails(actualKey)}
                                                title={`Ist-Leistung: ${actualKey}`}
                                                class={`font-bold hover:underline underline-offset-2 cursor-pointer ${
                                                    isActive ? 'text-sky-400' : 'text-slate-300'
                                                }`}
                                            >
                                                {consumer.actualPowerKw.toFixed(1)} kW
                                            </button>
                                        </div>

                                        {/* Edit / Delete */}
                                        <div class="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => onEditConsumer(consumer)}
                                                class="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-sky-400 flex items-center justify-center text-[0.65rem] transition-all"
                                                title={t('ems_edit_consumer')}
                                            >
                                                <i class="fas fa-pencil-alt"></i>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeleteConsumer(consumer.id, consumer.name)}
                                                class="w-6 h-6 rounded-md bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 flex items-center justify-center text-[0.65rem] transition-all"
                                                title={t('ems_delete_consumer')}
                                            >
                                                <i class="fas fa-trash"></i>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Individual Controllable Consumers List */}
            {individualControllable.map((consumer) => {
                const mode: ConsumerControlMode = consumer.mode ?? 'Auto';
                const isFullPower = mode === 'FullPower';
                const isOff = mode === 'Off';
                const optQuota = consumer.maxOptionalKw ?? 8.0;
                const isBoosted = isFullPower || consumer.allocatedPowerKw > (consumer.basePowerKw ?? 0) + optQuota + 0.1;
                const isIdle = !isFullPower && !isOff && !consumer.isActivelyDemanding;
                const hasUnused = (consumer.unusedPowerKw ?? 0) > 0.1;
                const iconCfg = getConsumerIconConfig(consumer.name, consumer.id);
                const modeBusy = updatingModeId === consumer.id;

                const cleanId = (consumer.id || '').toLowerCase().replace(/-/g, '_');
                const actualKey = consumer.actualPowerKey || (cleanId ? `ems_${cleanId}_actual_power` : '');
                const allocatedKey = consumer.forcePowerKey || (cleanId ? `ems_${cleanId}_allocated_power` : '');
                const unusedKey = cleanId ? `ems_${cleanId}_unused_power` : '';
                const energyKey = cleanId ? `ems_${cleanId}_energy_24h` : '';
                const subtitleKey = consumer.actualPowerKey || consumer.forcePowerKey || consumer.id;

                return (
                    <div
                        key={consumer.id}
                        class={`bg-slate-900/70 border rounded-2xl p-5 shadow-lg relative overflow-hidden transition-all ${
                            isBoosted
                                ? 'border-cyan-500/40 shadow-cyan-500/5'
                                : isIdle
                                  ? 'border-amber-500/30 bg-amber-950/5'
                                  : 'border-slate-800/90 hover:border-cyan-500/30'
                        }`}
                    >
                        <div class="flex items-center justify-between mb-3">
                            <div class="flex items-center gap-2.5">
                                <div
                                    class={`w-8 h-8 rounded-xl flex items-center justify-center text-xs border ${
                                        isBoosted
                                            ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 animate-pulse'
                                            : isIdle
                                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                                              : `${iconCfg.bg} ${iconCfg.border} ${iconCfg.text}`
                                    }`}
                                >
                                    <i class={`fas ${iconCfg.icon}`}></i>
                                </div>
                                <div>
                                    <div class="flex items-center gap-2">
                                        <h3 class="text-sm font-bold text-slate-200">{consumer.name || consumer.id}</h3>
                                    </div>
                                    <div
                                        onClick={() => openTelemetryDetails(actualKey || subtitleKey)}
                                        class="text-[0.65rem] text-slate-400 font-mono hover:text-cyan-400 cursor-pointer transition-colors flex items-center gap-1 group/ckey mt-0.5"
                                        title={`View telemetry details for ${actualKey || subtitleKey}`}
                                    >
                                        <span>{subtitleKey}</span>
                                        <i class="fas fa-chart-line text-[0.55rem] opacity-0 group-hover/ckey:opacity-100 transition-opacity text-cyan-400"></i>
                                    </div>
                                </div>
                            </div>

                            <div class="flex items-center gap-2">
                                <span class="px-1.5 py-0.5 rounded text-[0.65rem] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                                    P{consumer.priority}
                                </span>

                                <span
                                    class={`text-[0.65rem] font-bold px-2 py-0.5 rounded border ${
                                        isBoosted
                                            ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                                            : isIdle
                                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                              : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                    }`}
                                >
                                    {consumer.status || (isIdle ? 'Idle' : 'Active')}
                                </span>

                                <button
                                    type="button"
                                    onClick={() => onEditConsumer(consumer)}
                                    class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-sky-400 flex items-center justify-center text-xs transition-all"
                                    title={t('ems_edit_consumer')}
                                >
                                    <i class="fas fa-pencil-alt"></i>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onDeleteConsumer(consumer.id, consumer.name)}
                                    class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 flex items-center justify-center text-xs transition-all"
                                    title={t('ems_delete_consumer')}
                                >
                                    <i class="fas fa-trash"></i>
                                </button>
                            </div>
                        </div>

                        {/* Quick Mode Switch: Auto / Full Power / Off */}
                        <div class="flex items-center gap-1.5 mb-3 bg-slate-950/60 border border-slate-800/80 rounded-xl p-1">
                            {(
                                [
                                    { key: 'Auto' as const, label: t('ems_mode_auto'), icon: 'fa-sun', active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
                                    { key: 'FullPower' as const, label: t('ems_mode_full'), icon: 'fa-bolt', active: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
                                    { key: 'Off' as const, label: t('ems_mode_off'), icon: 'fa-power-off', active: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
                                ]
                            ).map(opt => {
                                const selected = mode === opt.key;
                                return (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        disabled={modeBusy || selected}
                                        onClick={() => onChangeMode(consumer.id, opt.key)}
                                        class={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[0.7rem] font-bold border transition-all ${
                                            selected
                                                ? opt.active
                                                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                                        } disabled:cursor-default`}
                                    >
                                        <i class={`fas ${opt.icon} text-[0.65rem]`}></i>
                                        <span>{opt.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div class="grid grid-cols-2 gap-4 mt-2">
                            <div>
                                <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                    {t('ems_allocated_power')}
                                </div>
                                <div
                                    onClick={() => openTelemetryDetails(allocatedKey)}
                                    class="cursor-pointer group/alloc inline-flex items-baseline hover:opacity-85 transition-all"
                                    title={`View telemetry details for ${allocatedKey}`}
                                >
                                    <span
                                        class={`text-2xl font-black ${
                                            isBoosted
                                                ? 'text-cyan-400 group-hover/alloc:text-cyan-300'
                                                : 'text-slate-100 group-hover/alloc:text-sky-400'
                                        } transition-colors`}
                                    >
                                        {consumer.allocatedPowerKw.toFixed(1)}
                                    </span>
                                    <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                                </div>
                                {hasUnused && (
                                    <div
                                        onClick={() => openTelemetryDetails(unusedKey)}
                                        class="text-[0.65rem] font-bold text-amber-400 hover:text-amber-300 cursor-pointer transition-colors flex items-center gap-1 mt-1"
                                        title={`View telemetry details for ${unusedKey}`}
                                    >
                                        <i class="fas fa-share text-[0.55rem]"></i>
                                        {consumer.unusedPowerKw.toFixed(1)} kW shared
                                    </div>
                                )}
                            </div>

                            <div>
                                <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                    {t('ems_actual_power')}
                                </div>
                                <div
                                    onClick={() => openTelemetryDetails(actualKey)}
                                    class="cursor-pointer group/act inline-flex items-baseline hover:opacity-85 transition-all"
                                    title={`View telemetry details for ${actualKey}`}
                                >
                                    <span class="text-2xl font-black text-slate-200 group-hover/act:text-cyan-400 transition-colors">
                                        {consumer.actualPowerKw.toFixed(1)}
                                    </span>
                                    <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                                    <i class="fas fa-chart-area text-[0.65rem] text-slate-600 group-hover/act:text-cyan-400 ml-1.5 opacity-0 group-hover/act:opacity-100 transition-all"></i>
                                </div>
                            </div>
                        </div>

                        {/* Rolling Energy Footer */}
                        <div class="mt-3 pt-3 border-t border-slate-800/80 space-y-1">
                            <RollingEnergyLine
                                label={t('ems_consumed')}
                                h24={consumer.energy24hKwh}
                                d30={consumer.energy30dKwh}
                                y1={consumer.energy1yKwh}
                                accentClass="text-cyan-400"
                                onOpen={openTelemetryDetails}
                                telemetryKey={energyKey}
                            />
                            <div class="text-[0.68rem] text-slate-400 font-mono whitespace-nowrap text-right">
                                Base: {(consumer.basePowerKw ?? 0).toFixed(1)} kW · Opt:{' '}
                                {(consumer.maxOptionalKw ?? 8.0).toFixed(1)} kW
                            </div>
                        </div>
                    </div>
                );
            })}

            {/* Uncontrollable Base Loads Card */}
            <div class="bg-slate-900/70 border border-slate-800/90 rounded-2xl p-5 shadow-lg relative overflow-hidden space-y-3">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-400 flex items-center justify-center text-xs">
                            <i class="fas fa-building"></i>
                        </div>
                        <div>
                            <h3 class="text-sm font-bold text-slate-200">{t('ems_uncontrollable_loads')}</h3>
                            <div
                                onClick={() => openTelemetryDetails('ems_uncontrollable_load')}
                                class="text-[0.65rem] text-slate-400 font-mono hover:text-purple-300 cursor-pointer transition-colors"
                                title="View telemetry details: ems_uncontrollable_load"
                            >
                                {uncontrollableConsumers.length > 0
                                    ? 'Building Infrastructure & Sub-meters'
                                    : t('ems_calculated_residual')}
                            </div>
                        </div>
                    </div>
                </div>

                <div class="mt-2">
                    <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                        {t('ems_actual_power')}
                    </div>
                    <div
                        onClick={() => openTelemetryDetails('ems_uncontrollable_load')}
                        class="cursor-pointer group/uc inline-flex items-baseline hover:opacity-85 transition-all"
                        title="View telemetry details: ems_uncontrollable_load"
                    >
                        <span class="text-2xl font-black text-slate-200 group-hover/uc:text-purple-300 transition-colors">
                            {(snapshot?.uncontrollableLoadKw ?? 0).toFixed(1)}
                        </span>
                        <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                        <i class="fas fa-chart-area text-[0.65rem] text-slate-600 group-hover/uc:text-purple-400 ml-1.5 opacity-0 group-hover/uc:opacity-100 transition-all"></i>
                    </div>
                </div>

                {/* Rolling Energy Footer */}
                <div class="mt-3 pt-3 border-t border-slate-800/80 space-y-1">
                    <RollingEnergyLine
                        label={t('ems_consumed')}
                        h24={snapshot?.uncontrollable24hKwh}
                        d30={snapshot?.uncontrollable30dKwh}
                        y1={snapshot?.uncontrollable1yKwh}
                        accentClass="text-purple-400"
                        onOpen={openTelemetryDetails}
                        telemetryKey="ems_uncontrollable_24h"
                    />
                </div>

                {uncontrollableConsumers.length === 0 ? (
                    <div
                        onClick={() => openTelemetryDetails('ems_uncontrollable_load')}
                        class="pt-2 border-t border-slate-800/60 text-[0.68rem] text-slate-400 flex items-center justify-between font-mono bg-purple-500/5 rounded-lg px-2.5 py-1.5 border border-purple-500/10 cursor-pointer hover:bg-purple-500/10 hover:border-purple-500/25 transition-all"
                        title="View telemetry details: ems_uncontrollable_load"
                    >
                        <span class="text-slate-400 flex items-center gap-1.5">
                            <i class="fas fa-calculator text-purple-400 text-[0.6rem]"></i>
                            <span>
                                (Grid + PV{snapshot?.sources?.hasBattery !== false ? ' + Battery' : ''}) − Controllable:
                            </span>
                        </span>
                        <span class="text-purple-300 font-bold">
                            {(snapshot?.uncontrollableLoadKw ?? 0).toFixed(1)} kW
                        </span>
                    </div>
                ) : (
                    <div class="pt-2 border-t border-slate-800/60 space-y-1">
                        {uncontrollableConsumers.map(uc => {
                            const ucCleanId = (uc.id || '').toLowerCase().replace(/-/g, '_');
                            const ucActualKey =
                                uc.actualPowerKey || (ucCleanId ? `ems_${ucCleanId}_actual_power` : '');
                            const ucEnergyKey = ucCleanId ? `ems_${ucCleanId}_energy_24h` : '';
                            return (
                                <div
                                    key={uc.id}
                                    class="flex items-center justify-between text-xs text-slate-400 group hover:text-slate-200 transition-colors py-0.5"
                                >
                                    <div class="flex items-center gap-2">
                                        <span>{uc.name}</span>
                                        <span class="text-[0.65rem] font-mono text-slate-500">P{uc.priority}</span>
                                    </div>
                                    <div class="flex items-center gap-3 font-mono">
                                        <span
                                            onClick={() => openTelemetryDetails(ucActualKey)}
                                            class="cursor-pointer hover:text-purple-300 transition-colors"
                                            title={`View telemetry details: ${ucActualKey}`}
                                        >
                                            {uc.actualPowerKw.toFixed(1)} kW
                                        </span>
                                        <div
                                            onClick={() => openTelemetryDetails(ucEnergyKey)}
                                            class="flex items-center gap-1.5 text-purple-300 font-semibold cursor-pointer hover:text-purple-200 transition-colors whitespace-nowrap"
                                            title={`View telemetry details: ${ucEnergyKey}`}
                                        >
                                            <span class="text-slate-500">
                                                {t('ems_24h_short')} {formatKwh(uc.energy24hKwh)}
                                            </span>
                                            <span class="text-slate-600">·</span>
                                            <span class="text-slate-500">
                                                {t('ems_30d_short')} {formatKwh(uc.energy30dKwh)}
                                            </span>
                                            <span class="text-slate-600">·</span>
                                            <span class="text-slate-500">
                                                {t('ems_1y_short')} {formatKwh(uc.energy1yKwh)}
                                            </span>
                                            <span class="text-slate-500">kWh</span>
                                        </div>
                                        <div class="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => onEditConsumer(uc)}
                                                class="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-sky-400 flex items-center justify-center text-[0.65rem] transition-all"
                                                title={t('ems_edit_consumer')}
                                            >
                                                <i class="fas fa-pencil-alt"></i>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeleteConsumer(uc.id, uc.name)}
                                                class="w-6 h-6 rounded-md bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 flex items-center justify-center text-[0.65rem] transition-all"
                                                title={t('ems_delete_consumer')}
                                            >
                                                <i class="fas fa-trash"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
