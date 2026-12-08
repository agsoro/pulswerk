// Preact imports handled by jsxImportSource
import { useState, useEffect } from 'preact/hooks';
import { DashboardService } from '../api';
import { COLORS, hexToRgba } from '../core';
import type { LatestValuesMap, TelemetryKeyMeta } from '../types';

export interface LatestValuesWidgetProps {
    keys: string[];
    allKeysMeta: TelemetryKeyMeta[];
}

export function MiniSpark({ val, color }: { val: number; color: string }) {
    const hSize = 16;
    const w = 32;
    const barWidth = Math.min(w, Math.max(4, (w * Math.abs(val % 100)) / 100));
    return (
        <svg width={w} height={hSize} style={{ verticalAlign: 'middle' }}>
            <rect x="0" y={hSize / 4} width={w} height={hSize / 2} rx="2" fill={hexToRgba(color, 0.15)} />
            <rect x="0" y={hSize / 4} width={barWidth} height={hSize / 2} rx="2" fill={color} opacity="0.6" />
        </svg>
    );
}

function formatTelemetryDisplay(val: string, type?: string): string {
    return window.PulswerkValue?.formatDisplay(val, type || '') || val;
}

export function LatestValuesWidget({ keys, allKeysMeta }: LatestValuesWidgetProps) {
    const [data, setData] = useState<LatestValuesMap>({});

    const fetchData = async (): Promise<void> => {
        if (!keys.length) return;
        try {
            const result = await DashboardService.fetchLatestValues(keys);
            setData(result ?? {});

            // Legacy interop to update the history modal live value
            keys.forEach(key => {
                const val = result?.[key] || '---';
                const meta = allKeysMeta.find(k => k.key === key);
                const displayVal = formatTelemetryDisplay(val, meta?.type);
                if (typeof window.updateHistoryLiveValue === 'function') {
                    window.updateHistoryLiveValue(key, displayVal);
                }
            });
        } catch (e) {
            console.error('Failed to fetch latest values', e);
        }
    };

    useEffect(() => {
        fetchData();
        const unsubscribe = DashboardService.listenToLiveUpdates(keys, (newData) => {
            setData((prev) => {
                const next: LatestValuesMap = { ...prev };
                let changed = false;
                for (const key of keys) {
                    if (newData[key] !== undefined) {
                        next[key] = newData[key];
                        changed = true;

                        // Legacy interop
                        const meta = allKeysMeta.find(k => k.key === key);
                        const displayVal = formatTelemetryDisplay(newData[key], meta?.type);
                        if (typeof window.updateHistoryLiveValue === 'function') {
                            window.updateHistoryLiveValue(key, displayVal);
                        }
                    }
                }
                return changed ? next : prev;
            });
        });
        return unsubscribe;
    }, [keys]);

    if (!keys.length) {
        return (
            <div class="empty-state" style={{ padding: '1rem' }}>
                <p style={{ fontSize: '0.8rem' }}>No keys configured</p>
            </div>
        );
    }

    const keyMetaMap = allKeysMeta.reduce<Record<string, TelemetryKeyMeta>>((m, k) => {
        m[k.key] = k;
        return m;
    }, {});

    return (
        <div style={{ overflow: 'auto', height: '100%' }}>
            <table class="lv-table">
                <thead>
                    <tr>
                        <th>Name</th>
                        <th>Value</th>
                        <th style={{ width: '50px' }}>Trend</th>
                    </tr>
                </thead>
                <tbody>
                    {keys.map((key, i) => {
                        const val = data[key];
                        const displayVal = val !== undefined && val !== null ? val : '---';
                        const meta = keyMetaMap[key];
                        const color = COLORS[i % COLORS.length];
                        const formattedVal = formatTelemetryDisplay(displayVal, meta?.type);

                        const numVal = parseFloat(val);
                        const isNum = !isNaN(numVal);

                        return (
                            <tr
                                key={key}
                                class="cursor-pointer"
                                onClick={() => window.openTelemetryDetails?.(key)}
                            >
                                <td>
                                    <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: color, marginRight: '0.5rem' }}></span>
                                    {typeof window.friendlyName === 'function' ? window.friendlyName(key) : key}
                                </td>
                                <td>
                                    <span class="lv-value" data-key={key}>{formattedVal}</span>
                                    <span class="lv-units">{meta?.units || ''}</span>
                                </td>
                                <td>
                                    {isNum && <MiniSpark val={numVal} color={color} />}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
