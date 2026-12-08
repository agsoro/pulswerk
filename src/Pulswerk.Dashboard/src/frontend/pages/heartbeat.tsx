import { useEffect, useRef } from 'preact/hooks';
import { apiGet } from '../lib/api';
import { usePolling } from '../hooks/usePolling';
import { PageLoader, ErrorState, KpiCard, Card, StatusBadge } from '../components/ui';
import { t } from '../i18n';

interface HeartbeatStats {
    isScanning: boolean;
    uptimeSeconds: number;
    updatesPerMinute: number;
    totalTelemetries: number;
    databaseSizeBytes: number;
    version: string;
    onlineDevices: number;
    staleDevices: number;
    offlineDevices: number;
    totalDevices: number;
    totalTelemetryKeys: number;
    workingSetMb: number;
    gcHeapMb: number;
    tcpConnections: number;
    oldestDeviceSeenUtc?: string | null;
    totalUpdates: number;
    totalPushUpdates: number;
    totalPullUpdates: number;
}

interface ApexChartInstance {
    render: () => void;
    updateSeries: (series: Array<{ name: string; data: number[] }>) => void;
    destroy: () => void;
}

interface ApexChartsCtor {
    new (el: HTMLElement, options: Record<string, unknown>): ApexChartInstance;
}

