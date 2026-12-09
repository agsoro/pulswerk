export type ConsumerControlMode = 'Auto' | 'FullPower' | 'Off';

export interface EnergyConsumer {
    id: string;
    name: string;
    mode?: ConsumerControlMode;
    basePowerKw: number;
    hasOptionalTier: boolean;
    maxOptionalKw: number;
    minOptionalKw: number;
    standbyOptionalKw: number;
    actualPowerKey: string;
    forcePowerKey: string;
    priority: number;
    isManagedWallbox?: boolean;
    actualPowerKw: number;
    isActivelyDemanding: boolean;
    allocatedOptionalKw: number;
    allocatedPowerKw: number;
    unusedPowerKw: number;
    status: string;

    maxPowerKw?: number;
    energy24hKwh?: number;
    energy30dKwh?: number;
    energy1yKwh?: number;
}

export interface EnergySourcesConfig {
    gridMeterKey: string;
    gridMaxImportKw: number;
    pvMeterKey: string;
    hasBattery?: boolean;
    batteryPowerKey: string;
    batterySocKey: string;
    batteryMaxPowerKw?: number;
    batteryMaxChargeKw?: number;
    batteryMaxDischargeKw?: number;
    batteryMinReserveKw: number;
    batteryMinSocPct: number;
    batteryFullSocPct: number;
    invertGridPowerSign?: boolean;
    invertPvPowerSign?: boolean;
    invertBatteryPowerSign?: boolean;
}

export interface LogEntry {
    timestamp: string;
    message: string;
    state: string;
}

export interface EnergySystemSnapshot {
    enabled: boolean;
    gridImportKw: number;
    gridMaxImportKw: number;
    pvPowerKw?: number;
    pvGenerationKw: number;
    batteryPowerKw: number;
    batteryChargeKw: number;
    batterySocPct: number;
    batteryMaxPowerKw?: number;
    batteryMaxChargeKw?: number;
    batteryMaxDischargeKw?: number;
    isBatteryCharging: boolean;
    totalSurplusAvailableKw: number;
    totalConsumptionKw?: number;
    autarkyPct?: number;
    totalBaseLoadKw?: number;
    totalOptionalLoadKw?: number;
    totalReclaimedPowerKw?: number;
    uncontrollableLoadKw: number;
    totalControllableLoadKw: number;

    // Rolling 24-hour calculated energy
    gridImport24hKwh?: number;
    gridExport24hKwh?: number;
    pvGeneration24hKwh?: number;
    batteryCharged24hKwh?: number;
    batteryDischarged24hKwh?: number;
    uncontrollable24hKwh?: number;
    totalSurplus24hKwh?: number;
    totalControllable24hKwh?: number;
    totalConsumption24hKwh?: number;
    autarky24hPct?: number;

    // Rolling 30-day calculated energy
    gridImport30dKwh?: number;
    gridExport30dKwh?: number;
    pvGeneration30dKwh?: number;
    batteryCharged30dKwh?: number;
    batteryDischarged30dKwh?: number;
    uncontrollable30dKwh?: number;
    totalSurplus30dKwh?: number;
    totalControllable30dKwh?: number;
    totalConsumption30dKwh?: number;
    autarky30dPct?: number;

    // Rolling 1-year calculated energy
    gridImport1yKwh?: number;
    gridExport1yKwh?: number;
    pvGeneration1yKwh?: number;
    batteryCharged1yKwh?: number;
    batteryDischarged1yKwh?: number;
    uncontrollable1yKwh?: number;
    totalSurplus1yKwh?: number;
    totalControllable1yKwh?: number;
    totalConsumption1yKwh?: number;
    autarky1yPct?: number;

    consumers: EnergyConsumer[];
    sources: EnergySourcesConfig;
    logs: LogEntry[];
}

export interface EmsConfigFormState {
    gridMaxKw: number;
    gridKey: string;
    pvKey: string;
    hasBattery: boolean;
    battPowerKey: string;
    battSocKey: string;
    battReserveKw: number;
    battMaxKw: number;
    invertGridSign: boolean;
    invertPvSign: boolean;
    invertBattSign: boolean;
}

export interface ConsumerIconConfig {
    icon: string;
    text: string;
    bg: string;
    border: string;
}

interface TelemetryWindow extends Window {
    openTelemetryDetails?: (key: string) => void;
}

/** Formats a kWh value with adaptive precision so 1y totals stay readable. */
export function formatKwh(value?: number): string {
    const v = value ?? 0;
    if (!isFinite(v)) return '0';
    const abs = Math.abs(v);
    if (abs >= 1000) return Math.round(v).toLocaleString();
    if (abs >= 100) return v.toFixed(0);
    return v.toFixed(1);
}

export function openTelemetryDetails(key?: string | null): void {
    if (!key) return;
    const win = window as TelemetryWindow;
    if (typeof win.openTelemetryDetails === 'function') {
        win.openTelemetryDetails(key);
    } else {
        console.warn('openTelemetryDetails is not available on window');
    }
}

export function getConsumerIconConfig(name: string = '', id: string = ''): ConsumerIconConfig {
    const lower = `${name} ${id}`.toLowerCase();
    if (
        lower.includes('wallbox') ||
        lower.includes('wb-') ||
        lower.includes('charger') ||
        lower.includes('charge')
    ) {
        return {
            icon: 'fa-charging-station',
            text: 'text-cyan-400',
            bg: 'bg-cyan-500/10',
            border: 'border-cyan-500/30',
        };
    }
    if (
        lower.includes('heat') ||
        lower.includes('hvac') ||
        lower.includes('pump') ||
        lower.includes('waerme')
    ) {
        return {
            icon: 'fa-fire-alt',
            text: 'text-rose-400',
            bg: 'bg-rose-500/10',
            border: 'border-rose-500/30',
        };
    }
    return {
        icon: 'fa-building',
        text: 'text-purple-400',
        bg: 'bg-purple-500/10',
        border: 'border-purple-500/30',
    };
}
