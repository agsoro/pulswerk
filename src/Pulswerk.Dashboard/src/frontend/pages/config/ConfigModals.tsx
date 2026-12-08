import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { apiPost } from '../../lib';
import { Button, EmptyState, ErrorState, Modal } from '../../components/ui';
import type { NetworkScanResult, ScanResultHost } from './types';

// ── Editor modal ──────────────────────────────────────────────────────────────

export interface EditorModalProps {
    title: string;
    isOpen: boolean;
    onClose: () => void;
    onSave: () => void;
    children: ComponentChildren;
}

export function EditorModal({
    title,
    isOpen,
    onClose,
    onSave,
    children,
}: EditorModalProps) {
    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            title={title}
            size="lg"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button variant="primary" onClick={onSave}>
                        Save Changes
                    </Button>
                </>
            }
        >
            {children}
        </Modal>
    );
}

// ── Network scan modal ──────────────────────────────────────────────────────

export interface ScanModalProps {
    isOpen: boolean;
    onClose: () => void;
    onAddConnections: (hosts: ScanResultHost[]) => void;
}

export function ScanModal({ isOpen, onClose, onAddConnections }: ScanModalProps) {
    const [range, setRange] = useState('192.168.1.0/24');
    const [scanning, setScanning] = useState(false);
    const [result, setResult] = useState<NetworkScanResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const runScan = async () => {
        if (!range.trim()) return;
        setScanning(true);
        setError(null);
        setResult(null);
        setSelected(new Set());
        try {
            const data = await apiPost<NetworkScanResult>('/plswk/api/scan-network', {
                range,
            });
            setResult(data);
            setSelected(new Set(data.hosts.map((h) => h.ip)));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Scan failed');
        } finally {
            setScanning(false);
        }
    };

    const toggleHost = (ip: string) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(ip)) next.delete(ip);
            else next.add(ip);
            return next;
        });
    };

    const handleAdd = () => {
        const chosen = (result?.hosts || []).filter((h) => selected.has(h.ip));
        if (chosen.length === 0) return;
        onAddConnections(chosen);
        onClose();
        setResult(null);
        setSelected(new Set());
    };

    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            title="Discover Devices on Network"
            subtitle="Probe Modbus, BACnet, KNX, and OCPP ports across a subnet"
            size="xl"
            footer={
                <div class="flex items-center justify-between w-full gap-3">
                    <span class="text-xs text-slate-400">
                        {selected.size > 0
                            ? `${selected.size} host${selected.size !== 1 ? 's' : ''} selected`
                            : ''}
                    </span>
                    <div class="flex items-center gap-3">
                        <Button variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            icon="fa-plus"
                            onClick={handleAdd}
                            disabled={selected.size === 0}
                        >
                            Add {selected.size > 0 ? `(${selected.size})` : ''}
                        </Button>
                    </div>
                </div>
            }
        >
            <div class="flex flex-col gap-5">
                {/* Range input */}
                <div class="flex flex-col gap-2">
                    <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                        IP Range / CIDR
                    </label>
                    <div class="flex gap-2">
                        <input
                            type="text"
                            class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm font-mono focus:border-sky-400 focus:outline-none"
                            value={range}
                            onInput={(e) => setRange((e.target as HTMLInputElement).value)}
                            placeholder="192.168.1.0/24 or 192.168.1.1-254"
                        />
                        <Button
                            variant="primary"
                            icon="fa-broadcast-tower"
                            loading={scanning}
                            disabled={!range.trim()}
                            onClick={() => void runScan()}
                        >
                            {scanning ? 'Scanning…' : 'Scan'}
                        </Button>
                    </div>
                    <p class="text-[11px] text-slate-500">
                        Accepted: CIDR (<code>192.168.1.0/24</code>), last-octet range (
                        <code>192.168.1.1-254</code>), explicit range (
                        <code>10.0.0.1-10.0.0.20</code>), or a single host. Probes ports: Modbus
                        502 · BACnet 47808 · KNX 3671 · OCPP 9000.
                    </p>
                </div>

                {error && <ErrorState compact message={error} onRetry={() => void runScan()} />}

                {result && (
                    <div class="flex flex-col gap-3">
                        <div class="flex items-center justify-between text-xs text-slate-400">
                            <span>
                                Scanned <strong class="text-slate-200">{result.hostsScanned}</strong>{' '}
                                addresses in {result.durationMs} ms
                            </span>
                            <span class={result.hostsFound > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                                <i class="fas fa-check-circle mr-1" aria-hidden="true"></i>
                                {result.hostsFound} host{result.hostsFound !== 1 ? 's' : ''} found
                            </span>
                        </div>

                        {result.hosts.length === 0 ? (
                            <EmptyState
                                compact
                                icon="fa-search"
                                title="No devices found"
                                description="No devices responded on known protocol ports in this range."
                            />
                        ) : (
                            <div class="flex flex-col gap-2">
                                {result.hosts.map((h) => {
                                    const isSel = selected.has(h.ip);
                                    return (
                                        <label
                                            key={h.ip}
                                            class={`p-3 rounded-lg border flex items-center gap-3 cursor-pointer transition-colors ${
                                                isSel
                                                    ? 'bg-sky-500/10 border-sky-500/40'
                                                    : 'bg-slate-900/40 border-slate-700 hover:border-slate-500'
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={isSel}
                                                onChange={() => toggleHost(h.ip)}
                                                class="w-4 h-4 accent-sky-500"
                                            />
                                            <div class="flex-1">
                                                <div class="font-mono text-sm text-slate-100">
                                                    {h.ip}
                                                </div>
                                                <div class="flex flex-wrap gap-1.5 mt-1">
                                                    {h.protocols.map((p) => (
                                                        <span
                                                            key={`${p.type}-${p.port}`}
                                                            class="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-300 border border-slate-600 uppercase tracking-wider"
                                                        >
                                                            {p.label} :{p.port}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
