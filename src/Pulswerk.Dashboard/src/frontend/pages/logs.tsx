import { useState, useEffect, useRef } from 'preact/hooks';
import { apiGet } from '../lib/api';
import { usePolling } from '../hooks/usePolling';
import { PageLoader, ErrorState, EmptyState, Button } from '../components/ui';
import { t } from '../i18n';

interface LogEntry {
    timestamp?: string;
    severity?: string;
    source?: string;
    message?: string;
}

export function LogsPage() {
    const [level, setLevel] = useState<string>(() => localStorage.getItem('logLevelPref') || 'all');
    const [autoRefresh, setAutoRefresh] = useState(true);

    const logContainerRef = useRef<HTMLDivElement>(null);

    const { data, loading, error, refresh } = usePolling<LogEntry[]>(
        async (signal) => {
            const entries = await apiGet<LogEntry[]>('/plswk/api/logs', {
                params: { count: 500, level },
                signal,
            });
            return Array.isArray(entries) ? entries : [];
        },
        autoRefresh ? 4000 : 0,
        { enabled: true, immediate: true, deps: [level] }
    );

    const logs = data ?? [];

    // Scroll to bottom on logs load
    useEffect(() => {
        if (logContainerRef.current) {
            logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
        }
    }, [logs.length]);

    const handleLevelChange = (newLevel: string) => {
        setLevel(newLevel);
        localStorage.setItem('logLevelPref', newLevel);
    };

    if (loading && data === null) {
        return <PageLoader label={t('loading')} />;
    }

    if (error && data === null) {
        return <ErrorState message={error} onRetry={() => void refresh()} />;
    }

    return (
        <div class="flex flex-col gap-5 h-[calc(100vh-110px)] w-full page-enter">
            {error && (
                <ErrorState compact message={error} onRetry={() => void refresh()} />
            )}

            {/* Toolbar */}
            <div class="flex justify-between items-center bg-slate-800/40 backdrop-blur-md border border-white/5 rounded-xl px-5 py-3 shrink-0">
                <div class="flex gap-2 items-center">
                    <div class="w-3 h-3 rounded-full bg-red-500 animate-pulse"></div>
                    <div class="w-3 h-3 rounded-full bg-amber-500 animate-pulse"></div>
                    <div class="w-3 h-3 rounded-full bg-emerald-500 animate-pulse"></div>

                    <select
                        id="logLevelSelect"
                        value={level}
                        onChange={(e) => handleLevelChange(e.currentTarget.value)}
                        class="ml-4 bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs font-semibold text-slate-300 focus:outline-none focus:border-sky-500 cursor-pointer"
                    >
                        <option value="all">All Levels</option>
                        <option value="info">Info & Above</option>
                        <option value="warning">Warning & Error</option>
                        <option value="error">Error Only</option>
                    </select>
                </div>

                <div class="flex items-center gap-4 text-slate-400 text-xs select-none">
                    <label class="flex items-center gap-1.5 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={autoRefresh}
                            onChange={(e) => setAutoRefresh(e.currentTarget.checked)}
                            class="accent-sky-400"
                        />
                        Auto-Refresh
                    </label>
                    <span class="text-slate-600">|</span>
                    <span>Showing last {logs.length} entries</span>
                    <span class="text-slate-600">|</span>
                    <Button
                        variant="ghost"
                        size="sm"
                        icon="fa-sync-alt"
                        onClick={() => void refresh()}
                        className="!text-sky-400 hover:!text-sky-300 !px-2 !py-1"
                    >
                        {t('btn_refresh')}
                    </Button>
                </div>
            </div>

            {/* Terminal output */}
            <div
                ref={logContainerRef}
                class="flex-1 glass rounded-2xl border border-slate-700/60 p-5 font-mono text-[0.78rem] overflow-y-auto flex flex-col gap-1.5 shadow-2xl custom-scrollbar bg-[#020617]"
                data-testid="log-container"
            >
                {logs.length === 0 ? (
                    <div class="h-full flex items-center justify-center">
                        <EmptyState
                            icon="fa-terminal"
                            title={`No log records found for severity "${level}"`}
                            compact
                        />
                    </div>
                ) : (
                    logs.map((log, idx) => {
                        const sev = log.severity || 'info';
                        const isInfo = sev === 'info';
                        const isWarn = sev === 'warning' || sev === 'warn';
                        const isErr = sev === 'error' || sev === 'crit' || sev === 'fatal';

                        const sevColor = isInfo
                            ? 'text-emerald-500'
                            : isWarn
                              ? 'text-amber-500'
                              : isErr
                                ? 'text-red-500'
                                : 'text-slate-400';

                        const displayTime = log.timestamp
                            ? new Date(log.timestamp).toLocaleString()
                            : log.timestamp;

                        return (
                            <div
                                key={idx}
                                class="flex gap-4 leading-relaxed whitespace-pre-wrap break-all log-entry hover:bg-white/[0.02] py-0.5 rounded px-1"
                                data-level={sev}
                            >
                                <span class="text-slate-500 shrink-0 w-[180px] select-none">[{displayTime}]</span>
                                <span class={`shrink-0 w-[60px] font-extrabold uppercase ${sevColor} select-none`}>{sev}</span>
                                <span class="text-sky-400 shrink-0 w-[120px] truncate select-none">[{log.source || 'system'}]</span>
                                <span class="text-slate-200">{log.message}</span>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}
