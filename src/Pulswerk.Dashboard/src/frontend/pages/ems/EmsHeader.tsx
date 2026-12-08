import { t } from '../../i18n';
import { formatKwh } from './types';
import type { EnergySystemSnapshot } from './types';

export interface EmsHeaderProps {
    snapshot: EnergySystemSnapshot | null;
    onOpenConfig: () => void;
}

export function EmsHeader({ snapshot, onOpenConfig }: EmsHeaderProps) {
    // Autarky color: continuous gradient red (0%) -> amber (~50%) -> dark green (100%).
    const autarkyPct = Math.min(100, Math.max(0, snapshot?.autarkyPct ?? 0));
    const autarkyHue = (autarkyPct / 100) * 145;
    const autarkyColor = `hsl(${autarkyHue.toFixed(0)}, 75%, 45%)`;

    // Saldo = self-generated energy that stayed on site (PV minus grid feed-in)
    // minus what the site actually consumed. Positive = surplus, negative = deficit.
    const saldo24h =
        Math.max(0, (snapshot?.pvGeneration24hKwh ?? 0) - (snapshot?.gridExport24hKwh ?? 0)) -
        (snapshot?.totalConsumption24hKwh ?? 0);
    const saldo30d =
        Math.max(0, (snapshot?.pvGeneration30dKwh ?? 0) - (snapshot?.gridExport30dKwh ?? 0)) -
        (snapshot?.totalConsumption30dKwh ?? 0);
    const saldo1y =
        Math.max(0, (snapshot?.pvGeneration1yKwh ?? 0) - (snapshot?.gridExport1yKwh ?? 0)) -
        (snapshot?.totalConsumption1yKwh ?? 0);
    const saldoPositive = saldo24h >= 0;
    const saldoColor = saldoPositive ? 'text-emerald-400' : 'text-rose-400';

    const autarkyWindows = [
        { key: t('ems_24h_short'), pct: snapshot?.autarky24hPct ?? 0 },
        { key: t('ems_30d_short'), pct: snapshot?.autarky30dPct ?? 0 },
        { key: t('ems_1y_short'), pct: snapshot?.autarky1yPct ?? 0 },
    ];
    const saldoWindows = [
        { key: t('ems_24h_short'), value: saldo24h },
        { key: t('ems_30d_short'), value: saldo30d },
        { key: t('ems_1y_short'), value: saldo1y },
    ];

    return (
        <div
            class="flex flex-col gap-3 bg-slate-900/60 backdrop-blur-md border border-slate-800/80 p-3 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xl"
            data-testid="ems-header"
        >
            <div class="hidden sm:flex items-center gap-3 min-w-0">
                <div class="flex w-11 h-11 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 items-center justify-center text-cyan-400 shadow-sm shrink-0">
                    <i class="fas fa-bolt text-lg"></i>
                </div>
                <h2 class="text-2xl font-black text-slate-100 tracking-tight">
                    {t('ems_page_title')}
                </h2>
                <div class="flex items-center gap-2 ml-auto shrink-0">
                    <button
                        type="button"
                        onClick={onOpenConfig}
                        class="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-[0.6rem] font-bold uppercase tracking-[0.16em] text-slate-300 hover:text-sky-300 hover:border-sky-500/50 transition-colors"
                        title={t('ems_configure_system')}
                    >
                        <i class="fas fa-sliders-h"></i>
                        <span>{t('ems_configure_system')}</span>
                    </button>
                </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Autarky — current value plus rolling windows in one card */}
                <div class="rounded-2xl border border-slate-800/90 bg-slate-950/40 p-3">
                    <div class="flex items-baseline justify-between gap-2">
                        <div class="text-[0.6rem] uppercase tracking-[0.18em] text-slate-400 font-bold">
                            {t('ems_autarky')}
                        </div>
                        <div class="text-2xl font-black leading-none" style={{ color: autarkyColor }}>
                            {(snapshot?.autarkyPct ?? 0).toFixed(0)}%
                        </div>
                    </div>
                    <div class="w-full bg-slate-800/80 rounded-full h-1.5 mt-2 overflow-hidden">
                        <div
                            class="h-full rounded-full transition-all duration-500"
                            style={{ width: `${autarkyPct}%`, backgroundColor: autarkyColor }}
                        ></div>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5 mt-2">
                        {autarkyWindows.map(w => {
                            const pct = Math.min(100, Math.max(0, w.pct));
                            const color = `hsl(${((pct / 100) * 145).toFixed(0)}, 75%, 45%)`;
                            return (
                                <div key={w.key} class="rounded-lg bg-slate-950/50 border border-slate-800/70 px-2 py-1.5 min-w-0">
                                    <div class="text-[0.6rem] uppercase tracking-wider text-slate-500 font-bold">
                                        {w.key}
                                    </div>
                                    <div class="text-lg font-black font-mono leading-tight truncate" style={{ color }}>
                                        {w.pct.toFixed(0)}%
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Saldo — self-generated (PV minus feed-in) minus consumption */}
                <div class="rounded-2xl border border-slate-800/90 bg-slate-950/40 p-3">
                    <div class="flex items-baseline justify-between gap-2">
                        <div class="text-[0.6rem] uppercase tracking-[0.18em] text-slate-400 font-bold">
                            {t('ems_saldo')}
                        </div>
                        <div class={`text-2xl font-black leading-none font-mono ${saldoColor}`}>
                            {saldoPositive ? '+' : '−'}
                            {formatKwh(Math.abs(saldo24h))}
                            <span class="text-xs font-bold text-slate-400 ml-1">kWh</span>
                        </div>
                    </div>
                    <div class="text-[0.6rem] text-slate-500 mt-1 leading-snug" title={t('ems_saldo_hint')}>
                        {t('ems_saldo_hint')}
                    </div>
                    <div class="grid grid-cols-3 gap-1.5 mt-2">
                        {saldoWindows.map(w => (
                            <div key={w.key} class="rounded-lg bg-slate-950/50 border border-slate-800/70 px-2 py-1.5 min-w-0">
                                <div class="text-[0.6rem] uppercase tracking-wider text-slate-500 font-bold">
                                    {w.key}
                                </div>
                                <div
                                    class={`text-lg font-black font-mono leading-tight truncate ${
                                        w.value >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                >
                                    {w.value >= 0 ? '+' : '−'}
                                    {formatKwh(Math.abs(w.value))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Battery state of charge */}
                <div class="rounded-2xl border border-slate-800/90 bg-slate-950/40 p-3">
                    <div class="flex items-baseline justify-between gap-2">
                        <div class="text-[0.6rem] uppercase tracking-[0.18em] text-slate-400 font-bold">
                            {t('ems_battery_soc')}
                        </div>
                        <div class="text-2xl font-black leading-none text-emerald-400">
                            {(snapshot?.batterySocPct ?? 0).toFixed(0)}%
                        </div>
                    </div>
                    <div class="w-full bg-slate-800/80 rounded-full h-1.5 mt-2 overflow-hidden">
                        <div
                            class={`h-full rounded-full transition-all duration-500 ${
                                (snapshot?.batterySocPct ?? 0) > 20 ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, snapshot?.batterySocPct ?? 0))}%` }}
                        ></div>
                    </div>
                    <div class="text-[0.6rem] text-slate-500 mt-2 truncate">
                        {snapshot?.isBatteryCharging
                            ? t('ems_battery_charging')
                            : (snapshot?.batteryPowerKw ?? 0) > 0.3
                              ? t('ems_battery_discharging')
                              : t('ems_battery_idle')}
                        {' · '}
                        <span class="text-cyan-400 font-mono font-semibold">
                            {Math.abs(snapshot?.batteryPowerKw ?? 0).toFixed(1)} kW
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
