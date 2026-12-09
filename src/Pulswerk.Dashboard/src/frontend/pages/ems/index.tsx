import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { t } from '../../i18n';
import { setMobileHeaderAction } from '../../mobileHeaderAction';
import { apiGet, apiPost, apiDelete, notify, confirmAction } from '../../lib';
import { usePolling } from '../../hooks';
import { ErrorState, PageLoader } from '../../components/ui';
import { EmsHeader } from './EmsHeader';
import { EnergySourcesSection } from './EnergySourcesSection';
import { ConsumersSection } from './ConsumersSection';
import { DecisionLogTable } from './DecisionLogTable';
import { ConsumerModal, SystemConfigModal } from './EmsModals';
import type { ConsumerControlMode, EmsConfigFormState, EnergyConsumer, EnergySystemSnapshot } from './types';

const DEFAULT_CONFIG: EmsConfigFormState = {
    gridMaxKw: 8.0,
    gridKey: '',
    pvKey: '',
    hasBattery: false,
    battPowerKey: '',
    battSocKey: '',
    battReserveKw: 1.0,
    battMaxKw: 5.0,
    invertGridSign: false,
    invertPvSign: false,
    invertBattSign: false,
};

export function EmsPage() {
    const fetchStatus = useCallback(
        (signal: AbortSignal) => apiGet<EnergySystemSnapshot>('/plswk/api/ems/status', { signal }),
        []
    );

    const { data: snapshot, loading, error, refresh } = usePolling<EnergySystemSnapshot>(fetchStatus, 4000);

    // Modal state
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [configForm, setConfigForm] = useState<EmsConfigFormState>(DEFAULT_CONFIG);
    const [savingConfig, setSavingConfig] = useState(false);

    const [showConsumerModal, setShowConsumerModal] = useState(false);
    const [editingConsumer, setEditingConsumer] = useState<Partial<EnergyConsumer> | null>(null);
    const [savingConsumer, setSavingConsumer] = useState(false);
    const [updatingModeId, setUpdatingModeId] = useState<string | null>(null);

    const handleOpenSystemConfig = () => {
        const s = snapshot?.sources;
        setConfigForm({
            gridMaxKw: s?.gridMaxImportKw ?? 8.0,
            gridKey: s?.gridMeterKey ?? '',
            pvKey: s?.pvMeterKey ?? '',
            hasBattery: s?.hasBattery ?? !!s?.batteryPowerKey,
            battPowerKey: s?.batteryPowerKey ?? '',
            battSocKey: s?.batterySocKey ?? '',
            battReserveKw: s?.batteryMinReserveKw ?? 1.0,
            battMaxKw: s?.batteryMaxPowerKw ?? 5.0,
            invertGridSign: s?.invertGridPowerSign ?? false,
            invertPvSign: s?.invertPvPowerSign ?? false,
            invertBattSign: s?.invertBatteryPowerSign ?? false,
        });
        setShowConfigModal(true);
    };

    const openConfigRef = useRef(handleOpenSystemConfig);
    openConfigRef.current = handleOpenSystemConfig;

    useEffect(() => {
        setMobileHeaderAction({
            icon: 'fa-sliders-h',
            title: t('ems_configure_system'),
            onClick: () => openConfigRef.current(),
        });
        return () => setMobileHeaderAction(null);
    }, []);

    const handleSaveSystemConfig = async (e: Event) => {
        e.preventDefault();
        setSavingConfig(true);
        try {
            await apiPost('/plswk/api/ems/config', {
                enabled: snapshot?.enabled ?? true,
                batteryReserveKw: configForm.battReserveKw,
                batteryMaxPowerKw: configForm.battMaxKw,
                batteryPowerKey: configForm.hasBattery ? configForm.battPowerKey : '',
                batterySocKey: configForm.hasBattery ? configForm.battSocKey : '',
                hasBattery: configForm.hasBattery,
                sources: {
                    gridMeterKey: configForm.gridKey,
                    gridMaxImportKw: configForm.gridMaxKw,
                    pvMeterKey: configForm.pvKey,
                    hasBattery: configForm.hasBattery,
                    batteryPowerKey: configForm.hasBattery ? configForm.battPowerKey : '',
                    batterySocKey: configForm.hasBattery ? configForm.battSocKey : '',
                    batteryMaxPowerKw: configForm.battMaxKw,
                    batteryMaxChargeKw: configForm.battMaxKw,
                    batteryMaxDischargeKw: configForm.battMaxKw,
                    batteryMinReserveKw: configForm.battReserveKw,
                    batteryMinSocPct: snapshot?.sources?.batteryMinSocPct ?? 15.0,
                    batteryFullSocPct: snapshot?.sources?.batteryFullSocPct ?? 98.0,
                    invertGridPowerSign: configForm.invertGridSign,
                    invertPvPowerSign: configForm.invertPvSign,
                    invertBatteryPowerSign: configForm.invertBattSign,
                },
            });
            setShowConfigModal(false);
            await refresh();
            notify.success(t('ems_config_saved'));
        } catch (err) {
            console.error('Failed to save config:', err);
            const msg = err instanceof Error ? err.message : String(err);
            notify.error(`Failed to save system configuration: ${msg}`);
        } finally {
            setSavingConfig(false);
        }
    };

    const handleOpenAddConsumer = () => {
        setEditingConsumer({
            id: '',
            name: '',
            basePowerKw: 0.0,
            hasOptionalTier: true,
            maxOptionalKw: 8.0,
            minOptionalKw: 1.38,
            standbyOptionalKw: 0.0,
            actualPowerKey: '',
            forcePowerKey: '',
            priority: (snapshot?.consumers?.length ?? 0) + 1,
            maxPowerKw: 22.0,
        });
        setShowConsumerModal(true);
    };

    const handleOpenEditConsumer = (c: EnergyConsumer) => {
        setEditingConsumer({
            ...c,
            id: c.id,
            name: c.name,
            basePowerKw: c.basePowerKw ?? 0.0,
            hasOptionalTier: c.hasOptionalTier ?? true,
            maxOptionalKw: c.maxOptionalKw ?? 8.0,
            minOptionalKw: c.minOptionalKw ?? 0.0,
            standbyOptionalKw: c.standbyOptionalKw ?? 0.0,
            actualPowerKey: c.actualPowerKey ?? '',
            forcePowerKey: c.forcePowerKey ?? '',
            priority: c.priority ?? 1,
            maxPowerKw: c.maxPowerKw ?? 22.0,
        });
        setShowConsumerModal(true);
    };

    const handleDeleteConsumer = async (id: string, name: string) => {
        if (!(await confirmAction(`Delete consumer '${name}'?`))) return;
        try {
            await apiDelete(`/plswk/api/ems/consumers/${encodeURIComponent(id)}`);
            await refresh();
            notify.success(t('ems_consumer_deleted'));
        } catch (err) {
            console.error('Failed to delete consumer:', err);
            notify.error('Failed to delete consumer');
        }
    };

    const handleChangeConsumerMode = async (id: string, mode: ConsumerControlMode) => {
        setUpdatingModeId(id);
        try {
            await apiPost(`/plswk/api/ems/consumers/${encodeURIComponent(id)}/mode`, { mode });
            await refresh();
            notify.success(t('ems_mode_updated'));
        } catch (err) {
            console.error('Failed to update consumer mode:', err);
            const msg = err instanceof Error ? err.message : String(err);
            notify.error(`Failed to update mode: ${msg}`);
        } finally {
            setUpdatingModeId(null);
        }
    };

    const handleSaveConsumer = async (e: Event) => {
        e.preventDefault();
        if (!editingConsumer) return;
        setSavingConsumer(true);
        try {
            await apiPost('/plswk/api/ems/consumers', editingConsumer);
            setShowConsumerModal(false);
            setEditingConsumer(null);
            await refresh();
            notify.success(t('ems_consumer_saved'));
        } catch (err) {
            console.error('Failed to save consumer:', err);
            const msg = err instanceof Error ? err.message : String(err);
            notify.error(`Failed to save consumer: ${msg}`);
        } finally {
            setSavingConsumer(false);
        }
    };

    if (loading && !snapshot) {
        return <PageLoader label="Loading Energy Management..." className="min-h-[60vh]" />;
    }

    if (error && !snapshot) {
        return (
            <div class="max-w-7xl mx-auto px-2 py-3 sm:px-4 sm:py-8">
                <ErrorState message={error} onRetry={() => void refresh()} />
            </div>
        );
    }

    return (
        <div class="max-w-7xl mx-auto px-2 py-3 sm:px-4 sm:py-8 space-y-3 sm:space-y-8">
            <EmsHeader snapshot={snapshot} onOpenConfig={handleOpenSystemConfig} />

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <EnergySourcesSection snapshot={snapshot} />
                <ConsumersSection
                    snapshot={snapshot}
                    onAddConsumer={handleOpenAddConsumer}
                    onEditConsumer={handleOpenEditConsumer}
                    onDeleteConsumer={(id, name) => void handleDeleteConsumer(id, name)}
                    onChangeMode={(id, mode) => void handleChangeConsumerMode(id, mode)}
                    updatingModeId={updatingModeId}
                />
            </div>

            <DecisionLogTable logs={snapshot?.logs} />

            <SystemConfigModal
                open={showConfigModal}
                config={configForm}
                saving={savingConfig}
                onChange={setConfigForm}
                onClose={() => setShowConfigModal(false)}
                onSubmit={(e) => void handleSaveSystemConfig(e)}
            />

            <ConsumerModal
                open={showConsumerModal}
                consumer={editingConsumer}
                saving={savingConsumer}
                onChange={setEditingConsumer}
                onClose={() => setShowConsumerModal(false)}
                onSubmit={(e) => void handleSaveConsumer(e)}
            />
        </div>
    );
}

export default EmsPage;