function formatUptime(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return d > 0
        ? `${d}d ${h}h ${m}m`
        : (h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`);
}

function formatSize(bytes: number): string {
    if (bytes > 1024 * 1024 * 1024) {
        return (bytes / (1024.0 * 1024.0 * 1024.0)).toFixed(2) + ' GB';
    }
    return (bytes / (1024.0 * 1024.0)).toFixed(2) + ' MB';
}

export function HeartbeatPage() {
    const chartRef = useRef<HTMLDivElement>(null);
    const chartInstance = useRef<ApexChartInstance | null>(null);
    const pushBufferRef = useRef<number[]>(Array(60).fill(0));
    const pullBufferRef = useRef<number[]>(Array(60).fill(0));
    const lastPushRef = useRef<number>(0);
    const lastPullRef = useRef<number>(0);
    const initializedCountersRef = useRef<boolean>(false);

    const { data: stats, loading, error, refresh } = usePolling<HeartbeatStats>(
        async (signal) => {
            const data = await apiGet<HeartbeatStats>('/plswk/api/heartbeat/stats', { signal });

            if (!initializedCountersRef.current) {
                lastPushRef.current = data.totalPushUpdates;
                lastPullRef.current = data.totalPullUpdates;
                initializedCountersRef.current = true;
            } else {
                const pushDiff = Math.max(0, data.totalPushUpdates - lastPushRef.current);
                const pullDiff = Math.max(0, data.totalPullUpdates - lastPullRef.current);
                lastPushRef.current = data.totalPushUpdates;
                lastPullRef.current = data.totalPullUpdates;

                pushBufferRef.current.shift();
                pushBufferRef.current.push(pushDiff);
                pullBufferRef.current.shift();
                pullBufferRef.current.push(pullDiff);

                if (chartInstance.current) {
                    chartInstance.current.updateSeries([
                        { name: 'Push (COV)', data: [...pushBufferRef.current] },
                        { name: 'Pull (Poll)', data: [...pullBufferRef.current] },
                    ]);
                }
            }

            return data;
        },
        1000
    );

    const hasStats = stats !== null;

    // Setup ApexChart once stats are first rendered
    useEffect(() => {
        if (!hasStats) return;

        const ApexCharts = (window as unknown as { ApexCharts?: ApexChartsCtor }).ApexCharts;
        if (chartRef.current && ApexCharts) {
            const options = {
                series: [
                    { name: 'Push (COV)', data: [...pushBufferRef.current] },
                    { name: 'Pull (Poll)', data: [...pullBufferRef.current] },
                ],
                chart: {
                    type: 'area',
                    height: '100%',
                    stacked: true,
                    animations: { enabled: false },
                    toolbar: { show: false },
                    sparkline: { enabled: false },
                    accessibility: { enabled: false },
                },
                colors: ['#8b5cf6', '#10b981'],
                fill: {
                    type: 'gradient',
                    gradient: {
                        shadeIntensity: 1,
                        opacityFrom: 0.45,
                        opacityTo: 0.05,
                        stops: [20, 100],
                    },
                },
                stroke: { curve: 'smooth', width: 2 },
                legend: {
                    show: true,
                    position: 'top',
                    horizontalAlign: 'right',
                    labels: { colors: '#94a3b8' },
                    markers: { width: 8, height: 8, radius: 4 },
                    fontSize: '12px',
                    fontFamily: 'inherit',
                },
                grid: {
                    borderColor: 'rgba(255,255,255,0.06)',
                    xaxis: { lines: { show: false } },
                    yaxis: { lines: { show: true } },
                    padding: { bottom: 10, left: 10, right: 10, top: 0 },
                },
                xaxis: {
                    labels: {
                        show: true,
                        style: { colors: '#64748b', fontSize: '10px' },
                        formatter: (val: number) => (val > 0 ? `-${60 - val}s` : ''),
                    },
                    axisBorder: { show: true, color: 'rgba(255,255,255,0.08)' },
                    axisTicks: { show: false },
                },
                yaxis: {
                    min: 0,
                    forceNiceScale: true,
                    labels: {
                        style: { colors: '#64748b', fontSize: '10px' },
                    },
                    title: { text: 'updates/s', style: { color: '#475569', fontSize: '11px' } },
                },
                dataLabels: { enabled: false },
                tooltip: {
                    theme: 'dark',
                    shared: true,
                    intersect: false,
                    y: { formatter: (val: number) => val.toLocaleString() + ' upd/s' },
                },
            };
            chartInstance.current = new ApexCharts(chartRef.current, options);
            chartInstance.current.render();
        }

        return () => {
            if (chartInstance.current) {
                chartInstance.current.destroy();
                chartInstance.current = null;
            }
        };
    }, [hasStats]);

    if (loading && !stats) {
        return <PageLoader label={t('loading')} />;
    }

    if (error && !stats) {
        return <ErrorState message={error} onRetry={() => void refresh()} />;
    }

    if (!stats) {
        return <ErrorState message="No heartbeat data available." onRetry={() => void refresh()} />;
    }

    return (
        <div class="flex flex-col gap-6 w-full page-enter">
            {error && (
                <ErrorState compact message={error} onRetry={() => void refresh()} />
            )}

            {/* Header */}
            <div class="flex items-center justify-between animate-fade-in shrink-0">
                <div>
                    <h1 class="text-3xl font-extrabold tracking-tight text-white" data-i18n="system_heartbeat">
                        {t('system_heartbeat')}
                    </h1>
                    <p class="text-slate-400 mt-1" data-i18n="system_heartbeat_desc">
                        {t('system_heartbeat_desc')}
                    </p>
                </div>
                <div id="statusBadge">
                    <StatusBadge
                        variant={stats.isScanning ? 'warning' : 'success'}
                        dot
                        className="px-4 py-2 text-sm uppercase tracking-wider shadow-lg"
                    >
                        {stats.isScanning ? t('scanning') : t('system_operational')}
                    </StatusBadge>
                </div>
            </div>

            {/* Top Cards Grid */}
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 animate-slide-up">
                <KpiCard
                    label={t('uptime')}
                    value={formatUptime(stats.uptimeSeconds)}
                    icon="fa-clock"
                    accent="sky"
                />
                <KpiCard
                    label={t('updates_min')}
                    value={stats.updatesPerMinute.toFixed(1)}
                    icon="fa-bolt"
                    accent="emerald"
                />
                <KpiCard
                    label={t('points')}
                    value={stats.totalTelemetries.toLocaleString()}
                    icon="fa-database"
                    accent="cyan"
                />
                <KpiCard
                    label={t('storage')}
                    value={formatSize(stats.databaseSizeBytes)}
                    icon="fa-hdd"
                    accent="amber"
                />
            </div>

            {/* Bottom Section */}
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-8 animate-slide-up">
                {/* System Info */}
                <Card padding="lg" className="lg:col-span-1 rounded-2xl shadow-xl overflow-hidden flex flex-col gap-4 justify-between">
                    <div>
                        <h3 class="text-lg font-bold text-white flex items-center gap-2 border-b border-white/5 pb-4 mb-4">
                            <i class="fas fa-server text-slate-500"></i> {t('system_info')}
                        </h3>
                        <div class="space-y-4">
                            <div class="flex justify-between text-sm">
                                <span class="text-slate-400">{t('version')}</span>
                                <span class="text-white font-medium">{stats.version}</span>
                            </div>
                            <div class="flex justify-between text-sm">
                                <span class="text-slate-400">{t('environment')}</span>
                                <span class="text-white font-medium">{t('production')}</span>
                            </div>
                            <div class="flex justify-between text-sm">
                                <span class="text-slate-400">{t('devices')}</span>
                                <span class="text-white font-medium flex items-center gap-1.5">
                                    <span class="text-emerald-400">{stats.onlineDevices}</span>
                                    {stats.staleDevices > 0 && <span class="text-amber-400">/ {stats.staleDevices} stale</span>}
                                    {stats.offlineDevices > 0 && <span class="text-red-400">/ {stats.offlineDevices} off</span>}
                                    <span class="text-slate-500">/ {stats.totalDevices}</span>
                                </span>
                            </div>
                            <div class="flex justify-between text-sm">
                                <span class="text-slate-400">{t('data_point_keys')}</span>
                                <span class="text-white font-medium">{stats.totalTelemetryKeys.toLocaleString()}</span>
                            </div>
                            <div class="flex justify-between text-sm border-t border-white/5 pt-4">
                                <span class="text-slate-400">Memory (RSS / GC)</span>
                                <span class="text-white font-medium">{stats.workingSetMb} MB / {stats.gcHeapMb} MB</span>
                            </div>
                            <div class="flex justify-between text-sm">
                                <span class="text-slate-400">TCP Connections (pooled)</span>
                                <span class="text-white font-medium">{stats.tcpConnections}</span>
                            </div>
                            {stats.oldestDeviceSeenUtc && (
                                <div class="flex justify-between text-sm">
                                    <span class="text-slate-400">Oldest Device Seen</span>
                                    <span class="text-white font-medium text-[0.78rem] font-mono">
                                        {new Date(stats.oldestDeviceSeenUtc).toLocaleString()}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                    <div class="border-t border-white/5 pt-4">
                        <div class="flex justify-between text-sm">
                            <span class="text-slate-400">{t('total_updates_processed')}</span>
                            <span class="text-sky-400 font-bold text-base">{stats.totalUpdates.toLocaleString()}</span>
                        </div>
                    </div>
                </Card>

                {/* Throughput Chart */}
                <Card padding="lg" className="lg:col-span-2 rounded-2xl shadow-xl flex flex-col">
                    <h3 class="text-lg font-bold text-white flex items-center gap-2 border-b border-white/5 pb-4 mb-4">
                        <i class="fas fa-chart-line text-slate-500"></i> {t('update_throughput')}
                        <span class="ml-auto text-[0.65rem] font-bold text-slate-500 uppercase tracking-widest bg-white/5 px-2 py-0.5 rounded">
                            {t('live_window')}
                        </span>
                    </h3>
                    <div class="flex-1 h-[250px]" ref={chartRef}></div>
                </Card>
            </div>
        </div>
    );
}
