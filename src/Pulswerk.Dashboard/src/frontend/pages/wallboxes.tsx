import { useState, useEffect, useCallback } from 'preact/hooks';
import { t } from '../i18n';
import { apiGet, apiPost, notify } from '../lib';
import { usePolling } from '../hooks';
import {
    Button,
    EmptyState,
    ErrorState,
    KpiCard,
    Modal,
    PageLoader,
    StatusBadge,
} from '../components/ui';

interface Wallbox {
    id: string;
    name: string;
    connected: boolean;
    status: string;
    power: number;
    energyImport: number;
    current: number;
    voltage: number;
    phases?: number;
    activeUser: string;
}

interface RfidMapping {
    idTag: string;
    userName: string;
}

interface WallboxCommandBody {
    chargePointId: string;
    command: 'start' | 'stop' | 'unlock';
    rfidTag?: string;
    transactionId?: number;
}

interface WallboxCommandResponse {
    success?: boolean;
    error?: string;
}

export function WallboxesPage() {
    const [rfids, setRfids] = useState<RfidMapping[]>([]);
    const [submitting, setSubmitting] = useState<string | null>(null);
    const [showStartModal, setShowStartModal] = useState<string | null>(null);
    const [selectedRfid, setSelectedRfid] = useState<string>('');
    const [customRfid, setCustomRfid] = useState<string>('');

    const fetchWallboxes = useCallback(
        (signal: AbortSignal) => apiGet<Wallbox[]>('/plswk/api/wallboxes', { signal }),
        []
    );

    const {
        data: wallboxesData,
        loading,
        error,
        refresh,
    } = usePolling<Wallbox[]>(fetchWallboxes, 3000);

    const wallboxes = wallboxesData ?? [];

    useEffect(() => {
        let cancelled = false;
        const loadRfids = async () => {
            try {
                const data = await apiGet<RfidMapping[]>('/plswk/api/billing/rfid');
                if (cancelled) return;
                setRfids(Array.isArray(data) ? data : []);
                if (Array.isArray(data) && data.length > 0) {
                    setSelectedRfid(data[0].idTag);
                }
            } catch (err) {
                console.error('Failed to fetch RFIDs:', err);
            }
        };
        void loadRfids();
        return () => {
            cancelled = true;
        };
    }, []);

    const handleCommand = async (
        chargepointId: string,
        command: 'start' | 'stop' | 'unlock',
        extra?: { rfid?: string }
    ) => {
        setSubmitting(`${chargepointId}-${command}`);
        try {
            const body: WallboxCommandBody = {
                chargePointId: chargepointId,
                command,
            };
            if (command === 'start') {
                body.rfidTag = extra?.rfid || 'RemoteUser';
            } else if (command === 'stop') {
                body.transactionId = 1;
            }

            const result = await apiPost<WallboxCommandResponse>(
                '/plswk/api/wallboxes/command',
                body
            );

            if (result?.success !== false) {
                notify.success(`${command.toUpperCase()} command sent successfully!`);
            } else {
                notify.error(result.error || `Failed to execute ${command} command.`);
            }
        } catch (err) {
            const message =
                err instanceof Error ? err.message : 'Error communicating with server.';
            notify.error(message);
        } finally {
            setSubmitting(null);
            setShowStartModal(null);
            void refresh();
        }
    };

    if (loading && !wallboxesData) {
        return <PageLoader label={t('loading')} />;
    }

    if (error && !wallboxesData) {
        return <ErrorState message={error} onRetry={() => void refresh()} />;
    }

    const onlineCount = wallboxes.filter((w) => w.connected).length;
    const chargingCount = wallboxes.filter((w) => w.status === 'Charging').length;
    const totalPower = wallboxes.reduce((acc, curr) => acc + curr.power, 0);

    return (
        <div class="flex flex-col gap-6 w-full page-enter">
            {error && (
                <ErrorState compact message={error} onRetry={() => void refresh()} />
            )}

            {/* Stats Summary cards (preserves .glass .text-2xl E2E selector) */}
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                <KpiCard
                    label={t('wb_online')}
                    value={onlineCount}
                    icon="fa-link"
                    accent="emerald"
                />
                <KpiCard
                    label={t('wb_active_charging')}
                    value={chargingCount}
                    icon="fa-bolt"
                    accent="amber"
                />
                <KpiCard
                    label={t('wb_total_power')}
                    value={`${totalPower.toFixed(1)} kW`}
                    icon="fa-plug"
                    accent="sky"
                />
            </div>

            {/* Wallbox Grid */}
            {wallboxes.length === 0 ? (
                <EmptyState
                    icon="fa-charging-station"
                    title="No wallboxes configured"
                    description="Connect an OCPP wallbox to monitor live charging sessions and send remote commands."
                />
            ) : (
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                    {wallboxes.map((wb) => {
                        const isBusy = submitting !== null;
                        const statusVariant =
                            wb.status === 'Charging'
                                ? 'warning'
                                : wb.status === 'Available'
                                  ? 'success'
                                  : wb.status === 'Preparing'
                                    ? 'info'
                                    : 'neutral';

                        return (
                            <div
                                key={wb.id}
                                class="bg-slate-800 border border-slate-700/70 rounded-xl overflow-hidden flex flex-col shadow-lg transition-transform duration-150 hover:scale-[1.01]"
                            >
                                {/* Card Header */}
                                <div class="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-700/70 flex justify-between items-center bg-black/10">
                                    <div>
                                        <h3 class="font-bold text-slate-100 text-base">{wb.name}</h3>
                                        <p class="text-xs text-slate-400 font-mono mt-0.5">{wb.id}</p>
                                    </div>
                                    <div class="flex items-center gap-2">
                                        <StatusBadge
                                            variant={wb.connected ? 'success' : 'danger'}
                                            dot
                                        >
                                            {wb.connected
                                                ? t('wb_online')
                                                : t('status_offline').charAt(0).toUpperCase() +
                                                  t('status_offline').slice(1)}
                                        </StatusBadge>
                                    </div>
                                </div>

                                {/* Card Body */}
                                <div class="p-4 sm:p-6 grid grid-cols-2 gap-3 sm:gap-4 flex-1">
                                    <div class="flex flex-col gap-1">
                                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider">
                                            {t('wb_status')}
                                        </span>
                                        <div>
                                            <StatusBadge variant={statusVariant} dot>
                                                {wb.status}
                                            </StatusBadge>
                                        </div>
                                    </div>

                                    <div class="flex flex-col gap-1">
                                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider">
                                            {t('wb_active_user')}
                                        </span>
                                        <span class="text-sm font-semibold text-slate-100 font-mono truncate">
                                            {wb.activeUser}
                                        </span>
                                    </div>

                                    <div class="flex flex-col gap-1">
                                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider">
                                            {t('wb_power')}
                                        </span>
                                        <span class="text-lg font-black text-sky-400">
                                            {wb.power.toFixed(2)} kW
                                        </span>
                                    </div>

                                    <div class="flex flex-col gap-1">
                                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider">
                                            {t('wb_total_energy')}
                                        </span>
                                        <span class="text-sm font-semibold text-slate-100 font-mono">
                                            {wb.energyImport.toFixed(1)} kWh
                                        </span>
                                    </div>

                                    <div class="col-span-2 border-t border-slate-700/40 pt-3 mt-1 grid grid-cols-2 gap-4">
                                        <div>
                                            <span class="text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider">
                                                {t('wb_curr_volt')}
                                            </span>
                                            <div class="text-xs font-semibold text-slate-300 mt-0.5">
                                                {wb.current.toFixed(1)} A &nbsp;·&nbsp;{' '}
                                                {wb.voltage.toFixed(0)} V &nbsp;·&nbsp;{' '}
                                                {wb.phases || 3}P
                                            </div>
                                        </div>
                                        {wb.status === 'Charging' && (
                                            <div class="flex flex-col gap-1">
                                                <div class="flex justify-between items-center text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider">
                                                    <span>{t('wb_charge_rate')}</span>
                                                    <span class="text-amber-400">
                                                        {((wb.power / 11) * 100).toFixed(0)}%
                                                    </span>
                                                </div>
                                                <div class="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-700/50 mt-1">
                                                    <div
                                                        class="bg-gradient-to-r from-amber-500 to-yellow-400 h-full rounded-full transition-all duration-500"
                                                        style={{
                                                            width: `${Math.min(100, (wb.power / 11) * 100)}%`,
                                                        }}
                                                    ></div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Card Footer Actions (preserves .px-6.py-4.border-t button E2E selector) */}
                                <div class="px-6 py-4 border-t border-slate-700/60 bg-black/10 flex items-center justify-end gap-2">
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        icon="fa-key"
                                        loading={submitting === `${wb.id}-unlock`}
                                        disabled={isBusy || !wb.connected}
                                        onClick={() => void handleCommand(wb.id, 'unlock')}
                                        className="min-h-[44px]"
                                    >
                                        {t('wb_unlock')}
                                    </Button>
                                    {wb.status === 'Charging' ? (
                                        <Button
                                            variant="danger"
                                            size="sm"
                                            icon="fa-stop"
                                            loading={submitting === `${wb.id}-stop`}
                                            disabled={isBusy || !wb.connected}
                                            onClick={() => void handleCommand(wb.id, 'stop')}
                                            className="min-h-[44px]"
                                        >
                                            {t('wb_stop_charge')}
                                        </Button>
                                    ) : (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            icon="fa-play"
                                            disabled={isBusy || !wb.connected}
                                            onClick={() => {
                                                setSelectedRfid(
                                                    rfids.length > 0 ? rfids[0].idTag : ''
                                                );
                                                setCustomRfid('');
                                                setShowStartModal(wb.id);
                                            }}
                                            className="min-h-[44px] border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                                        >
                                            {t('wb_start_charge')}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Remote Start Modal / Bottom Sheet */}
            <Modal
                open={showStartModal !== null}
                onClose={() => setShowStartModal(null)}
                title={t('wb_auth_title')}
                size="sm"
                mobileSheet
                dataTestId="start-charge-modal"
                footer={
                    <>
                        <Button
                            variant="secondary"
                            onClick={() => setShowStartModal(null)}
                            className="min-h-[44px]"
                        >
                            {t('btn_cancel')}
                        </Button>
                        <Button
                            variant="primary"
                            loading={
                                showStartModal !== null &&
                                submitting === `${showStartModal}-start`
                            }
                            disabled={selectedRfid === '' && !customRfid}
                            onClick={() => {
                                if (showStartModal) {
                                    void handleCommand(showStartModal, 'start', {
                                        rfid: selectedRfid || customRfid,
                                    });
                                }
                            }}
                            className="min-h-[44px]"
                        >
                            {t('wb_auth_start')}
                        </Button>
                    </>
                }
            >
                <div class="flex flex-col gap-3">
                    <p class="text-xs text-slate-400">
                        {t('wb_auth_desc').split('{0}')[0]}
                        <strong>{showStartModal}</strong>
                        {t('wb_auth_desc').split('{0}')[1] || ''}
                    </p>

                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('wb_known_users')}
                        </label>
                        <select
                            value={selectedRfid}
                            onChange={(e) =>
                                setSelectedRfid((e.target as HTMLSelectElement).value)
                            }
                            class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400 font-mono"
                        >
                            <option value="">{t('wb_custom_card')}</option>
                            {rfids.map((r) => (
                                <option key={r.idTag} value={r.idTag}>
                                    {r.userName} ({r.idTag})
                                </option>
                            ))}
                        </select>

                        {rfids.length > 0 && (
                            <div class="flex flex-wrap gap-1.5 mt-1">
                                {rfids.map((r) => (
                                    <button
                                        key={r.idTag}
                                        type="button"
                                        onClick={() => setSelectedRfid(r.idTag)}
                                        class={`text-[0.68rem] px-2.5 py-1 rounded-md font-mono border transition-all cursor-pointer ${
                                            selectedRfid === r.idTag
                                                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300 font-bold'
                                                : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'
                                        }`}
                                    >
                                        <i
                                            class="fas fa-id-badge mr-1 opacity-70"
                                            aria-hidden="true"
                                        ></i>
                                        {r.userName}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {selectedRfid === '' && (
                        <div class="flex flex-col gap-1.5">
                            <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                                {t('wb_custom_rfid')}
                            </label>
                            <input
                                type="text"
                                value={customRfid}
                                onInput={(e) =>
                                    setCustomRfid((e.target as HTMLInputElement).value)
                                }
                                placeholder="e.g. A1B2C3D4"
                                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400 font-mono"
                            />
                        </div>
                    )}
                </div>
            </Modal>
        </div>
    );
}
