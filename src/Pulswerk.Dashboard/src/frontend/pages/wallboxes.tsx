import { useState, useEffect, useCallback, useMemo } from 'preact/hooks';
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

type WallboxMode = 'Auto' | 'FullPower' | 'Off';

interface Wallbox {
    id: string;
    name: string;
    path?: string[];
    connected: boolean;
    status: string;
    power: number;
    energyImport: number;
    current: number;
    voltage: number;
    phases?: number;
    activeUser: string;
    emsConsumerId?: string | null;
    emsMode?: WallboxMode | null;
}

interface WallboxGroup {
    key: string;
    label: string;
    items: Wallbox[];
    onlineCount: number;
    chargingCount: number;
    totalPower: number;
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

type StatusFilter = 'all' | 'charging' | 'online' | 'offline';
type ViewMode = 'grid' | 'table';

export function WallboxesPage() {
    const [rfids, setRfids] = useState<RfidMapping[]>([]);
    const [submitting, setSubmitting] = useState<string | null>(null);
    const [showStartModal, setShowStartModal] = useState<string | null>(null);
    const [selectedRfid, setSelectedRfid] = useState<string>('');
    const [customRfid, setCustomRfid] = useState<string>('');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [viewMode, setViewMode] = useState<ViewMode>('grid');
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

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

    const handleModeChange = async (chargepointId: string, mode: WallboxMode) => {
        setSubmitting(`${chargepointId}-mode`);
        try {
            await apiPost(`/plswk/api/wallboxes/${encodeURIComponent(chargepointId)}/mode`, { mode });
            notify.success(t('ems_mode_updated'));
            void refresh();
        } catch (err) {
            const message =
                err instanceof Error ? err.message : 'Failed to update charging mode.';
            notify.error(message);
        } finally {
            setSubmitting(null);
        }
    };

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
    const offlineCount = wallboxes.length - onlineCount;
    const chargingCount = wallboxes.filter((w) => w.status === 'Charging').length;
    const totalPower = wallboxes.reduce((acc, curr) => acc + curr.power, 0);

    const filteredWallboxes = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return wallboxes.filter((wb) => {
            if (statusFilter === 'charging' && wb.status !== 'Charging') return false;
            if (statusFilter === 'online' && !wb.connected) return false;
            if (statusFilter === 'offline' && wb.connected) return false;
            if (q) {
                const pathStr = wb.path?.join(' / ') || '';
                const hay = `${wb.name} ${wb.id} ${wb.activeUser} ${wb.status} ${pathStr}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [wallboxes, statusFilter, searchQuery]);

    const hasAnyPath = useMemo(
        () => wallboxes.some((wb) => Array.isArray(wb.path) && wb.path.length > 0),
        [wallboxes]
    );

    const groupedWallboxes = useMemo<WallboxGroup[]>(() => {
        const map = new Map<string, Wallbox[]>();
        for (const wb of filteredWallboxes) {
            const segments = (wb.path || []).map((s) => s.trim()).filter(Boolean);
            const key = segments.length > 0 ? segments.join(' / ') : '__unassigned__';
            const list = map.get(key);
            if (list) list.push(wb);
            else map.set(key, [wb]);
        }

        const keys = Array.from(map.keys()).sort((a, b) => {
            if (a === '__unassigned__') return 1;
            if (b === '__unassigned__') return -1;
            return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        });

        return keys.map((key) => {
            const items = map.get(key)!;
            return {
                key,
                label: key === '__unassigned__' ? 'Unassigned' : key,
                items,
                onlineCount: items.filter((w) => w.connected).length,
                chargingCount: items.filter((w) => w.status === 'Charging').length,
                totalPower: items.reduce((acc, w) => acc + w.power, 0),
            };
        });
    }, [filteredWallboxes]);

    const toggleGroup = (key: string) => {
        setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const openStartModal = (wbId: string) => {
        setSelectedRfid(rfids.length > 0 ? rfids[0].idTag : '');
        setCustomRfid('');
        setShowStartModal(wbId);
    };

    const openTelemetryDetails = (key: string) => {
        const win = window as unknown as { openTelemetryDetails?: (k: string) => void };
        win.openTelemetryDetails?.(key);
    };

    const getStatusVariant = (status: string) =>
        status === 'Charging'
            ? ('warning' as const)
            : status === 'Available'
              ? ('success' as const)
              : status === 'Preparing'
                ? ('info' as const)
                : ('neutral' as const);

    return (
        <div class="flex flex-col gap-3 w-full page-enter">
            {error && (
                <ErrorState compact message={error} onRetry={() => void refresh()} />
            )}

            {/* Compact Stats Summary bar (preserves .glass .text-2xl E2E selector) */}
            <div class="grid grid-cols-3 gap-2.5 sm:gap-3">
                <KpiCard
                    label={t('wb_online')}
                    value={onlineCount}
                    subValue={`/ ${wallboxes.length}`}
                    icon="fa-link"
                    accent="emerald"
                    className="!p-3 sm:!p-3.5"
                />
                <KpiCard
                    label={t('wb_active_charging')}
                    value={chargingCount}
                    icon="fa-bolt"
                    accent="amber"
                    className="!p-3 sm:!p-3.5"
                />
                <KpiCard
                    label={t('wb_total_power')}
                    value={`${totalPower.toFixed(1)} kW`}
                    icon="fa-plug"
                    accent="sky"
                    className="!p-3 sm:!p-3.5"
                />
            </div>

            {/* Compact Filter, Search & View Toggle Bar */}
            {wallboxes.length > 0 && (
                <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/50 border border-white/10 rounded-xl px-3 py-2">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        {(
                            [
                                { id: 'all', label: `All (${wallboxes.length})` },
                                { id: 'charging', label: `Charging (${chargingCount})` },
                                { id: 'online', label: `Online (${onlineCount})` },
                                { id: 'offline', label: `Offline (${offlineCount})` },
                            ] as const
                        ).map((chip) => (
                            <button
                                key={chip.id}
                                type="button"
                                onClick={() => setStatusFilter(chip.id)}
                                class={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                    statusFilter === chip.id
                                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                        : 'bg-slate-800/60 text-slate-400 border border-transparent hover:text-slate-200 hover:bg-slate-800'
                                }`}
                            >
                                {chip.label}
                            </button>
                        ))}
                    </div>

