import { Button, EmptyState } from '../../components/ui';
import type { DeviceConfig } from './types';

export interface DeviceListProps {
    baseDevices: DeviceConfig[];
    overrideDevices: DeviceConfig[];
    onEdit: (device: DeviceConfig) => void;
    onDelete: (id: string) => void;
    readOnly?: boolean;
}

export function DeviceList({
    baseDevices,
    overrideDevices,
    onEdit,
    onDelete,
    readOnly = false,
}: DeviceListProps) {
    const renderList = (items: DeviceConfig[], isReadOnly: boolean) => (
        <div class="flex flex-col gap-2">
            {items.map((d) => (
                <div
                    key={d.id}
                    class="p-4 bg-slate-800/50 border border-slate-700 rounded-lg flex justify-between items-center hover:border-slate-500 transition-colors"
                >
                    <div>
                        <div class="font-bold text-slate-100">
                            {d.name}{' '}
                            <span class="text-xs ml-2 text-slate-400 font-normal opacity-60">
                                ID: {d.id}
                            </span>
                        </div>
                        <div class="text-xs text-slate-400 mt-1 flex items-center gap-3">
                            <span class="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20 uppercase tracking-wider">
                                {d.deviceType}
                            </span>
                            {d.connectionId && <span>Conn: {d.connectionId}</span>}
                            {isReadOnly && (
                                <span class="text-emerald-500/70">
                                    <i class="fas fa-lock mr-1" aria-hidden="true"></i>
                                    Read-only
                                </span>
                            )}
                        </div>
                    </div>
                    {!isReadOnly && !readOnly && (
                        <div class="flex gap-2">
                            <Button
                                variant="icon"
                                size="sm"
                                icon="fa-pen"
                                aria-label={`Edit ${d.name}`}
                                onClick={() => onEdit(d)}
                            />
                            <Button
                                variant="danger"
                                size="sm"
                                icon="fa-trash"
                                aria-label={`Delete ${d.name}`}
                                onClick={() => onDelete(d.id)}
                                className="w-8 h-8 !p-0"
                            />
                        </div>
                    )}
                </div>
            ))}
        </div>
    );

    return (
        <div class="flex flex-col gap-4">
            <h3 class="text-sm font-bold text-slate-400 uppercase tracking-widest mt-4">
                Configured (Editable)
            </h3>
            {overrideDevices.length === 0 ? (
                <EmptyState
                    compact
                    icon="fa-microchip"
                    title="No custom devices"
                    description="Add a device to extend or override the base configuration."
                />
            ) : (
                renderList(overrideDevices, false)
            )}

            <h3 class="text-sm font-bold text-slate-400 uppercase tracking-widest mt-6">
                From pulswerk.json (Read-only)
            </h3>
            {baseDevices.length === 0 ? (
                <div class="text-slate-500 text-sm italic">No base devices configured.</div>
            ) : (
                renderList(baseDevices, true)
            )}
        </div>
    );
}
