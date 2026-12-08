import { t } from '../../i18n';
import { formatKwh } from './types';

export interface RollingEnergyLineProps {
    label?: string;
    h24?: number;
    d30?: number;
    y1?: number;
    accentClass: string;
    onOpen?: (key: string) => void;
    telemetryKey?: string;
}

/**
 * Renders the rolling day / month / year energy as a three-cell grid.
 * The instantaneous power is already shown as the card's headline value.
 */
export function RollingEnergyLine({
    label,
    h24,
    d30,
    y1,
    accentClass,
    onOpen,
    telemetryKey,
}: RollingEnergyLineProps) {
    const cells = [
        { key: t('ems_24h_short'), value: formatKwh(h24) },
        { key: t('ems_30d_short'), value: formatKwh(d30) },
        { key: t('ems_1y_short'), value: formatKwh(y1) },
    ];

    return (
        <div
            class={onOpen && telemetryKey ? 'cursor-pointer hover:opacity-85 transition-opacity' : ''}
            onClick={onOpen && telemetryKey ? () => onOpen(telemetryKey) : undefined}
            title={telemetryKey ? `View telemetry details: ${telemetryKey}` : undefined}
        >
            {label && (
                <div class={`text-[0.6rem] uppercase tracking-[0.16em] font-bold mb-1 ${accentClass}`}>
                    {label}
                </div>
            )}
            <div class="grid grid-cols-3 gap-1.5">
                {cells.map(cell => (
                    <div key={cell.key} class="rounded-lg bg-slate-950/50 border border-slate-800/70 px-2 py-1.5 min-w-0">
                        <div class="text-[0.6rem] uppercase tracking-wider text-slate-500 font-bold">
                            {cell.key}
                        </div>
                        <div class="font-mono leading-tight truncate">
                            <span class="text-base font-bold text-slate-100">{cell.value}</span>
                            <span class="text-[0.6rem] text-slate-500 ml-1">kWh</span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