                    <div class="flex items-center gap-2 ml-auto">
                        <div class="relative">
                            <i
                                class="fas fa-search text-[11px] text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                type="text"
                                value={searchQuery}
                                onInput={(e) =>
                                    setSearchQuery((e.target as HTMLInputElement).value)
                                }
                                placeholder="Filter wallboxes..."
                                class="bg-slate-950/70 border border-slate-700/80 rounded-lg pl-7 pr-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none w-44 sm:w-52"
                            />
                        </div>

                        <div class="inline-flex rounded-lg bg-slate-950/70 border border-slate-700/80 p-0.5">
                            <button
                                type="button"
                                title="Compact Grid View"
                                aria-label="Compact Grid View"
                                onClick={() => setViewMode('grid')}
                                class={`px-2 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                                    viewMode === 'grid'
                                        ? 'bg-sky-500/20 text-sky-300'
                                        : 'text-slate-400 hover:text-slate-200'
                                }`}
                            >
                                <i class="fas fa-th" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                title="Dense Table View"
                                aria-label="Dense Table View"
                                onClick={() => setViewMode('table')}
                                class={`px-2 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                                    viewMode === 'table'
                                        ? 'bg-sky-500/20 text-sky-300'
                                        : 'text-slate-400 hover:text-slate-200'
                                }`}
                            >
                                <i class="fas fa-list" aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Wallbox Grid / Dense Table */}
            {wallboxes.length === 0 ? (
                <EmptyState
                    icon="fa-charging-station"
                    title="No wallboxes configured"
                    description="Connect an OCPP wallbox to monitor live charging sessions and send remote commands."
                />
            ) : filteredWallboxes.length === 0 ? (
                <EmptyState
                    compact
                    icon="fa-filter"
                    title="No wallboxes match filter"
                    description="Adjust your search or status filter."
                />
            ) : (
                <div class="flex flex-col gap-4">
                    {groupedWallboxes.map((group) => {
                        const isCollapsed = Boolean(collapsedGroups[group.key]);
                        const showHeader = hasAnyPath;
                        return (
                            <section key={group.key} class="flex flex-col gap-2.5">
                                {showHeader && (
                                    <button
                                        type="button"
                                        onClick={() => toggleGroup(group.key)}
                                        class="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-900/70 border border-white/10 hover:border-sky-500/30 transition-colors text-left cursor-pointer"
                                    >
                                        <div class="flex items-center gap-2 min-w-0">
                                            <i
                                                class={`fas fa-chevron-${isCollapsed ? 'right' : 'down'} text-[11px] text-slate-400 w-3 text-center`}
                                                aria-hidden="true"
                                            />
                                            <i
                                                class="fas fa-folder-open text-xs text-sky-400 shrink-0"
                                                aria-hidden="true"
                                            />
                                            <span class="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                                {group.label}
                                            </span>
                                            <span class="text-[11px] font-mono text-slate-400 shrink-0">
                                                ({group.items.length})
                                            </span>
                                        </div>
                                        <div class="flex items-center gap-3 text-[11px] font-mono shrink-0">
                                            <span class="text-emerald-400">
                                                {group.onlineCount}/{group.items.length} online
                                            </span>
                                            {group.chargingCount > 0 && (
                                                <span class="text-amber-400">
                                                    <i class="fas fa-bolt mr-1" aria-hidden="true" />
                                                    {group.chargingCount}
                                                </span>
                                            )}
                                            <span class="text-sky-400 font-bold tabular-nums">
                                                {group.totalPower.toFixed(1)} kW
                                            </span>
                                        </div>
                                    </button>
                                )}

                                {!isCollapsed &&
                                    (viewMode === 'table' ? (
                                        <div class="bg-slate-800/80 border border-slate-700/70 rounded-xl overflow-x-auto shadow-lg">
                                            <table class="lv-table w-full text-xs">
                                                <thead>
                                                    <tr>
                                                        <th>Wallbox</th>
                                                        <th>Link</th>
                                                        <th>{t('wb_status')}</th>
                                                        <th class="text-right">{t('wb_power')}</th>
                                                        <th class="text-right">{t('wb_total_energy')}</th>
                                                        <th>{t('wb_curr_volt')}</th>
                                                        <th>{t('wb_active_user')}</th>
                                                        <th class="text-right">Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {group.items.map((wb) => {
                                                        const isBusy = submitting !== null;
                                                        return (
                                                            <tr key={wb.id} class="hover:bg-white/[0.03]">
                                                                <td class="py-2">
                                                                    <div class="font-semibold text-slate-100 leading-tight">
                                                                        {wb.name}
                                                                    </div>
                                                                    <div class="text-[11px] text-slate-400 font-mono">
                                                                        {wb.id}
                                                                    </div>
                                                                </td>
                                                                <td>
                                                                    <StatusBadge
                                                                        variant={wb.connected ? 'success' : 'danger'}
                                                                        dot
                                                                    >
                                                                        {wb.connected
                                                                            ? t('wb_online')
                                                                            : t('status_offline')
                                                                                  .charAt(0)
                                                                                  .toUpperCase() +
                                                                              t('status_offline').slice(1)}
                                                                    </StatusBadge>
                                                                </td>
                                                                <td>
                                                                    <StatusBadge
                                                                        variant={getStatusVariant(wb.status)}
                                                                        dot
                                                                    >
                                                                        {wb.status}
                                                                    </StatusBadge>
                                                                </td>
                                                                <td class="text-right font-mono font-bold text-sky-400 tabular-nums">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openTelemetryDetails(`${wb.id}_power`)}
                                                                        title={`${wb.name} – ${t('wb_power')}`}
                                                                        class="font-mono font-bold text-sky-400 hover:text-sky-300 hover:underline underline-offset-2 cursor-pointer transition-colors"
                                                                    >
                                                                        {wb.power.toFixed(2)} kW
                                                                    </button>
                                                                </td>
                                                                <td class="text-right font-mono text-slate-200 tabular-nums">
                                                                    {wb.energyImport.toFixed(1)} kWh
                                                                </td>
                                                                <td class="font-mono text-slate-300 tabular-nums whitespace-nowrap">
                                                                    {wb.current.toFixed(1)} A ·{' '}
                                                                    {wb.voltage.toFixed(0)} V · {wb.phases || 3}P
                                                                </td>
                                                                <td class="font-mono text-slate-200 max-w-[140px] truncate">
                                                                    {wb.activeUser}
                                                                </td>
                                                                <td class="text-right whitespace-nowrap">
                                                                    <div class="inline-flex items-center gap-1.5">
                                                                        {wb.emsConsumerId && (
                                                                            <div class="inline-flex items-center gap-0.5 bg-slate-900/80 border border-slate-700/70 rounded-lg p-0.5 mr-1">
                                                                                {(
                                                                                    [
                                                                                        { key: 'Auto' as const, label: t('ems_mode_auto'), icon: 'fa-sun', active: 'bg-emerald-500/20 text-emerald-300' },
                                                                                        { key: 'FullPower' as const, label: t('ems_mode_full'), icon: 'fa-bolt', active: 'bg-cyan-500/20 text-cyan-300' },
                                                                                        { key: 'Off' as const, label: t('ems_mode_off'), icon: 'fa-power-off', active: 'bg-rose-500/20 text-rose-300' },
                                                                                    ]
                                                                                ).map(opt => {
                                                                                    const selected = (wb.emsMode ?? 'Auto') === opt.key;
                                                                                    return (
                                                                                        <button
                                                                                            key={opt.key}
                                                                                            type="button"
                                                                                            disabled={isBusy || selected}
                                                                                            onClick={() => void handleModeChange(wb.id, opt.key)}
                                                                                            title={opt.label}
                                                                                            class={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                                                                                                selected
                                                                                                    ? opt.active
                                                                                                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                                                                                            } disabled:cursor-default`}
                                                                                        >
                                                                                            <i class={`fas ${opt.icon} text-[9px]`}></i>
                                                                                            <span class="hidden xl:inline">{opt.label}</span>
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}
                                                                        <Button
                                                                            variant="secondary"
                                                                            size="sm"
                                                                            icon="fa-key"
                                                                            loading={
                                                                                submitting === `${wb.id}-unlock`
                                                                            }
                                                                            disabled={isBusy || !wb.connected}
                                                                            onClick={() =>
                                                                                void handleCommand(wb.id, 'unlock')
                                                                            }
                                                                            className="!py-1 !px-2 text-[11px]"
                                                                        >
                                                                            {t('wb_unlock')}
                                                                        </Button>
                                                                        {wb.status === 'Charging' ? (
                                                                            <Button
                                                                                variant="danger"
                                                                                size="sm"
                                                                                icon="fa-stop"
                                                                                loading={
                                                                                    submitting === `${wb.id}-stop`
                                                                                }
                                                                                disabled={isBusy || !wb.connected}
                                                                                onClick={() =>
                                                                                    void handleCommand(wb.id, 'stop')
                                                                                }
                                                                                className="!py-1 !px-2 text-[11px]"
                                                                            >
                                                                                {t('wb_stop_charge')}
                                                                            </Button>
                                                                        ) : (
                                                                            <Button
                                                                                variant="secondary"
                                                                                size="sm"
                                                                                icon="fa-play"
                                                                                disabled={isBusy || !wb.connected}
                                                                                onClick={() => openStartModal(wb.id)}
                                                                                className="!py-1 !px-2 text-[11px] border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                                                                            >
                                                                                {t('wb_start_charge')}
                                                                            </Button>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
                                            {group.items.map((wb) => {
                                                const isBusy = submitting !== null;
                                                const statusVariant = getStatusVariant(wb.status);
                                                const chargePct = Math.min(100, (wb.power / 11) * 100);

                                                return (
                                                    <div
                                                        key={wb.id}
                                                        class="bg-slate-800 border border-slate-700/70 rounded-xl overflow-hidden flex flex-col shadow-md transition-colors duration-150 hover:border-slate-600"
                                                    >
                                                        {/* Compact Card Header */}
                                                        <div class="px-3 py-2 border-b border-slate-700/70 flex justify-between items-center gap-2 bg-black/15">
                                                            <div class="min-w-0">
                                                                <h3
                                                                    class="font-bold text-slate-100 text-sm leading-tight truncate"
                                                                    title={wb.name}
                                                                >
                                                                    {wb.name}
                                                                </h3>
                                                                <p
                                                                    class="text-[11px] text-slate-400 font-mono truncate"
                                                                    title={wb.id}
                                                                >
                                                                    {wb.id}
                                                                </p>
                                                            </div>
                                                            <StatusBadge
                                                                variant={wb.connected ? 'success' : 'danger'}
                                                                dot
                                                                className="shrink-0 !text-[10px] !px-2 !py-0.5"
                                                            >
                                                                {wb.connected
                                                                    ? t('wb_online')
                                                                    : t('status_offline')
                                                                          .charAt(0)
                                                                          .toUpperCase() +
                                                                      t('status_offline').slice(1)}
                                                            </StatusBadge>
                                                        </div>

                                                        {/* Compact Card Body */}
                                                        <div class="px-3 py-2.5 flex flex-col gap-2 flex-1">
                                                            {/* Status + Live Power on one row */}
                                                            <div class="flex items-center justify-between gap-2">
                                                                <StatusBadge
                                                                    variant={statusVariant}
                                                                    dot
                                                                    className="!text-[11px] !px-2 !py-0.5"
                                                                >
                                                                    {wb.status}
                                                                </StatusBadge>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openTelemetryDetails(`${wb.id}_power`)}
                                                                    title={`${wb.name} – ${t('wb_power')}`}
                                                                    class="text-base font-black text-sky-400 hover:text-sky-300 hover:underline underline-offset-2 font-mono tabular-nums cursor-pointer transition-colors"
                                                                >
                                                                    {wb.power.toFixed(2)} kW
                                                                </button>
                                                            </div>

                                                            {/* User + Energy compact 2-col row */}
                                                            <div class="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-700/40">
                                                                <div class="min-w-0">
                                                                    <span class="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                                                                        {t('wb_active_user')}
                                                                    </span>
                                                                    <span
                                                                        class="text-xs font-medium text-slate-200 font-mono truncate block"
                                                                        title={wb.activeUser}
                                                                    >
                                                                        {wb.activeUser}
                                                                    </span>
                                                                </div>
                                                                <div class="text-right">
                                                                    <span class="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                                                                        {t('wb_total_energy')}
                                                                    </span>
                                                                    <span class="text-xs font-medium text-slate-200 font-mono tabular-nums">
                                                                        {wb.energyImport.toFixed(1)} kWh
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            {/* Electrical telemetry + persistent charge bar (keeps card height stable) */}
                                                            <div class="flex items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                                                                <span>
                                                                    {wb.current.toFixed(1)} A ·{' '}
                                                                    {wb.voltage.toFixed(0)} V · {wb.phases || 3}P
                                                                </span>
                                                                <span
                                                                    class={
                                                                        wb.status === 'Charging'
                                                                            ? 'text-amber-400 font-semibold'
                                                                            : 'text-slate-600 font-semibold'
                                                                    }
                                                                >
                                                                    {wb.status === 'Charging'
                                                                        ? `${chargePct.toFixed(0)}%`
                                                                        : '0%'}
                                                                </span>
                                                            </div>
                                                            <div class="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden border border-slate-700/50">
                                                                <div
                                                                    class="bg-gradient-to-r from-amber-500 to-yellow-400 h-full rounded-full transition-all duration-500"
                                                                    style={{
                                                                        width:
                                                                            wb.status === 'Charging'
                                                                                ? `${chargePct}%`
                                                                                : '0%',
                                                                    }}
                                                                ></div>
                                                            </div>

                                                            {/* EMS Mode Switch: Auto / Full Power / Off */}
                                                            {wb.emsConsumerId && (
                                                                <div class="mt-auto flex items-center gap-1 pt-1.5 border-t border-slate-700/40">
                                                                    {(
                                                                        [
                                                                            { key: 'Auto' as const, label: t('ems_mode_auto'), icon: 'fa-sun', active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
                                                                            { key: 'FullPower' as const, label: t('ems_mode_full'), icon: 'fa-bolt', active: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
                                                                            { key: 'Off' as const, label: t('ems_mode_off'), icon: 'fa-power-off', active: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
                                                                        ]
                                                                    ).map(opt => {
                                                                        const selected = (wb.emsMode ?? 'Auto') === opt.key;
                                                                        return (
                                                                            <button
                                                                                key={opt.key}
                                                                                type="button"
                                                                                disabled={isBusy || selected}
                                                                                onClick={() => void handleModeChange(wb.id, opt.key)}
                                                                                class={`flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                                                                    selected
                                                                                        ? opt.active
                                                                                        : 'border-slate-700/60 bg-slate-900/50 text-slate-400 hover:text-slate-200 hover:bg-slate-700/60'
                                                                                } disabled:cursor-default`}
                                                                            >
                                                                                <i class={`fas ${opt.icon} text-[10px]`}></i>
                                                                                <span class="truncate">{opt.label}</span>
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Compact Card Footer (preserves .px-6.py-4.border-t button E2E selector) */}
                                                        <div class="px-6 py-4 !px-3 !py-2 border-t border-slate-700/60 bg-black/15 flex items-center justify-end gap-1.5">
                                                            <Button
                                                                variant="secondary"
                                                                size="sm"
                                                                icon="fa-key"
                                                                loading={submitting === `${wb.id}-unlock`}
                                                                disabled={isBusy || !wb.connected}
                                                                onClick={() => void handleCommand(wb.id, 'unlock')}
                                                                className="!py-1.5 !px-2.5 !text-xs"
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
                                                                    className="!py-1.5 !px-2.5 !text-xs"
                                                                >
                                                                    {t('wb_stop_charge')}
                                                                </Button>
                                                            ) : (
                                                                <Button
                                                                    variant="secondary"
                                                                    size="sm"
                                                                    icon="fa-play"
                                                                    disabled={isBusy || !wb.connected}
                                                                    onClick={() => openStartModal(wb.id)}
                                                                    className="!py-1.5 !px-2.5 !text-xs border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                                                                >
                                                                    {t('wb_start_charge')}
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                            </section>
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
