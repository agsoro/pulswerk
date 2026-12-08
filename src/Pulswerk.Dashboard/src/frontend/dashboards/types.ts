export interface TelemetryParentNode {
    id: string;
    name: string;
}

export interface TelemetryKeyMeta {
    key: string;
    name: string;
    fullName?: string;
    units?: string;
    type?: string;
    parentId?: string;
    parentPath?: TelemetryParentNode[];
    isWritable?: boolean;
    enumValues?: Record<string, string> | null;
    [key: string]: unknown;
}

export interface WidgetAnimationRule {
    telemetryKey?: string;
    telemetryKeys?: string[];
    elementId?: string;
    formula?: string;
    condition?: string;
    styles?: string[];
    [key: string]: unknown;
}

export type WidgetType =
    | 'timeseries'
    | 'latest-values'
    | 'single-value'
    | 'scada-point'
    | 'background-svg'
    | string;

export interface IWidgetConfig {
    keys?: string[];
    key?: string;
    chartType?: 'line' | 'bar' | string;
    stacked?: boolean;
    showLegend?: boolean;
    barGranularity?: string;
    barMode?: string;
    svgSource?: string;
    svgData?: string;
    svg?: string;
    color?: string;
    posX?: number;
    posY?: number;
    posW?: number;
    posH?: number;
    baseW?: number;
    baseH?: number;
    zoom?: number;
    layout?: 'vertical' | 'horizontal' | string;
    pointLayout?: string;
    rules?: WidgetAnimationRule[];
    animationRules?: WidgetAnimationRule[];
    [key: string]: unknown;
}

export interface IWidget {
    id: string;
    type: WidgetType;
    title?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config?: IWidgetConfig;
}

export interface ITimeWindowConfig {
    mode: string;
    realtimeMs: number;
}

export interface IDashboard {
    id: string;
    name: string;
    description?: string;
    category?: string | null;
    sortOrder?: number;
    widgets?: IWidget[];
    timewindow?: ITimeWindowConfig;
    updatedAt?: string;
}

export interface ITimeWindowRange {
    startTs: number;
    endTs: number;
    mode: string;
    realtimeMs: number;
}

export interface ITimeWindowSelector {
    mode: string;
    realtimeMs: number;
    getRange: () => ITimeWindowRange;
}

export interface DashboardReorderItem {
    id: string;
    category: string | null;
    sortOrder: number;
}

export type LatestValuesMap = Record<string, string>;
