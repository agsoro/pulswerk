import { t } from '../../i18n';
import { RollingEnergyLine } from './RollingEnergyLine';
import { openTelemetryDetails } from './types';
import type { EnergySystemSnapshot } from './types';

export interface EnergySourcesSectionProps {
    snapshot: EnergySystemSnapshot | null;
}

export function EnergySourcesSection({ snapshot }: EnergySourcesSectionProps) {
    const gridKey = snapshot?.sources?.gridMeterKey || 'ems_grid_power';
    const pvKey = snapshot?.sources?.pvMeterKey || 'ems_pv_power';
    const battPowerKey = snapshot?.sources?.batteryPowerKey || 'ems_battery_power';
    const battSocKey = snapshot?.sources?.batterySocKey || 'ems_battery_soc';

    return (
        <div class="space-y-4">
            <div class="flex items-center justify-between px-1">
                <h2 class="text-xs uppercase tracking-widest font-black text-slate-400 flex items-center gap-2">
                    <i class="fas fa-layer-group text-emerald-400"></i>
                    {t('ems_sources_title')}
                </h2>
            </div>

            {/* Grid Connection Card */}
            <div class="bg-slate-900/70 border border-slate-800/90 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-sky-500/30 transition-all">
                <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400 flex items-center justify-center text-xs">
                            <i class="fas fa-network-wired"></i>
                        </div>
                        <div>
                            <h3 class="text-sm font-bold text-slate-200">{t('ems_grid_connection')}</h3>
                            <div
                                onClick={() => openTelemetryDetails(gridKey)}
                                class="text-[0.65rem] text-slate-400 font-mono hover:text-sky-400 cursor-pointer transition-colors flex items-center gap-1 group/key"
                                title={`View telemetry details for ${gridKey}`}
                            >
                                <span>{gridKey}</span>
                                <i class="fas fa-chart-line text-[0.55rem] opacity-0 group-hover/key:opacity-100 transition-opacity text-sky-400"></i>
                            </div>
                        </div>
                    </div>
                    <div class="text-right">
                        <span
                            onClick={() => openTelemetryDetails('ems_grid_max_import')}
                            class="px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-400 text-[0.65rem] font-bold border border-sky-500/20 hover:bg-sky-500/20 hover:border-sky-500/40 cursor-pointer transition-all"
                            title="View / edit telemetry details: ems_grid_max_import"
                        >
                            Max {snapshot?.gridMaxImportKw?.toFixed(1) ?? '8.0'} kW
                        </span>
                    </div>
                </div>

                <div class="flex items-baseline justify-between mt-2">
                    <div
                        onClick={() => openTelemetryDetails(gridKey)}
                        class="cursor-pointer group/val inline-flex items-baseline hover:opacity-85 transition-all"
                        title={`View telemetry details for ${gridKey}`}
                    >
                        <span class="text-2xl font-black text-slate-100 group-hover/val:text-sky-400 transition-colors">
                            {Math.abs(snapshot?.gridImportKw ?? 0).toFixed(1)}
                        </span>
                        <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                        <i class="fas fa-chart-area text-[0.65rem] text-slate-600 group-hover/val:text-sky-400 ml-1.5 opacity-0 group-hover/val:opacity-100 transition-all"></i>
                    </div>
                    <span
                        onClick={() =>
                            openTelemetryDetails(
                                (snapshot?.gridImportKw ?? 0) >= 0 ? 'ems_grid_import' : 'ems_grid_export'
                            )
                        }
                        class={`text-xs font-bold ${
                            (snapshot?.gridImportKw ?? 0) >= 0
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-emerald-400 hover:text-emerald-300'
                        } flex items-center gap-1.5 cursor-pointer transition-colors`}
                        title={`View telemetry details for ${
                            (snapshot?.gridImportKw ?? 0) >= 0 ? 'ems_grid_import' : 'ems_grid_export'
                        }`}
                    >
                        {(snapshot?.gridImportKw ?? 0) < 0 && <i class="fas fa-arrow-left text-[0.65rem]"></i>}
                        {(snapshot?.gridImportKw ?? 0) >= 0 ? t('ems_grid_import') : t('ems_grid_export')}
                        {(snapshot?.gridImportKw ?? 0) >= 0 && <i class="fas fa-arrow-right text-[0.65rem]"></i>}
                    </span>
                </div>

                {/* Utilization Bar against Grid Max */}
                <div class="w-full bg-slate-800/80 rounded-full h-1.5 mt-3 overflow-hidden">
                    <div
                        class="h-full rounded-full transition-all duration-500 bg-sky-400"
                        style={{
                            width: `${Math.min(
                                100,
                                Math.max(0, ((snapshot?.gridImportKw ?? 0) / (snapshot?.gridMaxImportKw || 8.0)) * 100)
                            )}%`,
                        }}
                    ></div>
                </div>

                {/* Rolling Energy Footer */}
                <div class="mt-3 pt-3 border-t border-slate-800/80 space-y-1">
                    <RollingEnergyLine
                        label={t('ems_export')}
                        h24={snapshot?.gridExport24hKwh}
                        d30={snapshot?.gridExport30dKwh}
                        y1={snapshot?.gridExport1yKwh}
                        accentClass="text-emerald-400"
                        onOpen={openTelemetryDetails}
                        telemetryKey="ems_grid_export_24h"
                    />
                    <RollingEnergyLine
                        label={t('ems_import')}
                        h24={snapshot?.gridImport24hKwh}
                        d30={snapshot?.gridImport30dKwh}
                        y1={snapshot?.gridImport1yKwh}
                        accentClass="text-amber-400"
                        onOpen={openTelemetryDetails}
                        telemetryKey="ems_grid_import_24h"
                    />
                </div>
            </div>

            {/* Solar PV Generation Card */}
            <div class="bg-slate-900/70 border border-slate-800/90 rounded-2xl p-5 shadow-lg relative overflow-hidden group hover:border-amber-500/30 transition-all">
                <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center text-xs">
                            <i class="fas fa-solar-panel"></i>
                        </div>
                        <div>
                            <h3 class="text-sm font-bold text-slate-200">{t('ems_pv_generation')}</h3>
                            <div
                                onClick={() => openTelemetryDetails(pvKey)}
                                class="text-[0.65rem] text-slate-400 font-mono hover:text-amber-400 cursor-pointer transition-colors flex items-center gap-1 group/key"
                                title={`View telemetry details for ${pvKey}`}
                            >
                                <span>{pvKey}</span>
                                <i class="fas fa-chart-line text-[0.55rem] opacity-0 group-hover/key:opacity-100 transition-opacity text-amber-400"></i>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="flex items-baseline justify-between mt-2">
                    <div
                        onClick={() => openTelemetryDetails(pvKey)}
                        class="cursor-pointer group/val inline-flex items-baseline hover:opacity-85 transition-all"
                        title={`View telemetry details for ${pvKey}`}
                    >
                        <span class="text-2xl font-black text-amber-400 group-hover/val:text-amber-300 transition-colors">
                            {Math.abs(snapshot?.pvPowerKw ?? snapshot?.pvGenerationKw ?? 0).toFixed(1)}
                        </span>
                        <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                        <i class="fas fa-chart-area text-[0.65rem] text-amber-600 group-hover/val:text-amber-400 ml-1.5 opacity-0 group-hover/val:opacity-100 transition-all"></i>
                    </div>
                    <span
                        onClick={() => openTelemetryDetails(pvKey)}
                        class="text-xs text-amber-400 font-medium flex items-center gap-1.5 cursor-pointer hover:text-amber-300 transition-colors"
                        title={`View telemetry details for ${pvKey}`}
                    >
                        {(snapshot?.pvPowerKw ?? 0) < -0.2 && <i class="fas fa-arrow-left text-[0.65rem]"></i>}
                        {t('ems_generation')}
                        {(snapshot?.pvPowerKw ?? 0) >= -0.2 && <i class="fas fa-arrow-right text-[0.65rem]"></i>}
                    </span>
                </div>

                {/* Rolling Energy Footer */}
                <div class="mt-3 pt-3 border-t border-slate-800/80">
                    <RollingEnergyLine
                        label={t('ems_generation')}
                        h24={snapshot?.pvGeneration24hKwh}
                        d30={snapshot?.pvGeneration30dKwh}
                        y1={snapshot?.pvGeneration1yKwh}
                        accentClass="text-amber-400"
                        onOpen={openTelemetryDetails}
                        telemetryKey="ems_pv_generation_24h"
                    />
                </div>
            </div>

            {/* Battery Storage Card */}
            {snapshot?.sources?.hasBattery !== false && (
                <div
                    class={`bg-slate-900/70 border rounded-2xl p-5 shadow-lg relative overflow-hidden transition-all ${
                        snapshot?.isBatteryCharging
                            ? 'border-emerald-500/40 shadow-emerald-500/5'
                            : 'border-slate-800/90 hover:border-emerald-500/30'
                    }`}
                >
                    <div class="flex items-center justify-between mb-3">
                        <div class="flex items-center gap-2.5">
                            <div
                                class={`w-8 h-8 rounded-xl flex items-center justify-center text-xs border ${
                                    snapshot?.isBatteryCharging
                                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400 animate-pulse'
                                        : 'bg-slate-800 border-slate-700 text-slate-400'
                                }`}
                            >
                                <i class="fas fa-battery-three-quarters"></i>
                            </div>
                            <div>
                                <h3 class="text-sm font-bold text-slate-200">{t('ems_battery_storage')}</h3>
                                <div
                                    onClick={() => openTelemetryDetails(battPowerKey)}
                                    class="text-[0.65rem] text-slate-400 font-mono hover:text-emerald-400 cursor-pointer transition-colors flex items-center gap-1 group/key"
                                    title={`View telemetry details for ${battPowerKey}`}
                                >
                                    <span>{battPowerKey}</span>
                                    <i class="fas fa-chart-line text-[0.55rem] opacity-0 group-hover/key:opacity-100 transition-opacity text-emerald-400"></i>
                                </div>
                            </div>
                        </div>
                        <span
                            onClick={() =>
                                openTelemetryDetails(
                                    snapshot?.isBatteryCharging ? 'ems_battery_charge' : battPowerKey
                                )
                            }
                            class={`px-2 py-0.5 rounded-md text-[0.65rem] font-bold border flex items-center gap-1 cursor-pointer transition-all ${
                                snapshot?.isBatteryCharging
                                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25 animate-pulse'
                                    : (snapshot?.batteryPowerKw ?? 0) > 0.3
                                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/25'
                                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
                            }`}
                            title={`View telemetry details for ${
                                snapshot?.isBatteryCharging ? 'ems_battery_charge' : battPowerKey
                            }`}
                        >
                            {snapshot?.isBatteryCharging && <i class="fas fa-arrow-left text-[0.55rem]"></i>}
                            {snapshot?.isBatteryCharging
                                ? t('ems_battery_charging')
                                : (snapshot?.batteryPowerKw ?? 0) > 0.3
                                  ? t('ems_battery_discharging')
                                  : t('ems_battery_idle')}
                            {!snapshot?.isBatteryCharging && (snapshot?.batteryPowerKw ?? 0) > 0.3 && (
                                <i class="fas fa-arrow-right text-[0.55rem]"></i>
                            )}
                        </span>
                    </div>

                    <div class="grid grid-cols-3 gap-3 mt-2">
                        <div
                            onClick={() => openTelemetryDetails(battPowerKey)}
                            class="cursor-pointer group/battp hover:opacity-85 transition-all"
                            title={`View telemetry details for ${battPowerKey}`}
                        >
                            <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                Power Flow
                            </div>
                            <span
                                class={`text-xl font-black ${
                                    snapshot?.isBatteryCharging
                                        ? 'text-emerald-400 group-hover/battp:text-emerald-300'
                                        : 'text-slate-100 group-hover/battp:text-sky-400'
                                } transition-colors`}
                            >
                                {Math.abs(snapshot?.batteryPowerKw ?? 0).toFixed(1)}
                            </span>
                            <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                        </div>

                        <div
                            onClick={() => openTelemetryDetails(battPowerKey)}
                            class="cursor-pointer group/battm hover:opacity-85 transition-all"
                            title={`View telemetry details for ${battPowerKey}`}
                        >
                            <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                Max Power
                            </div>
                            <span class="text-xl font-black text-slate-100 group-hover/battm:text-sky-400 transition-colors">
                                {(snapshot?.batteryMaxPowerKw ?? snapshot?.sources?.batteryMaxPowerKw ?? 5.0).toFixed(1)}
                            </span>
                            <span class="text-xs font-bold text-slate-400 ml-1">kW</span>
                        </div>

                        <div
                            onClick={() => openTelemetryDetails(battSocKey)}
                            class="cursor-pointer group/soc hover:opacity-85 transition-all"
                            title={`View telemetry details for ${battSocKey}`}
                        >
                            <div class="text-[0.65rem] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                                {t('ems_battery_soc')}
                            </div>
                            <span class="text-xl font-black text-slate-100 group-hover/soc:text-emerald-400 transition-colors">
                                {(snapshot?.batterySocPct ?? 0).toFixed(0)}%
                            </span>
                        </div>
                    </div>

                    {/* SoC Progress Bar */}
                    <div
                        onClick={() => openTelemetryDetails(battSocKey)}
                        class="w-full bg-slate-800/80 rounded-full h-2 mt-4 overflow-hidden cursor-pointer hover:opacity-85 transition-all"
                        title={`View telemetry details for ${battSocKey}`}
                    >
                        <div
                            class={`h-full rounded-full transition-all duration-500 ${
                                (snapshot?.batterySocPct ?? 0) > 20 ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, snapshot?.batterySocPct ?? 0))}%` }}
                        ></div>
                    </div>

                    {/* Rolling Energy Footer */}
                    <div class="mt-3 pt-3 border-t border-slate-800/80 space-y-1">
                        <RollingEnergyLine
                            label={t('ems_charged')}
                            h24={snapshot?.batteryCharged24hKwh}
                            d30={snapshot?.batteryCharged30dKwh}
                            y1={snapshot?.batteryCharged1yKwh}
                            accentClass="text-emerald-400"
                            onOpen={openTelemetryDetails}
                            telemetryKey="ems_battery_charged_24h"
                        />
                        <RollingEnergyLine
                            label={t('ems_discharged')}
                            h24={snapshot?.batteryDischarged24hKwh}
                            d30={snapshot?.batteryDischarged30dKwh}
                            y1={snapshot?.batteryDischarged1yKwh}
                            accentClass="text-amber-400"
                            onOpen={openTelemetryDetails}
                            telemetryKey="ems_battery_discharged_24h"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}
