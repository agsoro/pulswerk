import { t } from '../../i18n';
import type { LogEntry } from './types';

export interface DecisionLogTableProps {
    logs: LogEntry[] | undefined;
}

export function DecisionLogTable({ logs }: DecisionLogTableProps) {
    return (
        <div class="bg-slate-900/60 backdrop-blur-md border border-slate-800/80 rounded-3xl p-6 shadow-xl space-y-4">
            <div class="flex items-center justify-between">
                <h2 class="text-sm uppercase tracking-widest font-black text-slate-300 flex items-center gap-2">
                    <i class="fas fa-history text-cyan-400"></i>
                    {t('ems_intervention_logs')}
                </h2>
            </div>

            {!logs || logs.length === 0 ? (
                <div class="py-8 text-center text-slate-500 text-xs">{t('ems_no_intervention')}</div>
            ) : (
                <div class="overflow-x-auto">
                    <table class="w-full text-left text-xs text-slate-300">
                        <thead class="text-[0.65rem] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                            <tr>
                                <th class="py-2.5 px-3">Timestamp</th>
                                <th class="py-2.5 px-3">Decision / Event</th>
                                <th class="py-2.5 px-3 text-right">State</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-800/60 font-mono text-[0.7rem]">
                            {logs
                                .slice()
                                .reverse()
                                .map((log, idx) => (
                                    <tr key={idx} class="hover:bg-slate-800/30 transition-colors">
                                        <td class="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                                            {log.timestamp}
                                        </td>
                                        <td class="py-2.5 px-3 font-sans text-slate-200">{log.message}</td>
                                        <td class="py-2.5 px-3 text-right whitespace-nowrap">
                                            <span
                                                class={`px-2 py-0.5 rounded text-[0.65rem] font-bold ${
                                                    log.state.includes('Surplus')
                                                        ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30'
                                                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                                                }`}
                                            >
                                                {log.state}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
