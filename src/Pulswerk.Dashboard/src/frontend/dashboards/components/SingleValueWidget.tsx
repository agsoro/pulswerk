// Preact imports handled by jsxImportSource
import { useState, useEffect } from 'preact/hooks';
import { DashboardService } from '../api';
import { getPointIconClass } from '../../lib/pointIcons';
import type { TelemetryKeyMeta } from '../types';

export interface SingleValueWidgetProps {
    widgetId: string;
    keyName: string;
    allKeysMeta: TelemetryKeyMeta[];
}

function formatTelemetryDisplay(val: string, type?: string): string {
    return window.PulswerkValue?.formatDisplay(val, type || '') || val;
}

export function SingleValueWidget({ widgetId, keyName, allKeysMeta }: SingleValueWidgetProps) {
    const [val, setVal] = useState<string>('---');

    const meta: TelemetryKeyMeta = allKeysMeta.find(k => k.key === keyName) || { key: keyName, name: keyName };
    const iconClass = getPointIconClass(meta.type || keyName, meta.units);
    const pp = meta.parentPath || [];

    const fetchData = async (): Promise<void> => {
        if (!keyName) return;
        try {
            const data = await DashboardService.fetchLatestValues(keyName);
            const rawVal = data?.[keyName] || '---';
            const display = formatTelemetryDisplay(rawVal, meta.type);
            setVal(display);

            if (typeof window.updateHistoryLiveValue === 'function') {
                window.updateHistoryLiveValue(keyName, display);
            }
        } catch (e) {
            console.error('Failed to fetch single value', e);
        }
    };

    useEffect(() => {
        fetchData();
        const unsubscribe = DashboardService.listenToLiveUpdates([keyName], (newData) => {
            if (newData[keyName] !== undefined) {
                const rawVal = newData[keyName] || '---';
                const display = formatTelemetryDisplay(rawVal, meta.type);
                setVal(display);

                if (typeof window.updateHistoryLiveValue === 'function') {
                    window.updateHistoryLiveValue(keyName, display);
                }
            }
        });
        return unsubscribe;
    }, [keyName]);

    if (!keyName) {
        return (
            <div class="empty-state" style={{ padding: '1rem' }}>
                <p style={{ fontSize: '0.8rem' }}>{typeof window.t === 'function' ? window.t('no_key') : 'No key configured'}</p>
            </div>
        );
    }

    const label = typeof window.friendlyName === 'function' ? window.friendlyName(keyName) : keyName;

    return (
        <div
            class="sv-card cursor-pointer hover:border-sky-500/55 transition-all"
            onClick={() => window.openTelemetryDetails?.(keyName)}
        >
            <div class="sv-card-path">
                {pp.length > 0 ? pp.map((p, i) => (
                    <span key={p.id}>
                        <a
                            href={`/plswk/assets?node=${p.id}`}
                            style={{ color: 'inherit', textDecoration: 'none' }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {p.name}
                        </a>
                        {i < pp.length - 1 && (
                            <i class="fas fa-chevron-right" style={{ margin: '0 0.4rem', fontSize: '0.55rem', opacity: 0.4 }}></i>
                        )}
                    </span>
                )) : <span style={{ opacity: 0.4 }}>—</span>}
            </div>
            <div class="sv-card-body">
                <div class="sv-card-icon">
                    <i class={iconClass} />
                </div>
                <div class="sv-card-info">
                    <a
                        href="#"
                        class="sv-card-name"
                        style={{ textDecoration: 'none', color: '#fff', display: 'block', cursor: 'pointer' }}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            window.openTelemetryDetails?.(keyName);
                        }}
                    >
                        {meta.name || label}
                    </a>
                    <div class="sv-card-fullname">{meta.fullName || keyName}</div>
                </div>
                <div class="sv-card-valbox">
                    <span class="sv-card-val" id={`svv_${widgetId}`} data-key={keyName}>{val}</span>
                    <span class="sv-card-units">{meta.units || ''}</span>
                </div>
            </div>
        </div>
    );
}
