import { useState, useEffect, useCallback } from 'preact/hooks';
import { z } from 'zod';
import { apiGet, apiPost, confirmAction, notify, useAuth } from '../../lib';
import { Button, EmptyState, ErrorState, PageLoader } from '../../components/ui';
import {
    DEFAULT_MODULES,
    TelemetryKeySchema,
    type ConfigState,
    type ConnectionConfig,
    type ConnectionTypeMeta,
    type DeviceConfig,
    type DeviceTypeMeta,
    type ModulesConfig,
    type ScanResultHost,
    type TelemetryConfig,
    type TelemetryKey,
} from './types';
import { ModulesPanel } from './ModulesPanel';
import { FieldRenderer } from './FieldRenderer';
import { FormulaEditor } from './FormulaEditor';
import { DeviceList } from './DeviceList';
import { EditorModal, ScanModal } from './ConfigModals';

export function ConfigPage() {
    const { permissions, loading: authLoading } = useAuth();
    const canEdit = authLoading ? true : permissions.canEditConfig;

    const [config, setConfig] = useState<ConfigState | null>(null);
    const [availableKeys, setAvailableKeys] = useState<TelemetryKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [modules, setModules] = useState<Required<ModulesConfig>>({ ...DEFAULT_MODULES });

    // Editor state
    const [editingDevice, setEditingDevice] = useState<DeviceConfig | null>(null);
    const [originalDeviceId, setOriginalDeviceId] = useState<string | null>(null);
    const [editingConnection, setEditingConnection] = useState<ConnectionConfig | null>(null);
    const [originalConnectionId, setOriginalConnectionId] = useState<string | null>(null);
    const [scanOpen, setScanOpen] = useState(false);
    const [connectionTypes, setConnectionTypes] = useState<ConnectionTypeMeta[]>([]);
    const [deviceTypes, setDeviceTypes] = useState<DeviceTypeMeta[]>([]);

    const loadConfig = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const data = await apiGet<ConfigState>('/plswk/api/config');
            const normalized: ConfigState = {
                base: {
                    ...data.base,
                    devices: data.base?.devices ?? [],
                    connections: data.base?.connections ?? [],
                },
                override: {
                    ...data.override,
                    devices: data.override?.devices ?? [],
                    connections: data.override?.connections ?? [],
                },
            };
            setConfig(normalized);

            // Derive effective module state: base defaults -> override patch
            const baseModules: Required<ModulesConfig> = {
                ...DEFAULT_MODULES,
                ...(normalized.base.modules ?? {}),
            };
            const effective: Required<ModulesConfig> = {
                ...baseModules,
                ...(normalized.override.modules ?? {}),
            };
            setModules(effective);

            const [keysResult, ctResult, dtResult] = await Promise.allSettled([
                apiGet<unknown>('/plswk/api/telemetry-keys'),
                apiGet<ConnectionTypeMeta[]>('/plswk/api/connection-types'),
                apiGet<DeviceTypeMeta[]>('/plswk/api/device-types'),
            ]);

            if (keysResult.status === 'fulfilled') {
                const parsedKeys = z.array(TelemetryKeySchema).parse(keysResult.value);
                setAvailableKeys(parsedKeys);
            }
            if (ctResult.status === 'fulfilled' && Array.isArray(ctResult.value)) {
                setConnectionTypes(ctResult.value);
            }
            if (dtResult.status === 'fulfilled' && Array.isArray(dtResult.value)) {
                setDeviceTypes(dtResult.value);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to load configuration.';
            console.error('Failed to load config or invalid API shape:', err);
            setLoadError(message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadConfig();
    }, [loadConfig]);

    const getAvailablePaths = () => {
        if (!config) return [];
        const paths = new Set<string>();
        const collect = (devices: DeviceConfig[]) => {
            devices.forEach((d) => {
                if (d.path) paths.add(d.path.join('/'));
                if (d.telemetries) {
                    d.telemetries.forEach((tel) => {
                        if (tel.path) paths.add(tel.path.join('/'));
                    });
                }
            });
        };
        collect(config.base.devices || []);
        collect(config.override.devices || []);
        return Array.from(paths).sort();
    };

    const saveConfig = async () => {
        if (!config || !canEdit) return;
        setSaving(true);
        try {
            const payload = { ...config.override, modules };
            await apiPost('/plswk/api/config/override', payload);
            try {
                localStorage.setItem('pw_modules_updated', Date.now().toString());
            } catch {
                // Ignore storage quota / privacy mode errors
            }
            notify.success('Configuration saved. Applying module changes…');
            setTimeout(() => {
                window.location.reload();
            }, 800);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to save configuration.';
            notify.error(message);
        } finally {
            setSaving(false);
        }
    };

    const handleModuleToggle = (key: keyof ModulesConfig, enabled: boolean) => {
        if (!canEdit) return;
        setModules((prev) => ({ ...prev, [key]: enabled }));
    };

    const updateEditingTelemetry = (
        index: number,
        updater: (prev: TelemetryConfig) => TelemetryConfig
    ) => {
        setEditingDevice((prev) => {
            if (!prev) return prev;
            const telemetries = (prev.telemetries || []).map((item, idx) =>
                idx === index ? updater(item) : item
            );
            return { ...prev, telemetries };
        });
    };

    const handleSaveDevice = () => {
        const trimmedId = editingDevice?.id?.trim() ?? '';
        const trimmedName = editingDevice?.name?.trim() ?? '';
        if (!editingDevice || !trimmedId || !trimmedName) {
            notify.error('ID and Name are required.');
            return;
        }

        const savedDevice: DeviceConfig = {
            ...editingDevice,
            id: trimmedId,
            name: trimmedName,
        };

        const currentDevices = config?.override.devices || [];
        const isDuplicateId =
            (originalDeviceId === null || trimmedId !== originalDeviceId) &&
            currentDevices.some((d) => d.id === trimmedId);
        if (isDuplicateId) {
            notify.error(`A device with ID "${trimmedId}" already exists.`);
            return;
        }

        setConfig((prev) => {
            if (!prev) return prev;
            const list = prev.override.devices || [];
            const lookupId = originalDeviceId ?? trimmedId;
            const idx = list.findIndex((d) => d.id === lookupId);
            const nextDevices =
                idx >= 0
                    ? list.map((d, i) => (i === idx ? savedDevice : d))
                    : [...list, savedDevice];
            return {
                ...prev,
                override: { ...prev.override, devices: nextDevices },
            };
        });
        setEditingDevice(null);
        setOriginalDeviceId(null);
    };

    const handleDeleteDevice = async (id: string) => {
        if (!canEdit) return;
        const confirmed = await confirmAction(`Delete custom device ${id}?`, 'Delete Device');
        if (!confirmed) return;
        setConfig((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                override: {
                    ...prev.override,
                    devices: (prev.override.devices || []).filter((d) => d.id !== id),
                },
            };
        });
    };

    const handleSaveConnection = () => {
        const trimmedId = editingConnection?.id?.trim() ?? '';
        if (!editingConnection || !trimmedId || !editingConnection.type) {
            notify.error('ID and Type are required.');
            return;
        }

        const savedConnection: ConnectionConfig = {
            ...editingConnection,
            id: trimmedId,
        };

        const currentConns = config?.override.connections || [];
        const isDuplicateId =
            (originalConnectionId === null || trimmedId !== originalConnectionId) &&
            currentConns.some((c) => c.id === trimmedId);
        if (isDuplicateId) {
            notify.error(`A connection with ID "${trimmedId}" already exists.`);
            return;
        }

        setConfig((prev) => {
            if (!prev) return prev;
            const list = prev.override.connections || [];
            const lookupId = originalConnectionId ?? trimmedId;
            const idx = list.findIndex((c) => c.id === lookupId);
            const nextConns =
                idx >= 0
                    ? list.map((c, i) => (i === idx ? savedConnection : c))
                    : [...list, savedConnection];
            return {
                ...prev,
                override: { ...prev.override, connections: nextConns },
            };
        });
        setEditingConnection(null);
        setOriginalConnectionId(null);
    };

    const handleDeleteConnection = async (id: string) => {
        if (!canEdit) return;
        const confirmed = await confirmAction(
            `Delete custom connection ${id}?`,
            'Delete Connection'
        );
        if (!confirmed) return;
        setConfig((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                override: {
                    ...prev.override,
                    connections: (prev.override.connections || []).filter((c) => c.id !== id),
                },
            };
        });
    };

    const handleAddScannedHosts = (hosts: ScanResultHost[]) => {
        setConfig((prev) => {
            if (!prev) return prev;
            const existingConns = [...(prev.override.connections || [])];
            const existingIds = new Set(existingConns.map((c) => c.id));
            const baseIds = new Set((prev.base.connections || []).map((c) => c.id));

            for (const host of hosts) {
                const proto = host.protocols[0];
                if (!proto) continue;
                const baseId = `scan-${proto.type}-${host.ip.replace(/\./g, '-')}`;
                let id = baseId;
                let n = 2;
                while (existingIds.has(id) || baseIds.has(id)) {
                    id = `${baseId}-${n++}`;
                }
                existingIds.add(id);

                const meta = connectionTypes.find((ct) => ct.type === proto.type);
                const conn: ConnectionConfig = {
                    id,
                    type: proto.type,
                    name: `${meta?.label || proto.type} ${host.ip}`,
                };
                if (proto.type === 'bacnet-ip' || proto.type === 'ocpp-ws') {
                    conn.localAddress = '0.0.0.0';
                    conn.localPort = proto.port;
                } else {
                    conn.address = host.ip;
                    conn.port = proto.port;
                }
                existingConns.push(conn);
            }
            return {
                ...prev,
                override: { ...prev.override, connections: existingConns },
            };
        });
        notify.success(
            `Added ${hosts.length} connection${hosts.length !== 1 ? 's' : ''} from scan. Review and save.`
        );
    };

    if (loading) {
        return <PageLoader label="Loading configuration..." />;
    }

    if (loadError || !config) {
        return (
            <div class="p-6 max-w-6xl mx-auto">
                <ErrorState
                    message={loadError || 'Failed to load configuration.'}
                    onRetry={() => void loadConfig()}
                />
            </div>
        );
    }

    const renderConnectionList = (items: ConnectionConfig[], isReadOnly: boolean) => (
        <div class="flex flex-col gap-2">
            {items.map((c) => (
                <div
                    key={c.id}
                    class="p-4 bg-slate-800/50 border border-slate-700 rounded-lg flex justify-between items-center hover:border-slate-500 transition-colors"
                >
                    <div>
                        <div class="font-bold text-slate-100">
                            {c.name || c.id}{' '}
                            <span class="text-xs ml-2 text-slate-400 font-normal opacity-60">
                                ID: {c.id}
                            </span>
                        </div>
                        <div class="text-xs text-slate-400 mt-1 flex items-center gap-3">
                            <span class="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 uppercase tracking-wider">
                                {c.type}
                            </span>
                            {c.address && (
                                <span>
                                    {c.address}:{c.port}
                                </span>
                            )}
                            {isReadOnly && (
                                <span class="text-emerald-500/70">
                                    <i class="fas fa-lock mr-1" aria-hidden="true"></i>
                                    Read-only
                                </span>
                            )}
                        </div>
                    </div>
                    {!isReadOnly && canEdit && (
                        <div class="flex gap-2">
                            <Button
                                variant="icon"
                                size="sm"
                                icon="fa-pen"
                                aria-label={`Edit ${c.name || c.id}`}
                                onClick={() => {
                                    setOriginalConnectionId(c.id);
                                    setEditingConnection({ ...c });
                                }}
                            />
                            <Button
                                variant="danger"
                                size="sm"
                                icon="fa-trash"
                                aria-label={`Delete ${c.name || c.id}`}
                                onClick={() => void handleDeleteConnection(c.id)}
                                className="w-8 h-8 !p-0"
                            />
                        </div>
                    )}
                </div>
            ))}
        </div>
    );

    return (
        <div class="p-6 max-w-6xl mx-auto flex flex-col gap-6">
            <datalist id="available-paths">
                {getAvailablePaths().map((p) => (
                    <option key={p} value={p} />
                ))}
            </datalist>

            <div class="flex justify-between items-center gap-4">
                <div>
                    <h1 class="text-2xl font-bold text-white">System Configuration</h1>
                    <p class="text-slate-400 text-sm mt-1">
                        Manage interactive configurations (saved to override JSON).
                    </p>
                </div>
                {canEdit && (
                    <Button
                        variant="primary"
                        icon="fa-save"
                        loading={saving}
                        onClick={() => void saveConfig()}
                        className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400/30 shadow-emerald-500/20"
                    >
                        {saving ? 'Saving...' : 'Save & Apply'}
                    </Button>
                )}
            </div>

            {!canEdit && (
                <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-2">
                    <i class="fas fa-lock" aria-hidden="true"></i>
                    <span>You have read-only access to system configuration.</span>
                </div>
            )}

            <ModulesPanel modules={modules} onChange={handleModuleToggle} readOnly={!canEdit} />

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div class="bg-slate-800/80 border border-slate-700 rounded-xl p-6 shadow-xl backdrop-blur-sm">
                    <div class="flex justify-between items-center mb-6 border-b border-slate-700 pb-4">
                        <h2 class="text-xl font-bold text-slate-100">
                            <i class="fas fa-network-wired mr-2 text-amber-400" aria-hidden="true"></i>
                            Connections
                        </h2>
                        {canEdit && (
                            <div class="flex gap-2">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    icon="fa-satellite-dish"
                                    onClick={() => setScanOpen(true)}
                                    className="bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border-sky-500/20"
                                >
                                    Discover Devices
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    icon="fa-plus"
                                    onClick={() => {
                                        setOriginalConnectionId(null);
                                        setEditingConnection({
                                            id: '',
                                            type: 'modbus-tcp',
                                            address: '',
                                        });
                                    }}
                                    className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/20"
                                >
                                    Add
                                </Button>
                            </div>
                        )}
                    </div>

                    <h3 class="text-sm font-bold text-slate-400 uppercase tracking-widest mt-4">
                        Configured (Editable)
                    </h3>
                    {(config.override.connections?.length || 0) === 0 ? (
                        <EmptyState
                            compact
                            icon="fa-network-wired"
                            title="No custom connections"
                            description="Add a connection manually or scan the network to discover devices."
                        />
                    ) : (
                        renderConnectionList(config.override.connections || [], false)
                    )}

                    <h3 class="text-sm font-bold text-slate-400 uppercase tracking-widest mt-6">
                        From pulswerk.json (Read-only)
                    </h3>
                    {(config.base.connections?.length || 0) === 0 ? (
                        <div class="text-slate-500 text-sm italic">No base connections configured.</div>
                    ) : (
                        renderConnectionList(config.base.connections || [], true)
                    )}
                </div>

                <div class="bg-slate-800/80 border border-slate-700 rounded-xl p-6 shadow-xl backdrop-blur-sm">
                    <div class="flex justify-between items-center mb-6 border-b border-slate-700 pb-4">
                        <h2 class="text-xl font-bold text-slate-100">
                            <i class="fas fa-microchip mr-2 text-sky-400" aria-hidden="true"></i>
                            Devices &amp; Telemetry
                        </h2>
                        {canEdit && (
                            <Button
                                variant="secondary"
                                size="sm"
                                icon="fa-plus"
                                onClick={() => {
                                    setOriginalDeviceId(null);
                                    setEditingDevice({
                                        id: '',
                                        name: '',
                                        deviceType: 'virtual',
                                        telemetries: [],
                                    });
                                }}
                                className="bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border-sky-500/20"
                            >
                                Add Device
                            </Button>
                        )}
                    </div>

                    <DeviceList
                        baseDevices={config.base.devices || []}
                        overrideDevices={config.override.devices || []}
                        onEdit={(d) => {
                            setOriginalDeviceId(d.id);
                            setEditingDevice({
                                ...d,
                                telemetries: d.telemetries
                                    ? d.telemetries.map((tel) => ({
                                          ...tel,
                                          path: tel.path ? [...tel.path] : tel.path,
                                      }))
                                    : d.telemetries,
                            });
                        }}
                        onDelete={(id) => void handleDeleteDevice(id)}
                        readOnly={!canEdit}
                    />
                </div>
            </div>

            <ScanModal
                isOpen={scanOpen}
                onClose={() => setScanOpen(false)}
                onAddConnections={handleAddScannedHosts}
            />

            <EditorModal
                title={
                    originalConnectionId
                        ? `Edit Connection: ${originalConnectionId}`
                        : 'New Connection'
                }
                isOpen={Boolean(editingConnection)}
                onClose={() => {
                    setEditingConnection(null);
                    setOriginalConnectionId(null);
                }}
                onSave={handleSaveConnection}
            >
                {editingConnection &&
                    (() => {
                        const meta = connectionTypes.find(
                            (ct) => ct.type === editingConnection.type
                        );
                        const fields = meta?.fields || [];
                        const dynamicFields = fields.filter(
                            (f) => f.key !== 'id' && f.key !== 'type'
                        );
                        return (
                            <div class="flex flex-col gap-5">
                                <div class="grid grid-cols-2 gap-4">
                                    <div class="flex flex-col gap-1.5">
                                        <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                                            Connection ID <span class="text-red-400">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            class="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:border-amber-500 focus:outline-none"
                                            value={editingConnection.id}
                                            onInput={(e) =>
                                                setEditingConnection({
                                                    ...editingConnection,
                                                    id: (e.target as HTMLInputElement).value,
                                                })
                                            }
                                        />
                                    </div>
                                    <div class="flex flex-col gap-1.5">
                                        <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                                            Protocol Type <span class="text-red-400">*</span>
                                        </label>
                                        <select
                                            class="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:border-amber-500 focus:outline-none appearance-none"
                                            value={editingConnection.type}
                                            onChange={(e) => {
                                                const newType = (e.target as HTMLSelectElement).value;
                                                const newMeta = connectionTypes.find(
                                                    (ct) => ct.type === newType
                                                );
                                                const updated: ConnectionConfig = {
                                                    id: editingConnection.id,
                                                    type: newType,
                                                    name: editingConnection.name,
                                                };
                                                if (newMeta) {
                                                    if (
                                                        newType === 'bacnet-ip' ||
                                                        newType === 'ocpp-ws'
                                                    ) {
                                                        updated.localAddress = '0.0.0.0';
                                                        updated.localPort = newMeta.defaultPort;
                                                    } else {
                                                        updated.port = newMeta.defaultPort;
                                                    }
                                                }
                                                setEditingConnection(updated);
                                            }}
                                        >
                                            {connectionTypes.map((ct) => (
                                                <option key={ct.type} value={ct.type}>
                                                    {ct.label}
                                                </option>
                                            ))}
                                            {connectionTypes.length === 0 && (
                                                <>
                                                    <option value="modbus-tcp">Modbus TCP</option>
                                                    <option value="bacnet-ip">BACnet/IP</option>
                                                    <option value="knx-ip">KNXnet/IP</option>
                                                    <option value="ocpp-ws">OCPP (WS)</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                </div>

                                {dynamicFields.length > 0 && (
                                    <div class="grid grid-cols-2 gap-4">
                                        {dynamicFields.map((field) => (
                                            <FieldRenderer
                                                key={field.key}
                                                field={field}
                                                accent="amber"
                                                value={editingConnection[field.key]}
                                                onChange={(val) =>
                                                    setEditingConnection({
                                                        ...editingConnection,
                                                        [field.key]: val,
                                                    })
                                                }
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })()}
            </EditorModal>

            <EditorModal
                title={
                    originalDeviceId
                        ? `Edit Device: ${editingDevice?.name || originalDeviceId}`
                        : 'New Device'
                }
                isOpen={Boolean(editingDevice)}
                onClose={() => {
                    setEditingDevice(null);
                    setOriginalDeviceId(null);
                }}
                onSave={handleSaveDevice}
            >
                {editingDevice &&
                    (() => {
                        const meta = deviceTypes.find(
                            (dt) => dt.type === editingDevice.deviceType
                        );
                        const fields = meta?.fields || [];
                        const dynamicFields = fields.filter(
                            (f) => f.key !== 'id' && f.key !== 'name' && f.key !== 'deviceType'
                        );
                        const allConns = [
                            ...(config.base.connections || []),
                            ...(config.override.connections || []),
                        ];
                        const connOptions = allConns
                            .filter(
                                (c) =>
                                    !meta ||
                                    meta.compatibleConnections.length === 0 ||
                                    meta.compatibleConnections.includes(c.type)
                            )
                            .map((c) => c.id);
                        const connectionIdField = dynamicFields.find(
                            (f) => f.key === 'connectionId'
                        );
                        const otherFields = dynamicFields.filter((f) => f.key !== 'connectionId');

                        return (
                            <div class="flex flex-col gap-5">
                                <div class="grid grid-cols-2 gap-4">
                                    <div class="flex flex-col gap-1.5">
                                        <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                                            Device ID <span class="text-red-400">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            class="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:border-sky-500 focus:outline-none"
                                            value={editingDevice.id}
                                            onInput={(e) =>
                                                setEditingDevice({
                                                    ...editingDevice,
                                                    id: (e.target as HTMLInputElement).value,
                                                })
                                            }
                                        />
                                    </div>
                                    <div class="flex flex-col gap-1.5">
                                        <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                                            Display Name <span class="text-red-400">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            class="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:border-sky-500 focus:outline-none"
                                            value={editingDevice.name}
                                            onInput={(e) =>
                                                setEditingDevice({
                                                    ...editingDevice,
                                                    name: (e.target as HTMLInputElement).value,
                                                })
                                            }
                                        />
                                    </div>
                                </div>

                                <div class="grid grid-cols-2 gap-4">
                                    <div class="flex flex-col gap-1.5">
                                        <label class="text-xs font-bold text-slate-400 uppercase tracking-wide">
                                            Device Type <span class="text-red-400">*</span>
                                        </label>
                                        <select
                                            class="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:border-sky-500 focus:outline-none appearance-none"
                                            value={editingDevice.deviceType}
                                            onChange={(e) => {
                                                const newType = (e.target as HTMLSelectElement).value;
                                                setEditingDevice({
                                                    id: editingDevice.id,
                                                    name: editingDevice.name,
                                                    deviceType: newType,
                                                    telemetries:
                                                        newType === 'virtual'
                                                            ? editingDevice.telemetries || []
                                                            : undefined,
                                                });
                                            }}
                                        >
                                            {deviceTypes.map((dt) => (
                                                <option key={dt.type} value={dt.type}>
                                                    {dt.label}
                                                </option>
                                            ))}
                                            {deviceTypes.length === 0 && (
                                                <>
                                                    <option value="virtual">
                                                        Virtual / Analytics
                                                    </option>
                                                    <option value="janitza">Janitza</option>
                                                    <option value="deziko">Deziko BACnet</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                    {connectionIdField && (
                                        <FieldRenderer
                                            field={connectionIdField}
                                            accent="sky"
                                            value={editingDevice.connectionId}
                                            options={connOptions}
                                            onChange={(val) =>
                                                setEditingDevice({
                                                    ...editingDevice,
                                                    connectionId:
                                                        typeof val === 'string' ? val : undefined,
                                                })
                                            }
                                        />
                                    )}
                                </div>

                                {otherFields.length > 0 && (
                                    <div class="grid grid-cols-2 gap-4">
                                        {otherFields.map((field) => (
                                            <FieldRenderer
                                                key={field.key}
                                                field={field}
                                                accent="sky"
                                                value={editingDevice[field.key]}
                                                onChange={(val) => {
                                                    if (field.key === 'path') {
                                                        setEditingDevice({
                                                            ...editingDevice,
                                                            path: val
                                                                ? String(val)
                                                                      .split('/')
                                                                      .map((s) => s.trim())
                                                                      .filter(Boolean)
                                                                : undefined,
                                                        });
                                                    } else {
                                                        setEditingDevice({
                                                            ...editingDevice,
                                                            [field.key]: val,
                                                        });
                                                    }
                                                }}
                                            />
                                        ))}
                                    </div>
                                )}

                                {editingDevice.deviceType === 'virtual' && (
                                    <div class="mt-4 border-t border-slate-700 pt-5 flex flex-col gap-4">
                                        <div class="flex justify-between items-center">
                                            <h3 class="text-sm font-bold text-slate-300 uppercase tracking-widest">
                                                Virtual Telemetries
                                            </h3>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                icon="fa-plus"
                                                onClick={() => {
                                                    const nextTelemetries: TelemetryConfig[] = [
                                                        ...(editingDevice.telemetries || []),
                                                        {
                                                            id: `point_${Date.now().toString().slice(-4)}`,
                                                            name: 'New Point',
                                                            formula: '',
                                                            units: '',
                                                        },
                                                    ];
                                                    setEditingDevice({
                                                        ...editingDevice,
                                                        telemetries: nextTelemetries,
                                                    });
                                                }}
                                            >
                                                Add Point
                                            </Button>
                                        </div>

                                        {(!editingDevice.telemetries ||
                                            editingDevice.telemetries.length === 0) && (
                                            <EmptyState
                                                compact
                                                icon="fa-calculator"
                                                title="No virtual telemetries defined"
                                                description="Add a virtual point to calculate values from existing telemetry keys."
                                            />
                                        )}

                                        <div class="flex flex-col gap-3">
                                            {(editingDevice.telemetries || []).map((tel, i) => (
                                                <div
                                                    key={`${tel.id}-${i}`}
                                                    class="bg-black/20 border border-slate-700 rounded-lg p-4 flex flex-col gap-3 relative"
                                                >
                                                    <button
                                                        type="button"
                                                        aria-label="Remove telemetry point"
                                                        class="absolute top-3 right-3 text-slate-500 hover:text-red-400 cursor-pointer"
                                                        onClick={() => {
                                                            setEditingDevice((prev) => {
                                                                if (!prev) return prev;
                                                                return {
                                                                    ...prev,
                                                                    telemetries: (
                                                                        prev.telemetries || []
                                                                    ).filter((_, idx) => idx !== i),
                                                                };
                                                            });
                                                        }}
                                                    >
                                                        <i class="fas fa-times" aria-hidden="true"></i>
                                                    </button>

                                                    <div class="grid grid-cols-4 gap-3 pr-6">
                                                        <div class="flex flex-col gap-1">
                                                            <label class="text-[10px] uppercase font-bold text-slate-400">
                                                                Point ID
                                                            </label>
                                                            <input
                                                                class="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-sm text-white"
                                                                value={tel.id}
                                                                onInput={(e) => {
                                                                    const nextId = (
                                                                        e.target as HTMLInputElement
                                                                    ).value;
                                                                    updateEditingTelemetry(i, (item) => ({
                                                                        ...item,
                                                                        id: nextId,
                                                                    }));
                                                                }}
                                                            />
                                                        </div>
                                                        <div class="flex flex-col gap-1">
                                                            <label class="text-[10px] uppercase font-bold text-slate-400">
                                                                Name
                                                            </label>
                                                            <input
                                                                class="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-sm text-white"
                                                                value={tel.name}
                                                                onInput={(e) => {
                                                                    const nextName = (
                                                                        e.target as HTMLInputElement
                                                                    ).value;
                                                                    updateEditingTelemetry(i, (item) => ({
                                                                        ...item,
                                                                        name: nextName,
                                                                    }));
                                                                }}
                                                            />
                                                        </div>
                                                        <div class="flex flex-col gap-1">
                                                            <label class="text-[10px] uppercase font-bold text-slate-400">
                                                                Path{' '}
                                                                <span class="opacity-50">
                                                                    (optional)
                                                                </span>
                                                            </label>
                                                            <input
                                                                list="available-paths"
                                                                class="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-sm text-white placeholder-slate-600"
                                                                placeholder="e.g. Building/Floor"
                                                                value={tel.path ? tel.path.join('/') : ''}
                                                                onInput={(e) => {
                                                                    const val = (
                                                                        e.target as HTMLInputElement
                                                                    ).value;
                                                                    const parsedPath = val
                                                                        ? val
                                                                              .split('/')
                                                                              .map((s) => s.trim())
                                                                              .filter(Boolean)
                                                                        : null;
                                                                    updateEditingTelemetry(i, (item) => ({
                                                                        ...item,
                                                                        path: parsedPath,
                                                                    }));
                                                                }}
                                                            />
                                                        </div>
                                                        <div class="flex flex-col gap-1">
                                                            <label class="text-[10px] uppercase font-bold text-slate-400">
                                                                Units
                                                            </label>
                                                            <input
                                                                class="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-sm text-white"
                                                                value={tel.units || ''}
                                                                onInput={(e) => {
                                                                    const nextUnits = (
                                                                        e.target as HTMLInputElement
                                                                    ).value;
                                                                    updateEditingTelemetry(i, (item) => ({
                                                                        ...item,
                                                                        units: nextUnits,
                                                                    }));
                                                                }}
                                                            />
                                                        </div>
                                                    </div>

                                                    <FormulaEditor
                                                        value={tel.formula}
                                                        deviceId={editingDevice.id}
                                                        availableKeys={availableKeys}
                                                        onChange={(val) =>
                                                            updateEditingTelemetry(i, (item) => ({
                                                                ...item,
                                                                formula: val,
                                                            }))
                                                        }
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })()}
            </EditorModal>
        </div>
    );
}

export default ConfigPage;
