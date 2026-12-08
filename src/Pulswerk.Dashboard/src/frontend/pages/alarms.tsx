import { useState, useEffect, useCallback } from 'preact/hooks';
import { apiGet, apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import { notify, confirmAction } from '../lib/notify';
import { PageLoader, ErrorState, EmptyState, Modal, Button } from '../components/ui';
import { t } from '../i18n';

interface AlarmItem {
    alarmId?: string;
    type: string;
    severity: string;
    originator: string;
    status: string;
    telemetryKey?: string;
    message?: string;
    ackComment?: string;
    bacnetAckKey?: string;
    time: string | number;
}

interface AlarmsResponse {
    alarms: AlarmItem[];
    countCritical: number;
    countMajor: number;
    countMinor: number;
    countWarning: number;
    countMaintenance: number;
    countAcked: number;
}

interface AlarmAckResponse {
    success?: boolean;
    bacnetAcked?: boolean;
    error?: string;
}

interface AckStatusMessage {
    type: 'sending' | 'success' | 'error';
    text: string;
}

const EMPTY_ALARMS_DATA: AlarmsResponse = {
    alarms: [],
    countCritical: 0,
    countMajor: 0,
    countMinor: 0,
    countWarning: 0,
    countMaintenance: 0,
    countAcked: 0,
};

export function AlarmsPage() {
    const { permissions } = useAuth();
    const [alarmsData, setAlarmsData] = useState<AlarmsResponse>(EMPTY_ALARMS_DATA);
    const [filter, setFilter] = useState<string>(''); // '' | 'CRITICAL' | 'MAJOR' | 'MINOR' | 'WARNING' | 'ACKED'
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Ack modal state
    const [ackAlarm, setAckAlarm] = useState<AlarmItem | null>(null);
    const [ackComment, setAckComment] = useState('');
    const [submittingAck, setSubmittingAck] = useState(false);
    const [ackStatusMsg, setAckStatusMsg] = useState<AckStatusMessage | null>(null);

    const fetchAlarms = useCallback(async () => {
        try {
            setError(null);
            const data = await apiGet<AlarmsResponse>('/plswk/api/alarms', {
                params: filter ? { severity: filter } : undefined,
            });
            setAlarmsData(data ?? EMPTY_ALARMS_DATA);
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to load alarms';
            console.error('Failed to load alarms:', err);
            setError(msg);
        } finally {
            setLoading(false);
        }
    }, [filter]);

    useEffect(() => {
        void fetchAlarms();
    }, [fetchAlarms]);

    const handleReset = async (alarm: AlarmItem) => {
        if (!alarm.alarmId) return;
        const confirmed = await confirmAction(
            'Are you sure you want to reset this alarm?',
            'Reset Alarm'
        );
        if (!confirmed) return;

        try {
            await apiPost('/plswk/api/alarm/reset', { alarmId: alarm.alarmId });
            notify.success('Alarm reset successfully.');
            void fetchAlarms();
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unknown error';
            notify.error('Failed to reset alarm: ' + msg);
        }
    };

    const closeAckModal = () => {
        if (submittingAck) return;
        setAckAlarm(null);
        setAckComment('');
        setAckStatusMsg(null);
    };

    const handleAcknowledge = async () => {
        if (!ackAlarm || !ackAlarm.alarmId) return;
        setSubmittingAck(true);
        setAckStatusMsg({ type: 'sending', text: 'Sending\u2026' });

        try {
            const result = await apiPost<AlarmAckResponse>('/plswk/api/alarm/acknowledge', {
                alarmId: ackAlarm.alarmId,
                comment: ackComment.trim(),
                bacnetAckKey: ackAlarm.bacnetAckKey,
            });

            const bacnetNote = result?.bacnetAcked
                ? ' · BACnet ACK sent'
                : (ackAlarm.bacnetAckKey ? ' · BACnet ACK skipped (context lost)' : '');

            const successText = 'Acknowledged' + bacnetNote;
            setAckStatusMsg({ type: 'success', text: successText });
            notify.success(successText);

            setTimeout(() => {
                setAckAlarm(null);
                setAckComment('');
                setAckStatusMsg(null);
                setSubmittingAck(false);
                void fetchAlarms();
            }, 1400);
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unknown error';
            setAckStatusMsg({ type: 'error', text: 'Failed: ' + msg });
            notify.error('Failed to acknowledge alarm: ' + msg);
            setSubmittingAck(false);
        }
    };

    if (loading) {
        return <PageLoader label={t('loading')} />;
    }

    if (error && alarmsData.alarms.length === 0) {
        return <ErrorState message={error} onRetry={() => void fetchAlarms()} />;
    }

    const { alarms, countCritical, countMajor, countMinor, countWarning, countAcked } = alarmsData;
    const totalCount = countCritical + countMajor + countMinor + countWarning;

    const canAck = permissions.canAckAlarm;
    const canWrite = permissions.canWriteValue;

    return (
        <div class="flex flex-col gap-6 w-full page-enter">
            {error && (
                <ErrorState compact message={error} onRetry={() => void fetchAlarms()} />
            )}

            {/* Tabbed severity chips */}
            <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1 mb-2 sm:flex-wrap" data-testid="alarm-filters">
                <button
                    type="button"
                    class={`filter-chip shrink-0 ${filter === '' ? 'active' : ''}`}
                    onClick={() => setFilter('')}
                >
                    All <span class="opacity-65 ml-1">{totalCount}</span>
                </button>
                <button
                    type="button"
                    class={`filter-chip chip-critical shrink-0 ${filter === 'CRITICAL' ? 'active' : ''}`}
                    onClick={() => setFilter('CRITICAL')}
                >
                    <i class="fas fa-skull-crossbones mr-1.5"></i> Critical <span class="opacity-65 ml-1">{countCritical}</span>
                </button>
                <button
                    type="button"
                    class={`filter-chip chip-major shrink-0 ${filter === 'MAJOR' ? 'active' : ''}`}
                    onClick={() => setFilter('MAJOR')}
                >
                    <i class="fas fa-exclamation-triangle mr-1.5"></i> Major <span class="opacity-65 ml-1">{countMajor}</span>
                </button>
                <button
                    type="button"
                    class={`filter-chip chip-minor shrink-0 ${filter === 'MINOR' ? 'active' : ''}`}
                    onClick={() => setFilter('MINOR')}
                >
                    <i class="fas fa-exclamation-circle mr-1.5"></i> Minor <span class="opacity-65 ml-1">{countMinor}</span>
                </button>
                <button
                    type="button"
                    class={`filter-chip chip-warning shrink-0 ${filter === 'WARNING' ? 'active' : ''}`}
                    onClick={() => setFilter('WARNING')}
                >
                    <i class="fas fa-bell mr-1.5"></i> Warning <span class="opacity-65 ml-1">{countWarning}</span>
                </button>
                {countAcked > 0 && (
                    <button
                        type="button"
                        class={`filter-chip chip-acked shrink-0 ${filter === 'ACKED' ? 'active' : ''}`}
                        onClick={() => setFilter('ACKED')}
                    >
                        <i class="fas fa-check-circle mr-1.5"></i> Acknowledged <span class="opacity-65 ml-1">{countAcked}</span>
                    </button>
                )}
            </div>

            {/* Alarm List */}
            <div class="flex flex-col gap-4" data-testid="alarm-list">
                {alarms.length === 0 ? (
                    <div class="glass rounded-2xl">
                        <EmptyState
                            icon="fa-bell-slash"
                            title="No active alarms detected."
                        />
                    </div>
                ) : (
                    alarms.map((alarm) => {
                        const isAcked = alarm.status.startsWith('ACTIVE_ACK') || alarm.status.startsWith('ACK');

                        return (
                            <div
                                key={alarm.alarmId ?? `${alarm.originator}-${alarm.time}`}
                                class={`glass p-4 sm:p-5 rounded-2xl border border-slate-700 flex flex-col md:grid md:grid-cols-[auto_1fr_auto] items-start md:items-center gap-4 md:gap-6 transition-all duration-200 hover:bg-white/[0.02] ${
                                    isAcked ? 'opacity-70' : ''
                                }`}
                            >
                                <div class={`hidden md:block w-1.5 h-10 rounded ${
                                    alarm.severity === 'CRITICAL' ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]' :
                                    alarm.severity === 'MAJOR' ? 'bg-amber-500' :
                                    alarm.severity === 'MINOR' ? 'bg-sky-400' : 'bg-slate-400'
                                }`}></div>

                                <div class="flex flex-col gap-1 min-w-0 w-full">
                                    <div class="font-bold text-base text-slate-50 flex items-center gap-2 flex-wrap">
                                        <div class={`md:hidden w-2 h-2 rounded-full ${
                                            alarm.severity === 'CRITICAL' ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.7)]' :
                                            alarm.severity === 'MAJOR' ? 'bg-amber-500' :
                                            alarm.severity === 'MINOR' ? 'bg-sky-400' : 'bg-slate-400'
                                        }`}></div>
                                        <span>{alarm.type}</span>
                                        {isAcked && (
                                            <span class="text-[0.7rem] text-emerald-400 font-semibold inline-flex items-center gap-1">
                                                <i class="fas fa-check-circle"></i> Acknowledged
                                            </span>
                                        )}
                                    </div>
                                    <div class="text-xs text-slate-400 flex gap-x-4 gap-y-1 flex-wrap">
                                        <span><i class="fas fa-tag mr-1 text-slate-500"></i> {alarm.severity}</span>
                                        <span><i class="fas fa-map-marker-alt mr-1 text-slate-500"></i> {alarm.originator}</span>
                                        <span><i class="fas fa-info-circle mr-1 text-slate-500"></i> {alarm.status}</span>
                                        {alarm.telemetryKey && (
                                            <span><i class="fas fa-key mr-1 text-slate-500"></i> {alarm.telemetryKey}</span>
                                        )}
                                    </div>
                                    {alarm.message && (
                                        <div class="mt-2 text-sm text-slate-200 leading-relaxed max-w-4xl break-words">{alarm.message}</div>
                                    )}
                                    {alarm.ackComment && (
                                        <div class="mt-2 text-xs text-slate-400 italic flex items-start gap-1.5">
                                            <i class="fas fa-comment-alt mt-0.5 text-sky-400 shrink-0"></i>
                                            <span>{alarm.ackComment}</span>
                                        </div>
                                    )}
                                </div>

                                <div class="w-full md:w-auto text-sm text-slate-400 text-left md:text-right shrink-0 pt-2 md:pt-0 border-t border-white/5 md:border-t-0 flex flex-row md:flex-col justify-between md:justify-start items-center md:items-end gap-2">
                                    <div class="font-mono text-xs">{new Date(alarm.time).toLocaleString()}</div>
                                    <div class="mt-0 md:mt-3 flex items-center justify-end gap-2">
                                        {!isAcked && alarm.alarmId && (
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                icon="fa-check"
                                                className={`min-h-[44px] md:min-h-0 !bg-transparent !border-emerald-500 hover:!bg-emerald-500/10 !text-emerald-500 ${canAck ? '' : 'hidden'}`}
                                                onClick={() => setAckAlarm(alarm)}
                                            >
                                                Acknowledge
                                            </Button>
                                        )}

                                        {alarm.telemetryKey && (
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                icon="fa-list"
                                                className="min-h-[44px] md:min-h-0 !bg-transparent !border-slate-600 !text-slate-400 hover:!text-slate-300 hover:!bg-slate-700/50"
                                                onClick={() => (window as unknown as { openProperties?: (key: string) => void }).openProperties?.(alarm.telemetryKey!)}
                                            >
                                                Properties
                                            </Button>
                                        )}

                                        {alarm.alarmId && (
                                            <Button
                                                variant="danger"
                                                size="sm"
                                                icon="fa-redo"
                                                className={`min-h-[44px] md:min-h-0 !bg-transparent !border-slate-600 !text-slate-400 hover:!text-red-400 hover:!border-red-400/30 hover:!bg-red-500/5 ${canWrite ? '' : 'hidden'}`}
                                                onClick={() => void handleReset(alarm)}
                                            >
                                                Reset
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Acknowledge Dialog Modal */}
            <Modal
                open={ackAlarm !== null}
                onClose={closeAckModal}
                title="Acknowledge Alarm"
                subtitle={ackAlarm?.type || ackAlarm?.alarmId}
                size="md"
                mobileSheet
                dataTestId="ack-modal"
                footer={
                    <>
                        <Button
                            variant="secondary"
                            onClick={closeAckModal}
                            disabled={submittingAck}
                            className="min-h-[44px]"
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            icon="fa-check"
                            loading={submittingAck}
                            onClick={() => void handleAcknowledge()}
                            className="min-h-[44px] !bg-emerald-500 hover:!bg-emerald-600 !text-white !border-emerald-500/30"
                        >
                            Confirm
                        </Button>
                    </>
                }
            >
                {ackAlarm && (
                    <div class="flex flex-col gap-4">
                        <div>
                            <label class="text-xs text-slate-400 block mb-1.5 font-bold uppercase tracking-wider">
                                Comment <span class="opacity-50">(optional)</span>
                            </label>
                            <textarea
                                rows={3}
                                placeholder="Describe what action was taken\u2026"
                                value={ackComment}
                                onInput={(e) => setAckComment(e.currentTarget.value)}
                                disabled={submittingAck}
                                class="w-full bg-slate-900/60 border border-slate-700 rounded-lg text-slate-50 px-3 py-2.5 font-sans text-sm resize-y outline-none focus:border-sky-400 transition-colors"
                            ></textarea>
                        </div>

                        {ackAlarm.bacnetAckKey ? (
                            <p class="text-[0.72rem] text-emerald-400 leading-relaxed font-semibold bg-emerald-400/5 p-2.5 rounded-lg border border-emerald-500/10">
                                <i class="fas fa-plug mr-1.5"></i> A BACnet <code class="bg-emerald-400/15 px-1.5 py-0.5 rounded text-[0.68rem] font-bold">AlarmAcknowledgement</code> will be sent to the originating controller.
                            </p>
                        ) : (
                            <p class="text-[0.72rem] text-slate-400 opacity-70 leading-relaxed bg-white/5 p-2.5 rounded-lg border border-white/5">
                                <i class="fas fa-info-circle mr-1.5"></i> This alarm has no active BACnet context. The acknowledgment will be recorded locally only.
                            </p>
                        )}

                        {ackStatusMsg && (
                            <div class={`text-xs p-2.5 rounded-lg font-bold flex items-center gap-2 ${
                                ackStatusMsg.type === 'sending' ? 'bg-sky-400/5 text-sky-400 border border-sky-400/10' :
                                ackStatusMsg.type === 'success' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                                'bg-red-500/10 text-red-400 border border-red-500/20'
                            }`}>
                                {ackStatusMsg.type === 'sending' ? <i class="fas fa-spinner fa-spin"></i> :
                                 ackStatusMsg.type === 'success' ? <i class="fas fa-check-circle"></i> : <i class="fas fa-exclamation-circle"></i>}
                                {ackStatusMsg.text}
                            </div>
                        )}
                    </div>
                )}
            </Modal>
        </div>
    );
}
