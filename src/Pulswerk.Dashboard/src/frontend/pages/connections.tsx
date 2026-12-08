import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { ConfigPage } from './config.page';
import { t } from '../i18n';
import { apiGet, useAuth } from '../lib';
import {
    Card,
    EmptyState,
    ErrorState,
    PageLoader,
    StatusBadge,
    type BadgeVariant,
} from '../components/ui';

interface ConnectionDevice {
    name: string;
    deviceType: string;
    protocol: string;
    address: string;
    assetType?: string;
    status: string;
    lastSeen: string;
}

interface ConnectionSummary {
    id: string;
    name: string;
    type: string;
    address: string;
    port: number | string;
    status: string;
    onlineCount: number;
    deviceCount: number;
    devices?: ConnectionDevice[];
}

interface ConnectionsApiResponse {
    connections?: ConnectionSummary[];
    canEditConfig?: boolean;
}

interface HealthSample {
    t: string;
    online: number;
    total: number;
}

interface ApexChartInstance {
    render: () => void;
    destroy: () => void;
}

interface ApexChartsConstructor {
    new (el: HTMLElement, options: Record<string, unknown>): ApexChartInstance;
}

interface ConnectionsPageProps {
    initialConnId?: string | null;
}

function getStatusVariant(status: string): BadgeVariant {
    if (status === 'online') return 'success';
    if (status === 'stale') return 'warning';
    return 'danger';
}

