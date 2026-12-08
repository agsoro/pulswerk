import { z } from 'zod';

// Zod Schema for strict API runtime validation
export const TelemetryKeySchema = z.object({
    key: z.string(),
    name: z.string().optional(),
    units: z.string().optional(),
});

export type TelemetryKey = z.infer<typeof TelemetryKeySchema>;

export interface TelemetryConfig {
    id: string;
    name: string;
    formula: string;
    units?: string;
    path?: string[] | null;
}

export interface DeviceConfig {
    id: string;
    name: string;
    deviceType: string;
    connectionId?: string;
    telemetries?: TelemetryConfig[];
    path?: string[];
    // Extended fields surfaced by the per-type editor
    deviceId?: number;
    address?: string;
    assetType?: string;
    pollIntervalSeconds?: number;
    writeback?: boolean;
    knxGroupAddressXml?: string;
    [key: string]: unknown;
}

export interface ConnectionConfig {
    id: string;
    type: string;
    address?: string;
    port?: number;
    localAddress?: string;
    localPort?: number;
    localDeviceId?: number;
    name?: string;
    knxSecureEnabled?: boolean;
    knxCommissioningPassword?: string;
    knxMaxConcurrentConnects?: number;
    knxStaleSeconds?: number;
    [key: string]: unknown;
}

export interface ModulesConfig {
    ems?: boolean;
    billing?: boolean;
    wallbox?: boolean;
    historicalData?: boolean;
    alarms?: boolean;
    logs?: boolean;
    heartbeat?: boolean;
    dashboards?: boolean;
    assets?: boolean;
    telemetry?: boolean;
    connections?: boolean;
}

export interface AppConfig {
    connections?: ConnectionConfig[];
    devices?: DeviceConfig[];
    modules?: ModulesConfig;
    server?: unknown;
    influxdb?: unknown;
}

export interface ConfigState {
    base: AppConfig;
    override: AppConfig;
}

// ── Backend metadata types (mirror ConnectionTypeMetadata.cs) ────────────────

export interface FieldMetadata {
    key: string;
    label: string;
    type: 'text' | 'number' | 'password' | 'select' | 'checkbox';
    required: boolean;
    placeholder?: string;
    help?: string;
    default?: string;
    options?: string[];
}

export type ConnectionField = FieldMetadata;
export type DeviceField = FieldMetadata;

export interface ConnectionTypeMeta {
    type: string;
    label: string;
    icon: string;
    defaultPort: number;
    fields: ConnectionField[];
}

export interface DeviceTypeMeta {
    type: string;
    label: string;
    icon: string;
    compatibleConnections: string[];
    fields: DeviceField[];
}

// ── Network scan result types ───────────────────────────────────────────────

export interface ScanResultProtocol {
    type: string;
    label: string;
    port: number;
}

export interface ScanResultHost {
    ip: string;
    protocols: ScanResultProtocol[];
}

export interface NetworkScanResult {
    range: string;
    hostsScanned: number;
    hostsFound: number;
    hosts: ScanResultHost[];
    durationMs: number;
}

// ── Module metadata (FontAwesome 5 Free icons) ──────────────────────────────

export const MODULE_META: Array<{
    key: keyof ModulesConfig;
    label: string;
    icon: string;
    description: string;
}> = [
    { key: 'dashboards', label: 'Dashboards', icon: 'fa-th-large', description: 'Custom dashboard builder & widget layout' },
    { key: 'assets', label: 'Assets', icon: 'fa-sitemap', description: 'Asset hierarchy browser & property editor' },
    { key: 'telemetry', label: 'Telemetry', icon: 'fa-database', description: 'Telemetry list, search, and CRUD management' },
    { key: 'historicalData', label: 'Historical Data', icon: 'fa-chart-line', description: 'Time-series query, charts, and data export' },
    { key: 'alarms', label: 'Alarms', icon: 'fa-bell', description: 'Active alarm monitoring and acknowledgement' },
    { key: 'logs', label: 'System Logs', icon: 'fa-scroll', description: 'Live system log stream and log history' },
    { key: 'heartbeat', label: 'Heartbeat', icon: 'fa-heartbeat', description: 'System health, uptime, and performance stats' },
    { key: 'billing', label: 'Billing', icon: 'fa-dollar-sign', description: 'RFID card billing and tenant energy invoicing' },
    { key: 'wallbox', label: 'Wallboxes', icon: 'fa-charging-station', description: 'OCPP EV chargepoint management and monitoring' },
    { key: 'ems', label: 'Energy Management', icon: 'fa-bolt', description: 'Real-time supply/demand balancing, dynamic surplus smart charging, and peak shaving' },
    { key: 'connections', label: 'Connections', icon: 'fa-network-wired', description: 'Device connection management and diagnostics' },
];

export const DEFAULT_MODULES: Required<ModulesConfig> = {
    ems: true,
    billing: true,
    wallbox: true,
    historicalData: true,
    alarms: true,
    logs: true,
    heartbeat: true,
    dashboards: true,
    assets: true,
    telemetry: true,
    connections: true,
};