export function ConnectionsPage({ initialConnId }: ConnectionsPageProps) {
    const { permissions } = useAuth();
    const [connections, setConnections] = useState<ConnectionSummary[]>([]);
    const [apiCanEditConfig, setApiCanEditConfig] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const chartRef = useRef<HTMLDivElement>(null);
    const chartInstance = useRef<ApexChartInstance | null>(null);

    const canEditConfig = permissions.canEditConfig || apiCanEditConfig;

    const fetchConnections = useCallback(async () => {
        setError(null);
        try {
            const data = await apiGet<ConnectionsApiResponse>('/plswk/api/connections');
            setConnections(data.connections || []);
            setApiCanEditConfig(Boolean(data.canEditConfig));

            const params = new URLSearchParams(window.location.search);
            const queryId = params.get('conn') || initialConnId;
            if (queryId) {
                setSelectedId(queryId);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to fetch connections';
            console.error('Failed to fetch connections:', err);
            setError(message);
        } finally {
            setLoading(false);
        }
    }, [initialConnId]);

    useEffect(() => {
        void fetchConnections();

        const handlePop = () => {
            const params = new URLSearchParams(window.location.search);
            const queryId = params.get('conn');
            if (queryId) setSelectedId(queryId);
        };
        window.addEventListener('popstate', handlePop);
        return () => window.removeEventListener('popstate', handlePop);
    }, [fetchConnections]);

    const selectConnection = (id: string) => {
        setSelectedId(id);
        const url = new URL(window.location.href);
        url.searchParams.set('conn', id);
        window.history.pushState({ connId: id }, '', url.toString());
    };

    const selectedConnection = connections.find((c) => c.id === selectedId);

    // Render 24h ApexCharts health chart when connection details mount / change
    useEffect(() => {
        if (!selectedConnection || selectedId === 'config') return;

        let cancelled = false;

        const loadHealthChart = async () => {
            try {
                const data = await apiGet<HealthSample[]>(
                    `/plswk/api/connection-health/${encodeURIComponent(selectedConnection.id)}`
                );
                if (cancelled) return;

                const onlineSeries = data.map((d) => ({
                    x: new Date(d.t).getTime(),
                    y: d.online,
                }));

                const offlineSeries = data.map((d) => ({
                    x: new Date(d.t).getTime(),
                    y: d.total - d.online,
                }));

                if (chartInstance.current) {
                    chartInstance.current.destroy();
                    chartInstance.current = null;
                }

                const ApexChartsCtor = (
                    window as unknown as { ApexCharts?: ApexChartsConstructor }
                ).ApexCharts;

                if (chartRef.current && ApexChartsCtor) {
                    const total = selectedConnection.deviceCount || 1;
                    const options = {
                        series: [
                            { name: 'Online', data: onlineSeries },
                            { name: 'Offline', data: offlineSeries },
                        ],
                        chart: {
                            type: 'area',
                            height: '100%',
                            stacked: true,
                            animations: { enabled: true, easing: 'easeinout', speed: 400 },
                            toolbar: { show: false },
                            zoom: { enabled: false },
                            accessibility: { enabled: false },
                        },
                        colors: ['#10b981', '#ef4444'],
                        fill: {
                            type: 'gradient',
                            gradient: {
                                shadeIntensity: 1,
                                opacityFrom: 0.5,
                                opacityTo: 0.08,
                                stops: [10, 100],
                            },
                        },
                        stroke: { curve: 'stepline', width: 2 },
                        legend: {
                            show: true,
                            position: 'top',
                            horizontalAlign: 'right',
                            labels: { colors: '#94a3b8' },
                            markers: { width: 8, height: 8, radius: 4 },
                            fontSize: '11px',
                            fontFamily: 'inherit',
                        },
                        grid: {
                            borderColor: 'rgba(255,255,255,0.06)',
                            xaxis: { lines: { show: false } },
                            yaxis: { lines: { show: true } },
                            padding: { bottom: 0, left: 6, right: 6, top: 0 },
                        },
                        xaxis: {
                            type: 'datetime',
                            labels: {
                                style: { colors: '#64748b', fontSize: '10px' },
                                datetimeUTC: false,
                                datetimeFormatter: { hour: 'HH:mm', day: 'dd MMM' },
                            },
                            axisBorder: { show: true, color: 'rgba(255,255,255,0.08)' },
                            axisTicks: { show: false },
                        },
                        yaxis: {
                            min: 0,
                            max: total,
                            forceNiceScale: false,
                            tickAmount: Math.min(total, 5),
                            labels: {
                                style: { colors: '#64748b', fontSize: '10px' },
                                formatter: (v: number) => Math.round(v).toString(),
                            },
                            title: {
                                text: 'devices',
                                style: { color: '#475569', fontSize: '11px' },
                            },
                        },
                        dataLabels: { enabled: false },
                        tooltip: {
                            theme: 'dark',
                            shared: true,
                            intersect: false,
                            x: { format: 'dd MMM HH:mm' },
                            y: {
                                formatter: (val: number) =>
                                    `${val} device${val !== 1 ? 's' : ''}`,
                            },
                        },
                        noData: {
                            text: 'Collecting data\u2026 (first sample in ~5 min)',
                            align: 'center',
                            style: { color: '#475569', fontSize: '13px' },
                        },
                    };
                    chartInstance.current = new ApexChartsCtor(chartRef.current, options);
                    chartInstance.current.render();
                }
            } catch (err) {
                if (!cancelled) {
                    console.error('Failed to load connection health history:', err);
                }
            }
        };

        const timer = setTimeout(() => void loadHealthChart(), 100);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            if (chartInstance.current) {
                chartInstance.current.destroy();
                chartInstance.current = null;
            }
        };
    }, [selectedId, selectedConnection]);

    if (loading) {
        return <PageLoader label={t('loading')} />;
    }

    if (error && connections.length === 0) {
        return <ErrorState message={error} onRetry={() => void fetchConnections()} />;
    }

    return (
        <div class="flex gap-6 h-[calc(100vh-110px)] w-full page-enter" data-testid="conn-layout">
            {/* Left side: connections list */}
            <div
                class="w-[300px] shrink-0 flex flex-col gap-3 overflow-y-auto pr-1 conn-list"
                id="connList"
                data-testid="conn-list"
            >
                {connections.length === 0 ? (
                    <EmptyState
                        compact
                        icon="fa-network-wired"
                        title="No connections"
                        description="No protocol connections are configured."
                    />
                ) : (
                    connections.map((conn) => {
                        const isActive = selectedId === conn.id;
                        return (
                            <div
                                key={conn.id}
                                class={`conn-card glass p-4 rounded-xl border cursor-pointer transition-all duration-150 flex flex-col gap-1.5 select-none hover:border-sky-400 hover:bg-sky-400/5 ${
                                    isActive
                                        ? 'active border-sky-400 bg-sky-400/5 ring-1 ring-sky-500/20'
                                        : 'border-slate-700'
                                }`}
                                onClick={() => selectConnection(conn.id)}
                            >
                                <div class="flex justify-between items-start gap-2">
                                    <div class="font-bold text-[0.95rem] text-slate-50 truncate">
                                        {conn.name}
                                    </div>
                                    <span class="text-[0.65rem] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-white/5 text-slate-400 whitespace-nowrap">
                                        {conn.type}
                                    </span>
                                </div>
                                <div class="text-[0.78rem] text-slate-400 font-mono">
                                    {conn.address} : {conn.port}
                                </div>
                                <div class="flex justify-between items-center mt-0.5">
                                    <StatusBadge variant={getStatusVariant(conn.status)} dot>
                                        {conn.status.toUpperCase()}
                                    </StatusBadge>
                                    <div class="flex items-center gap-1.5 text-[0.72rem] font-bold">
                                        <span class="text-emerald-400">{conn.onlineCount}</span>
                                        {conn.deviceCount - conn.onlineCount > 0 && (
                                            <span class="text-red-400">
                                                {conn.deviceCount - conn.onlineCount}
                                            </span>
                                        )}
                                        <span class="text-slate-500 font-normal">
                                            / {conn.deviceCount}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}

                {canEditConfig && (
                    <div class="mt-auto pt-4">
                        <div
                            class={`conn-card glass p-3.5 rounded-xl border cursor-pointer transition-all duration-150 flex items-center justify-center gap-2 select-none hover:border-amber-400 hover:bg-amber-400/10 text-amber-400 font-bold ${
                                selectedId === 'config'
                                    ? 'active border-amber-400 bg-amber-400/10'
                                    : 'border-amber-500/20'
                            }`}
                            id="btnEditConfig"
                            onClick={() => selectConnection('config')}
                        >
                            <i class="fas fa-cog" aria-hidden="true"></i> Edit Configuration
                        </div>
                    </div>
                )}
            </div>

            {/* Right side: detail panel */}
            <div class="flex-1 flex flex-col gap-4 overflow-hidden" data-testid="conn-detail">
                {selectedId === null && (
                    <div
                        class="flex-1 flex items-center justify-center"
                        id="detailEmpty"
                        data-testid="conn-detail-empty"
                    >
                        <EmptyState
                            icon="fa-network-wired"
                            title="Select a connection"
                            description="Select a connection to view its devices and 24h availability."
                        />
                    </div>
                )}

                {selectedId === 'config' && (
                    <div class="flex-1 overflow-y-auto" id="panel-config">
                        <ConfigPage />
                    </div>
                )}

                {selectedId !== null && selectedId !== 'config' && selectedConnection && (
                    <Card
                        glass={false}
                        padding="none"
                        className="flex-1 flex flex-col overflow-hidden"
                    >
                        <div
                            class="flex-1 flex flex-col overflow-hidden"
                            id={`panel-${selectedConnection.id}`}
                        >
                            {/* Header info */}
                            <div class="px-6 py-5 border-b border-slate-700 flex justify-between items-center shrink-0 bg-black/15">
                                <div>
                                    <div class="text-lg font-bold text-slate-50">
                                        {selectedConnection.name}
                                    </div>
                                    <div class="text-[0.78rem] text-slate-400 font-mono mt-0.5">
                                        {selectedConnection.address} : {selectedConnection.port}{' '}
                                        &nbsp;·&nbsp; {selectedConnection.type} &nbsp;·&nbsp;{' '}
                                        {selectedConnection.id}
                                    </div>
                                </div>
                                <div class="flex gap-6 items-center">
                                    <div class="text-right">
                                        <div class="text-xl font-bold text-sky-400 leading-tight">
                                            {selectedConnection.deviceCount}
                                        </div>
                                        <div class="text-[0.65rem] uppercase tracking-wider text-slate-400">
                                            Devices
                                        </div>
                                    </div>
                                    <div class="text-right flex flex-col items-end gap-1">
                                        <StatusBadge
                                            variant={getStatusVariant(selectedConnection.status)}
                                            dot
                                        >
                                            {selectedConnection.status.toUpperCase()}
                                        </StatusBadge>
                                        <div class="text-[0.65rem] uppercase tracking-wider text-slate-400">
                                            Status
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Health chart */}
                            <div class="px-6 py-5 border-b border-slate-700/50 shrink-0">
                                <div class="flex items-center justify-between mb-2">
                                    <div class="flex items-center gap-2 text-sm font-semibold text-slate-300">
                                        <i
                                            class="fas fa-heartbeat text-emerald-500 text-xs animate-pulse"
                                            aria-hidden="true"
                                        ></i>
                                        Device Availability
                                    </div>
                                    <div class="text-[0.65rem] font-bold text-slate-500 uppercase tracking-widest bg-white/5 px-2 py-0.5 rounded">
                                        24h · 5 min intervals
                                    </div>
                                </div>
                                <div class="h-[110px] health-chart" ref={chartRef}></div>
                            </div>

                            {/* Device list */}
                            <div class="flex-1 overflow-y-auto px-6 py-4 device-table-wrap">
                                {!selectedConnection.devices ||
                                selectedConnection.devices.length === 0 ? (
                                    <EmptyState
                                        compact
                                        icon="fa-microchip"
                                        title="No devices configured"
                                        description="No devices are configured on this connection."
                                    />
                                ) : (
                                    <table class="w-full border-separate border-spacing-0 text-sm">
                                        <thead>
                                            <tr class="text-left text-[0.68rem] font-bold uppercase tracking-wider text-slate-400">
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Device
                                                </th>
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Protocol
                                                </th>
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Address
                                                </th>
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Asset Type
                                                </th>
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Status
                                                </th>
                                                <th class="px-3 py-2.5 border-b border-slate-700 whitespace-nowrap">
                                                    Last Seen
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedConnection.devices.map((dev) => (
                                                <tr
                                                    key={dev.name}
                                                    class="transition-colors duration-150 hover:bg-white/[0.03]"
                                                >
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle">
                                                        <div class="font-semibold text-slate-100">
                                                            {dev.name}
                                                        </div>
                                                        <div class="text-[0.72rem] text-slate-400 mt-0.5">
                                                            {dev.deviceType}
                                                        </div>
                                                    </td>
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle">
                                                        <span class="dev-type-pill inline-block text-[0.68rem] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-sky-400/10 text-sky-400 border border-sky-400/20">
                                                            {dev.protocol}
                                                        </span>
                                                    </td>
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle font-mono text-[0.82rem] text-slate-300">
                                                        {dev.address}
                                                    </td>
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle">
                                                        {dev.assetType ? (
                                                            <span class="inline-block text-[0.68rem] px-2 py-0.5 rounded bg-white/5 text-slate-400 font-mono">
                                                                {dev.assetType}
                                                            </span>
                                                        ) : (
                                                            <span class="text-slate-400 opacity-40">
                                                                –
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle">
                                                        <StatusBadge
                                                            variant={getStatusVariant(dev.status)}
                                                            dot
                                                        >
                                                            {dev.status.toUpperCase()}
                                                        </StatusBadge>
                                                    </td>
                                                    <td class="px-3 py-3 border-b border-white/[0.04] align-middle text-[0.78rem] font-mono text-slate-400">
                                                        {dev.lastSeen}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                    </Card>
                )}
            </div>
        </div>
    );
}
