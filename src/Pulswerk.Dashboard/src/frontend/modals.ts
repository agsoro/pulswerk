import { apiGet, apiPost, ApiError } from './lib/api';
import { escapeHtml } from './lib/format';
import { notify } from './lib/notify';

export type TelemetryTab = 'trend' | 'properties' | 'schedule';

export interface TelemetryProperty {
    name?: string;
    value?: string;
}

export interface HistoryPoint {
    ts: string | number;
    value: number;
    valueStr?: string | null;
}

export interface ScheduleEntry {
    time: string;
    value: number;
}

export interface ScheduleDay {
    dayIndex: number;
    entries: ScheduleEntry[];
}

export interface BreadcrumbNode {
    id?: string;
    name: string;
}

interface WriteResponse {
    success?: boolean;
    error?: string;
}

interface ParsedScheduleJsonDay {
    Day: string;
    Entries?: Array<{ Time: string; Value: string | number }>;
}

interface ParsedScheduleJson {
    Days?: ParsedScheduleJsonDay[];
}

interface ApexChartInstance {
    render(): void;
    destroy(): void;
    updateOptions(options: Record<string, unknown>, redrawPaths?: boolean, animate?: boolean): void;
}

let _currentHistoryKey: string | null = null;
let _currentEditKey: string | null = null;
let _currentPropsKey: string | null = null;
let _currentScheduleKey: string | null = null;
let _historyChart: ApexChartInstance | null = null;
let _historyRefreshTimer: ReturnType<typeof setInterval> | null = null;
let _historyTw: ITimeWindowSelector | null = null;

let isEditingSchedule = false;
let scheduleValueType: string = 'real';
let scheduleStates: string[] | null = null;
let currentScheduleData: ScheduleDay[] = [];

Object.defineProperties(window, {
    currentHistoryKey: { get: () => _currentHistoryKey, set: (v: string | null) => { _currentHistoryKey = v; }, configurable: true },
    currentEditKey: { get: () => _currentEditKey, set: (v: string | null) => { _currentEditKey = v; }, configurable: true },
    currentPropsKey: { get: () => _currentPropsKey, set: (v: string | null) => { _currentPropsKey = v; }, configurable: true },
    currentScheduleKey: { get: () => _currentScheduleKey, set: (v: string | null) => { _currentScheduleKey = v; }, configurable: true },
    historyChart: { get: () => _historyChart, set: (v: ApexChartInstance | null) => { _historyChart = v; }, configurable: true },
    historyRefreshTimer: { get: () => _historyRefreshTimer, set: (v: ReturnType<typeof setInterval> | null) => { _historyRefreshTimer = v; }, configurable: true },
    historyTw: { get: () => _historyTw, set: (v: ITimeWindowSelector | null) => { _historyTw = v; }, configurable: true }
});

function isTempUnit(units?: string): boolean {
    return typeof window.isTemperatureUnit === 'function' && Boolean(window.isTemperatureUnit(units));
}

// Initialize TW module for history modal (once)
function ensureHistoryTw(): void {
    if (_historyTw) return;
    const container = document.getElementById('historyTwContainer');
    if (!container) return;
    _historyTw = createTimeWindowSelector(container, {
        mode: 'realtime',
        realtimeMs: 3600000,
        onChange: () => { void reloadHistory(); }
    });
}

// --- Tab Switching inside Details Modal ---
function switchTelemetryTab(tabName: TelemetryTab): void {
    const trendContent = document.getElementById('tabContent_trend');
    const propsContent = document.getElementById('tabContent_properties');
    const schedContent = document.getElementById('tabContent_schedule');

    if (trendContent) trendContent.style.display = 'none';
    if (propsContent) propsContent.style.display = 'none';
    if (schedContent) schedContent.style.display = 'none';

    // Reset all tab button styles to inactive
    (['trend', 'properties', 'schedule'] as const).forEach(tab => {
        const btn = document.getElementById(`tabBtn_${tab}`);
        if (btn) {
            btn.className = 'px-4 py-2 text-xs font-semibold rounded-lg text-slate-400 hover:text-slate-200 border border-transparent';
        }
    });

    // Show active tab content
    const activeContent = document.getElementById(`tabContent_${tabName}`);
    if (activeContent) activeContent.style.display = 'flex';

    // Set active tab button style
    const activeBtn = document.getElementById(`tabBtn_${tabName}`);
    if (activeBtn) {
        activeBtn.className = 'px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20';
    }
}

// --- Unified Telemetry Details Modal ---
async function openTelemetryDetails(key: string): Promise<void> {
    // Stop any running refresh timer
    stopHistoryRefresh();

    // Destroy previous chart instance to prevent listener leaks and flickering when switching keys
    if (_historyChart) {
        try {
            _historyChart.destroy();
        } catch (e) {
            console.error('Failed to destroy previous chart:', e);
        }
        _historyChart = null;
    }
    const chartContainer = document.getElementById('historyChart');
    if (chartContainer) {
        chartContainer.innerHTML = '';
    }

    // Open Modal immediately & show loading spinner
    const detailsModal = document.getElementById('telemetryDetailsModal');
    if (detailsModal) {
        detailsModal.style.display = 'flex';
    }

    const loadingOverlay = document.getElementById('telModalLoadingOverlay');
    if (loadingOverlay) {
        loadingOverlay.classList.remove('hidden');
    }

    try {
        _currentHistoryKey = key;
        _currentEditKey = key;
        _currentPropsKey = key;

        ensureHistoryTw();
        await ensureKeysMeta();

        const meta = resolveKeyMeta(key);
        const path = meta.parentPath || [];
        const enums = meta.enumValues || null;
        const type = meta.type || '';
        const isScheduleObj = type === 'OBJECT_SCHEDULE';

        // Reset active tab to Trend & Control on open
        switchTelemetryTab('trend');

        // Toggle switching schedule tab button visibility
        const scheduleTabBtn = document.getElementById('tabBtn_schedule');
        if (scheduleTabBtn) {
            scheduleTabBtn.style.display = isScheduleObj ? 'block' : 'none';
        }

        // Set Header
        const fn = typeof window.friendlyName === 'function' ? (window.friendlyName as (k: string) => string) : null;
        const telTitle = document.getElementById('telTitle');
        if (telTitle) telTitle.textContent = (fn ? fn(key) : null) || meta.name || key;
        const telMeta = document.getElementById('telMeta');
        if (telMeta) telMeta.textContent = meta.fullName || key;
        const telUnitLabel = document.getElementById('telUnitLabel');
        if (telUnitLabel) telUnitLabel.textContent = meta.units || '';
        renderModalBreadcrumb('telPath', path);

        // Setup Favorite Star
        const favBtn = document.getElementById('telFavBtn');
        if (favBtn) {
            if (window.pwCanEditFavorites) {
                favBtn.style.display = 'inline-flex';
                const isFav = Boolean(window.pw_fav?.get('deziko_favorites')?.includes(key));
                const starIcon = favBtn.querySelector('i');
                if (starIcon) {
                    if (isFav) {
                        starIcon.className = 'fas fa-star text-amber-400';
                        favBtn.classList.add('active');
                    } else {
                        starIcon.className = 'far fa-star text-slate-400';
                        favBtn.classList.remove('active');
                    }
                }
                favBtn.onclick = () => {
                    if (typeof window.toggleFavorite === 'function') {
                        window.toggleFavorite(key);
                        const nowFav = Boolean(window.pw_fav?.get('deziko_favorites')?.includes(key));
                        const dynamicStarIcon = favBtn.querySelector('i');
                        if (dynamicStarIcon) {
                            if (nowFav) {
                                dynamicStarIcon.className = 'fas fa-star text-amber-400';
                                favBtn.classList.add('active');
                            } else {
                                dynamicStarIcon.className = 'far fa-star text-slate-400';
                                favBtn.classList.remove('active');
                            }
                        }
                    }
                };
            } else {
                favBtn.style.display = 'none';
            }
        }

        // Hide all input groups by default
        const stepperGroup = document.getElementById('inlineStepperGroup');
        if (stepperGroup) stepperGroup.style.display = 'none';
        const enumGroup = document.getElementById('inlineEnumGroup');
        if (enumGroup) enumGroup.style.display = 'none';
        const boolGroup = document.getElementById('inlineBoolGroup');
        if (boolGroup) boolGroup.style.display = 'none';

        // Hide edit mode by default, show view mode
        const viewMode = document.getElementById('telValueViewMode');
        if (viewMode) viewMode.classList.remove('hidden');
        const editMode = document.getElementById('telValueEditMode');
        if (editMode) editMode.classList.add('hidden');

        const editStartBtn = document.getElementById('telInlineEditStartBtn');
        if (editStartBtn) {
            editStartBtn.style.display = (meta.isWritable && !isScheduleObj) ? 'inline-flex' : 'none';
        }

        const status = document.getElementById('editStatus');
        if (status) {
            status.textContent = '';
            status.className = 'status-msg';
        }

        // Fetch live value
        const telLiveValue = document.getElementById('telLiveValue');
        if (telLiveValue) telLiveValue.textContent = '---';

        let currentVal = '---';
        try {
            const data = await fetchLatestValues(key);
            const raw = data?.[key];
            if (raw != null) {
                currentVal = typeof PulswerkValue !== 'undefined' ? PulswerkValue.formatDisplay(raw, type) : String(raw);
                if (telLiveValue) telLiveValue.textContent = currentVal;
            }
        } catch (e) {
            console.error('fetchLatestValues failed:', e);
        }

        // Setup Write Controls if Writable
        if (meta.isWritable && !isScheduleObj) {
            if (enums && Object.keys(enums).length > 0) {
                const sel = document.getElementById('enumSelect') as HTMLSelectElement | null;
                if (sel) {
                    sel.innerHTML = '';
                    for (const [v, label] of Object.entries(enums)) {
                        const opt = document.createElement('option');
                        opt.value = v;
                        opt.textContent = label;
                        sel.appendChild(opt);
                    }
                    const matchOpt = Array.from(sel.options).find(o => o.textContent === currentVal);
                    if (matchOpt) sel.value = matchOpt.value;
                    else sel.value = currentVal;
                }
                if (enumGroup) enumGroup.style.display = 'block';
            } else if (type && PulswerkValue.isBinary(type)) {
                const input = document.getElementById('boolInput') as HTMLInputElement | null;
                if (input) {
                    input.checked = PulswerkValue.parseDisplay(currentVal, type) !== 0;
                    updateBoolLabel();
                }
                if (boolGroup) boolGroup.style.display = 'flex';
            } else {
                const editInput = document.getElementById('editValue') as HTMLInputElement | null;
                if (editInput) {
                    editInput.value = String(parseFloat(currentVal) || 0);
                    editInput.step = isTempUnit(meta.units) ? '0.5' : '1';
                }
                const editUnitLabel = document.getElementById('telEditUnitLabel');
                if (editUnitLabel) {
                    editUnitLabel.textContent = meta.units || '';
                }
                if (stepperGroup) stepperGroup.style.display = 'flex';
            }
        }

        // Controls are ready — hide the full-modal loading overlay before
        // background property/history fetches (each tab has its own spinner).
        if (loadingOverlay) {
            loadingOverlay.classList.add('hidden');
        }

        // Load BACnet Properties & History Chart in parallel
        const propsPromise = loadPropsForDetails(key).then(async (props) => {
            if (isScheduleObj) {
                await loadScheduleForDetails(key, props);
            }
        });
        const historyPromise = reloadHistory().then(() => {
            startHistoryRefresh();
        });
        await Promise.allSettled([propsPromise, historyPromise]);
    } catch (err: unknown) {
        console.error('openTelemetryDetails failed:', err);
        if (loadingOverlay) {
            loadingOverlay.classList.add('hidden');
        }
        if (detailsModal) {
            detailsModal.style.display = 'none';
        }
        const message = err instanceof Error ? err.message : String(err);
        notify.error(`Failed to open telemetry details: ${message}`);
        void apiPost('/plswk/api/client-error', {
            msg: 'openTelemetryDetails failed: ' + message,
            source: 'modals.ts',
            line: 0,
            col: 0,
            stack: err instanceof Error ? (err.stack || '') : ''
        }).catch(() => {});
    }
}

function closeTelemetryDetails(): void {
    stopHistoryRefresh();
    const detailsModal = document.getElementById('telemetryDetailsModal');
    if (detailsModal) detailsModal.style.display = 'none';
    _currentHistoryKey = null;
    _currentEditKey = null;
    _currentPropsKey = null;
    _currentScheduleKey = null;

    // Cleanup Chart
    if (_historyChart) {
        _historyChart.destroy();
        _historyChart = null;
    }
    const container = document.getElementById('historyChart');
    if (container) container.innerHTML = '';

    // Clear elements
    const telTitle = document.getElementById('telTitle');
    if (telTitle) telTitle.textContent = 'Telemetry Details';
    const telUnitLabel = document.getElementById('telUnitLabel');
    if (telUnitLabel) telUnitLabel.textContent = '';
    const telMeta = document.getElementById('telMeta');
    if (telMeta) telMeta.textContent = '';
    const telLiveValue = document.getElementById('telLiveValue');
    if (telLiveValue) telLiveValue.textContent = '---';

    const pathEl = document.getElementById('telPath');
    if (pathEl) pathEl.innerHTML = '';

    // Reset properties table
    const propsBody = document.getElementById('propsBody');
    if (propsBody) propsBody.innerHTML = '';
    const propsTable = document.getElementById('propsTable');
    if (propsTable) propsTable.classList.add('hidden');
    const propsEmpty = document.getElementById('propsEmpty');
    if (propsEmpty) propsEmpty.classList.add('hidden');

    // Reset schedule view
    isEditingSchedule = false;
    scheduleValueType = 'real';
    scheduleStates = null;
    const scheduleGrid = document.getElementById('scheduleGrid');
    if (scheduleGrid) scheduleGrid.innerHTML = '';

    const status = document.getElementById('scheduleStatus');
    if (status) {
        status.textContent = '';
        status.className = 'status-msg';
    }

    // Reset active tab button
    switchTelemetryTab('trend');
}

// --- Metadata Properties Helper ---
async function loadPropsForDetails(key: string): Promise<TelemetryProperty[]> {
    const loader = document.getElementById('propsLoading');
    const table = document.getElementById('propsTable');
    const empty = document.getElementById('propsEmpty');
    const body = document.getElementById('propsBody');

    if (loader) loader.classList.remove('hidden');
    if (table) table.classList.add('hidden');
    if (empty) empty.classList.add('hidden');
    if (body) body.innerHTML = '';

    // Helper to render the always-present rows: the internal real telemetry key
    // and a deep-link to the Historical Data (TelemetryCrud) view for this key.
    // These are only shown inside the Extended Properties tab.
    const renderInternalRows = () => {
        if (!body) return;
        const crudUrl = `/plswk/telemetrycrud?key=${encodeURIComponent(key)}`;

        const keyRow = document.createElement('tr');
        keyRow.innerHTML = `<td class="p-2 border-b border-white/5 font-semibold text-slate-400">Internal Key</td><td class="p-2 border-b border-white/5 font-mono text-slate-100 break-all">${escapeHtml(key)}</td>`;
        body.appendChild(keyRow);

        const linkRow = document.createElement('tr');
        linkRow.innerHTML = `<td class="p-2 border-b border-white/5 font-semibold text-slate-400">Historical Data</td><td class="p-2 border-b border-white/5"><a href="${crudUrl}" class="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-300 hover:underline font-mono"><i class="fas fa-history text-[0.7rem]"></i><span>Open in Data view</span></a></td>`;
        const linkEl = linkRow.querySelector('a');
        if (linkEl) {
            linkEl.addEventListener('click', () => {
                // Close the details modal so it doesn't linger over the navigated view.
                try { closeTelemetryDetails(); } catch { /* ignore */ }
            });
        }
        body.appendChild(linkRow);
    };

    try {
        const props = await apiGet<TelemetryProperty[]>('/plswk/api/properties', {
            params: { key }
        });

        if (body) renderInternalRows();

        if (Array.isArray(props) && props.length > 0) {
            if (body) {
                props.forEach(p => {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `<td class="p-2 border-b border-white/5 font-semibold text-slate-400">${escapeHtml(p.name || '')}</td><td class="p-2 border-b border-white/5 font-mono text-slate-100">${escapeHtml(p.value || '')}</td>`;
                    body.appendChild(tr);
                });
            }
            if (table) table.classList.remove('hidden');
            return props;
        } else {
            // Still show the table because the internal key / link rows are always present.
            if (table) table.classList.remove('hidden');
            return [];
        }
    } catch (e) {
        // Even on failure, show the internal key + link rows.
        if (body) renderInternalRows();
        if (table) table.classList.remove('hidden');
        console.error('Props load failed:', e);
        return [];
    } finally {
        if (loader) loader.classList.add('hidden');
    }
}

// --- History reload & refresh ---
async function reloadHistory(): Promise<void> {
    if (!_currentHistoryKey) return;
    const range = _historyTw ? _historyTw.getRange() : { startTs: Date.now() - 3600000, endTs: Date.now(), mode: 'realtime' };
    const days = (range.endTs - range.startTs) / 86400000;
    const loader = document.getElementById('chartLoading');
    if (loader) loader.classList.remove('hidden');

    try {
        const params: Record<string, string | number> = range.mode === 'history'
            ? { key: _currentHistoryKey, startTs: range.startTs, endTs: range.endTs }
            : { key: _currentHistoryKey, days };

        const data = await apiGet<HistoryPoint[]>('/plswk/api/history', { params });
        renderChart(Array.isArray(data) ? data : []);
    } catch (e) {
        console.error('History load failed:', e);
    } finally {
        if (loader) loader.classList.add('hidden');
    }
}

/**
 * Builds an ordinal → label map from history points that carry a categorical `valueStr`.
 * Returns an empty map for plain numeric series (no string labels present), in which case
 * the chart is rendered as a normal numeric line.
 */
function buildOrdinalLabelMap(data: HistoryPoint[]): Map<number, string> {
    const map = new Map<number, string>();
    for (const d of data) {
        if (d == null) continue;
        const label = d.valueStr;
        const ordinal = d.value;
        if (label == null || ordinal == null) continue;
        const rounded = Math.round(ordinal);
        if (!map.has(rounded)) map.set(rounded, String(label));
    }
    return map;
}

/**
 * Builds the ApexCharts options for a history dataset. Detects categorical (enum/boolean)
 * series — where the backend encodes each distinct string state to a numeric ordinal in
 * `value` while keeping the original label in `valueStr` — and renders them as a discrete
 * step chart with the original state names on the Y axis / tooltip. Plain numeric series
 * fall back to a smooth numeric line. Shared by initial render and live refresh so both
 * paths stay consistent.
 */
function buildChartOptions(data: HistoryPoint[]): Record<string, unknown> {
    const ordinalToLabel = buildOrdinalLabelMap(data);
    const isCategoricalSeries = ordinalToLabel.size > 0;

    return {
        series: [{
            name: document.getElementById('telTitle')?.textContent || 'Telemetry Details',
            data: data.map(d => ({ x: new Date(d.ts).getTime(), y: d.value }))
        }],
        chart: {
            type: 'area',
            height: '100%',
            foreColor: '#94a3b8',
            toolbar: { show: false },
            zoom: { enabled: false },
            animations: { enabled: false },
            accessibility: { enabled: false }
        },
        colors: ['#38bdf8'],
        fill: {
            type: 'gradient',
            gradient: {
                shadeIntensity: 1,
                opacityFrom: 0.45,
                opacityTo: 0.05,
                stops: [20, 100]
            }
        },
        stroke: { curve: isCategoricalSeries ? 'stepline' : 'straight', width: 2 },
        dataLabels: { enabled: false },
        xaxis: {
            type: 'datetime',
            labels: { datetimeUTC: false },
            axisBorder: { show: false },
            axisTicks: { show: false }
        },
        yaxis: isCategoricalSeries
            ? {
                min: 0,
                max: ordinalToLabel.size - 1,
                tickAmount: Math.max(1, ordinalToLabel.size - 1),
                labels: {
                    formatter: (val: number) => ordinalToLabel.get(Math.round(val)) ?? ''
                }
            }
            : {
                labels: {
                    formatter: (val: number) => formatNumber(val, 2)
                }
            },
        tooltip: {
            theme: 'dark',
            x: { format: 'dd MMM HH:mm:ss' },
            ...(isCategoricalSeries
                ? {
                    y: {
                        formatter: (val: number) => ordinalToLabel.get(Math.round(val)) ?? String(val)
                    }
                }
                : {})
        },
        grid: {
            borderColor: 'rgba(255,255,255,0.05)',
            strokeDashArray: 4
        }
    };
}

function renderChart(data: HistoryPoint[]): void {
    // Destroy previous chart instance if it exists to avoid memory leaks and hover flickering
    if (_historyChart) {
        try {
            _historyChart.destroy();
        } catch (e) {
            console.error('Failed to destroy previous chart:', e);
        }
        _historyChart = null;
    }

    const container = document.getElementById('historyChart');
    if (!container) return;
    const options = buildChartOptions(data);
    container.innerHTML = '';
    _historyChart = new ApexCharts(container, options) as ApexChartInstance;
    _historyChart.render();
}

function startHistoryRefresh(): void {
    stopHistoryRefresh();
    _historyRefreshTimer = setInterval(() => { void refreshHistoryData(); }, 10_000);
}

function stopHistoryRefresh(): void {
    if (_historyRefreshTimer) {
        clearInterval(_historyRefreshTimer);
        _historyRefreshTimer = null;
    }
}

async function refreshHistoryData(): Promise<void> {
    if (!_currentHistoryKey) return;
    if (document.getElementById('telemetryDetailsModal')?.style.display !== 'flex') return;
    const range = _historyTw ? _historyTw.getRange() : { startTs: Date.now() - 3600000, endTs: Date.now(), mode: 'realtime' };

    // In history mode, we don't auto-refresh because the data is static
    if (range.mode === 'history') return;

    const days = (range.endTs - range.startTs) / 86400000;
    const activeKey = _currentHistoryKey;

    try {
        // Fetch updated history + current value in parallel
        const [data, vals] = await Promise.all([
            apiGet<HistoryPoint[]>('/plswk/api/history', { params: { key: activeKey, days } }),
            apiGet<Record<string, unknown>>(`/plswk/api/latest-value/${encodeURIComponent(activeKey)}`)
        ]);

        // Update live value display
        const raw = vals?.[activeKey];
        if (raw != null) {
            const meta = resolveKeyMeta(activeKey);
            const lvEl = document.getElementById('telLiveValue');
            if (lvEl) {
                lvEl.textContent = typeof PulswerkValue !== 'undefined'
                    ? PulswerkValue.formatDisplay(raw, meta.type || '')
                    : String(raw);
            }
        }

        // Update chart without a full redraw. Recompute the categorical-aware options so
        // enum/boolean series stay correct on live refresh — e.g. when a brand-new state
        // appears the Y-axis range, tick count and label/tooltip formatters expand to include
        // it, and the step-vs-line curve adapts if the series type changes. updateOptions
        // animates smoothly (no flicker) and we pass the fresh series in the same call.
        if (_historyChart) {
            const opts = buildChartOptions(Array.isArray(data) ? data : []);
            _historyChart.updateOptions(
                {
                    series: opts.series,
                    stroke: opts.stroke,
                    yaxis: opts.yaxis,
                    tooltip: opts.tooltip
                },
                false, // redrawPaths
                false  // animate
            );
        }
    } catch (e) {
        console.error('History refresh failed:', e);
    }
}

// --- Stepper & Toggle input helpers ---
function step(n: number): void {
    const input = document.getElementById('editValue') as HTMLInputElement | null;
    if (!input) return;
    let stepVal = 1.0;
    if (_currentEditKey) {
        const meta = resolveKeyMeta(_currentEditKey);
        if (isTempUnit(meta.units)) {
            stepVal = 0.5;
        }
    }
    const current = parseFloat(input.value) || 0;
    const nextVal = current + (n * stepVal);
    input.value = String(Math.round(nextVal * 10) / 10);
}

function updateBoolLabel(): void {
    const input = document.getElementById('boolInput') as HTMLInputElement | null;
    if (!input) return;
    const label = document.getElementById('boolLabel');
    if (label) {
        label.textContent = input.checked ? 'ON' : 'OFF';
        label.className = 'bool-toggle-label ' + (input.checked ? 'text-sky-400' : 'text-slate-500');
    }
}

function startTelemetryEdit(): void {
    const viewMode = document.getElementById('telValueViewMode');
    if (viewMode) viewMode.classList.add('hidden');
    const editMode = document.getElementById('telValueEditMode');
    if (editMode) editMode.classList.remove('hidden');
}

function cancelTelemetryEdit(): void {
    const viewMode = document.getElementById('telValueViewMode');
    if (viewMode) viewMode.classList.remove('hidden');
    const editMode = document.getElementById('telValueEditMode');
    if (editMode) editMode.classList.add('hidden');

    // Reset inputs
    const telLiveValue = document.getElementById('telLiveValue');
    const liveValText = telLiveValue ? telLiveValue.textContent || '' : '';
    const key = _currentEditKey;
    if (key) {
        const meta = resolveKeyMeta(key);
        const type = meta.type || '';
        const enums = meta.enumValues || null;
        if (enums && Object.keys(enums).length > 0) {
            const sel = document.getElementById('enumSelect') as HTMLSelectElement | null;
            if (sel) {
                const matchOpt = Array.from(sel.options).find(o => o.textContent === liveValText);
                if (matchOpt) sel.value = matchOpt.value;
                else sel.value = liveValText;
            }
        } else if (type && PulswerkValue.isBinary(type)) {
            const input = document.getElementById('boolInput') as HTMLInputElement | null;
            if (input) {
                input.checked = PulswerkValue.parseDisplay(liveValText, type) !== 0;
                updateBoolLabel();
            }
        } else {
            const editInput = document.getElementById('editValue') as HTMLInputElement | null;
            if (editInput) {
                editInput.value = String(parseFloat(liveValText) || 0);
            }
        }
    }
}

// --- Submit Writable Value Changes ---
async function submitEdit(e?: Event): Promise<void> {
    if (e) e.preventDefault();
    if (!_currentEditKey) return;

    const btn = document.getElementById('saveBtn') as HTMLButtonElement | null;
    const status = document.getElementById('editStatus');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span>Sending...</span>';
    }
    if (status) {
        status.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Sending update to device...';
        status.className = 'status-msg info';
    }

    let value = 0;
    const stepperGroup = document.getElementById('inlineStepperGroup');
    const enumGroup = document.getElementById('inlineEnumGroup');
    if (stepperGroup && stepperGroup.style.display !== 'none') {
        const editInput = document.getElementById('editValue') as HTMLInputElement | null;
        value = parseFloat(editInput ? editInput.value : '0') || 0;
    } else if (enumGroup && enumGroup.style.display !== 'none') {
        const sel = document.getElementById('enumSelect') as HTMLSelectElement | null;
        value = parseInt(sel ? sel.value : '0', 10) || 0;
        const meta = resolveKeyMeta(_currentEditKey);
        if (meta && meta.type && meta.type.includes('MULTI_STATE')) {
            value += 1;
        }
    } else {
        const input = document.getElementById('boolInput') as HTMLInputElement | null;
        value = (input && input.checked) ? 1 : 0;
    }

    const resetBtn = () => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-save"></i> <span data-i18n="btn_save_changes">Save Changes</span>';
        }
    };

    try {
        const result = await apiPost<WriteResponse>('/plswk/api/write', {
            key: _currentEditKey,
            value
        });

        if (result && result.success !== false) {
            if (status) {
                status.innerHTML = '<i class="fas fa-check-circle"></i> Success! Value updated.';
                status.className = 'status-msg success';
            }
            if (btn) btn.innerHTML = '<i class="fas fa-check"></i> <span>Updated</span>';
            notify.success('Value updated');

            // Snappy local UI update
            const meta = resolveKeyMeta(_currentEditKey);
            const formatted = typeof PulswerkValue !== 'undefined'
                ? PulswerkValue.formatDisplay(value, meta.type || '')
                : String(value);
            const telLiveValue = document.getElementById('telLiveValue');
            if (telLiveValue) telLiveValue.textContent = formatted;

            // If history chart is visible, reload chart with a slight delay
            if (_historyChart) {
                setTimeout(() => { void reloadHistory(); }, 1000);
            }

            setTimeout(() => {
                resetBtn();
                if (status) {
                    status.textContent = '';
                    status.className = 'status-msg';
                }
                cancelTelemetryEdit();
            }, 1500);
        } else {
            const errMsg = result?.error ? `Write rejected: ${result.error}` : 'Write failed on device';
            if (status) {
                status.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${escapeHtml(errMsg)}`;
                status.className = 'status-msg error';
            }
            notify.error(errMsg);
            resetBtn();
        }
    } catch (err: unknown) {
        if (err instanceof ApiError) {
            const isEnvelopeRejection =
                err.body &&
                typeof err.body === 'object' &&
                'success' in err.body &&
                (err.body as Record<string, unknown>).success === false;
            const errMsg = isEnvelopeRejection ? `Write rejected: ${err.message}` : `Error: ${err.message}`;
            if (status) {
                const icon = isEnvelopeRejection ? 'fa-exclamation-triangle' : 'fa-bug';
                status.innerHTML = `<i class="fas ${icon}"></i> ${escapeHtml(errMsg)}`;
                status.className = 'status-msg error';
            }
            notify.error(errMsg);
        } else {
            if (status) {
                status.innerHTML = '<i class="fas fa-wifi"></i> Failed to connect';
                status.className = 'status-msg error';
            }
            notify.error('Failed to connect');
        }
        resetBtn();
    }
}

// --- Weekly Switch Schedule View/Editor Helpers ---
async function loadScheduleForDetails(key: string, props: TelemetryProperty[]): Promise<void> {
    const grid = document.getElementById('scheduleGrid');
    const loading = document.getElementById('scheduleLoading');
    const view = document.getElementById('scheduleView');

    _currentScheduleKey = key;
    isEditingSchedule = false;
    scheduleValueType = 'real';
    scheduleStates = null;
    toggleScheduleEdit(false);

    if (loading) loading.classList.remove('hidden');
    if (view) view.classList.add('hidden');
    if (grid) grid.innerHTML = '';

    try {
        const schedProp = props.find(p => p.name === 'Weekly Schedule');

        const typeProp = props.find(p => p.name === '_scheduleValueType');
        if (typeProp?.value) scheduleValueType = typeProp.value;

        const statesProp = props.find(p => p.name === '_scheduleStates');
        if (statesProp?.value) {
            try {
                const parsed = JSON.parse(statesProp.value) as unknown;
                if (Array.isArray(parsed)) {
                    scheduleStates = parsed.map(String);
                }
            } catch { /* ignore malformed states */ }
        }

        if (scheduleValueType === 'boolean' && !scheduleStates) {
            scheduleStates = ['Off', 'On'];
        }

        if (loading) loading.classList.add('hidden');
        if (view) view.classList.remove('hidden');

        currentScheduleData = [0, 1, 2, 3, 4, 5, 6].map(i => ({ dayIndex: i, entries: [] }));

        if (schedProp?.value && schedProp.value !== 'Empty Schedule' && schedProp.value !== 'None') {
            let parsedJson = false;
            try {
                const schedData = JSON.parse(schedProp.value) as ParsedScheduleJson;
                if (schedData && Array.isArray(schedData.Days)) {
                    const dayMap: Record<string, number> = {
                        Monday: 0,
                        Tuesday: 1,
                        Wednesday: 2,
                        Thursday: 3,
                        Friday: 4,
                        Saturday: 5,
                        Sunday: 6
                    };
                    schedData.Days.forEach(d => {
                        const idx = dayMap[d.Day];
                        if (idx !== undefined && Array.isArray(d.Entries)) {
                            currentScheduleData[idx].entries = d.Entries.map(entry => {
                                let val = parseFloat(String(entry.Value));
                                if (scheduleValueType === 'enumerated') val -= 1;
                                return { time: entry.Time, value: val };
                            });
                        }
                    });
                    parsedJson = true;
                }
            } catch { /* fall back to text parsing */ }

            if (!parsedJson) {
                const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                const days = schedProp.value.split(' | ');
                days.forEach(dayStr => {
                    const parts = dayStr.split(': ');
                    if (parts.length < 2) return;
                    const dayIdx = dayNames.indexOf(parts[0]);
                    if (dayIdx === -1) return;

                    const timesStr = parts[1];
                    currentScheduleData[dayIdx].entries = timesStr.split(', ').map(token => {
                        const [time, val] = token.split('➔');
                        let v = parseFloat(val);
                        if (scheduleValueType === 'enumerated') v -= 1;
                        return { time, value: v };
                    });
                });
            }
        }

        renderSchedule();
    } catch (error) {
        console.error('Schedule load error:', error);
        if (grid) grid.innerHTML = '<div class="text-center p-8 text-red-400">Failed to load schedule from device.</div>';
    }
}

function formatScheduleValue(val: number): string | number {
    if (scheduleStates && val >= 0 && val < scheduleStates.length) {
        return scheduleStates[val];
    }
    return val;
}

function renderScheduleValueInput(dayIndex: number, entryIndex: number, value: number): string {
    if (scheduleValueType === 'boolean') {
        const opts = (scheduleStates || ['Off', 'On']).map((s, i) =>
            `<option value="${i}" ${i === value ? 'selected' : ''}>${escapeHtml(s)}</option>`
        ).join('');
        const col = value ? '#38bdf8' : '#94a3b8';
        return `<select style="background:#1e293b;color:${col};font-weight:700;font-size:0.7rem;border:1px solid #475569;border-radius:4px;padding:2px 4px;outline:none"
                        onchange="updateScheduleEntry(${dayIndex}, ${entryIndex}, 'value', parseInt(this.value, 10))">${opts}</select>`;
    }

    if (scheduleValueType === 'enumerated' && scheduleStates) {
        const options = scheduleStates.map((s, i) =>
            `<option value="${i}" ${i === value ? 'selected' : ''}>${escapeHtml(s)}</option>`
        ).join('');
        return `<select style="background:#1e293b;color:#38bdf8;font-weight:700;font-size:0.7rem;border:1px solid #475569;border-radius:4px;padding:2px 4px;outline:none"
                        onchange="updateScheduleEntry(${dayIndex}, ${entryIndex}, 'value', parseInt(this.value, 10))">${options}</select>`;
    }

    return `<input type="number" step="0.1" class="bg-transparent text-sky-400 font-bold text-[0.7rem] border-none focus:ring-0 w-10 p-0 text-center"
                   value="${value}" onchange="updateScheduleEntry(${dayIndex}, ${entryIndex}, 'value', parseFloat(this.value))">`;
}

function renderSchedule(): void {
    const grid = document.getElementById('scheduleGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    currentScheduleData.forEach(day => {
        const dayRow = document.createElement('div');
        dayRow.className = 'sched-day-row';

        let entriesHtml = day.entries.map((entry, idx) => {
            if (isEditingSchedule) {
                return `
                    <div class="sched-entry-edit">
                        <input type="time" class="bg-transparent text-slate-300 text-[0.7rem] border-none focus:ring-0 w-[4.5rem] p-0"
                               value="${escapeHtml(entry.time)}" onchange="updateScheduleEntry(${day.dayIndex}, ${idx}, 'time', this.value)">
                        ${renderScheduleValueInput(day.dayIndex, idx, entry.value)}
                        <button class="text-red-400 hover:text-red-300 px-1 text-sm leading-none" onclick="removeScheduleEntry(${day.dayIndex}, ${idx})">&times;</button>
                    </div>
                `;
            } else {
                return `
                    <div class="sched-entry-view">
                        <span class="text-slate-400"><i class="far fa-clock mr-1 opacity-70"></i>${escapeHtml(entry.time)}</span>
                        <span class="font-bold text-sky-400 border-l border-white/10 pl-2">${escapeHtml(String(formatScheduleValue(entry.value)))}</span>
                    </div>
                `;
            }
        }).join('');

        if (isEditingSchedule) {
            entriesHtml += `
                <button class="sched-add-btn" onclick="addScheduleEntry(${day.dayIndex})">
                    <i class="fas fa-plus mr-1"></i> Add
                </button>
            `;
        }

        dayRow.innerHTML = `
            <div class="w-14 font-bold text-slate-300 pt-1.5 border-r border-slate-700 pr-2 shrink-0">${dayNames[day.dayIndex]}</div>
            <div class="flex-1 flex flex-wrap gap-2 items-center">
                ${entriesHtml || (isEditingSchedule ? '' : '<span class="text-slate-600 text-xs italic">No switching points</span>')}
            </div>
        `;
        grid.appendChild(dayRow);
    });
}

function toggleScheduleEdit(edit: boolean): void {
    isEditingSchedule = edit;
    const btnEdit = document.getElementById('btnEditSchedule');
    const btnActions = document.getElementById('editScheduleActions');
    const status = document.getElementById('scheduleStatus');
    const saveBtn = document.getElementById('scheduleSaveBtn') as HTMLButtonElement | null;
    if (btnEdit) btnEdit.classList.toggle('hidden', edit);
    if (btnActions) btnActions.classList.toggle('hidden', !edit);
    if (status) {
        status.textContent = '';
        status.className = 'status-msg';
    }
    if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="fas fa-save mr-1"></i> <span>Save</span>';
    }
    renderSchedule();
}

// Custom schedule entry hooks
function updateScheduleEntry(dayIdx: number, entryIdx: number, field: 'time' | 'value' | string, value: string | number): void {
    const day = currentScheduleData[dayIdx];
    const entry = day?.entries[entryIdx];
    if (!entry) return;
    if (field === 'value') {
        entry.value = scheduleValueType === 'real' ? parseFloat(String(value)) : parseInt(String(value), 10);
        renderSchedule();
    } else if (field === 'time') {
        entry.time = String(value);
    }
}

function addScheduleEntry(dayIdx: number): void {
    const day = currentScheduleData[dayIdx];
    if (!day) return;
    const lastEntry = day.entries[day.entries.length - 1];
    const defaultValue = scheduleValueType === 'boolean' ? 1 : (lastEntry ? lastEntry.value : 0);
    const newTime = lastEntry ? lastEntry.time : '08:00';
    day.entries.push({ time: newTime, value: defaultValue });
    renderSchedule();
}

function removeScheduleEntry(dayIdx: number, entryIdx: number): void {
    const day = currentScheduleData[dayIdx];
    if (!day) return;
    day.entries.splice(entryIdx, 1);
    renderSchedule();
}

async function saveSchedule(): Promise<void> {
    const btn = document.getElementById('scheduleSaveBtn') as HTMLButtonElement | null;
    const status = document.getElementById('scheduleStatus');
    if (!btn || !status || !_currentScheduleKey) return;

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> <span>Sending...</span>';
    status.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Sending schedule to device...';
    status.className = 'status-msg info';

    const resetBtn = () => {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-save mr-1"></i> <span>Save</span>';
    };

    try {
        currentScheduleData.forEach(day => {
            day.entries.sort((a, b) => a.time.localeCompare(b.time));
        });

        const payloadData = currentScheduleData.map(day => ({
            dayIndex: day.dayIndex,
            entries: day.entries.map(entry => {
                let v = entry.value;
                if (scheduleValueType === 'enumerated') v += 1;
                return { time: entry.time, value: v };
            })
        }));

        const result = await apiPost<WriteResponse>('/plswk/api/write-complex', {
            key: _currentScheduleKey,
            value: JSON.stringify(payloadData)
        });

        if (result && result.success !== false) {
            status.innerHTML = '<i class="fas fa-check-circle"></i> Success! Schedule updated.';
            status.className = 'status-msg success';
            btn.innerHTML = '<i class="fas fa-check mr-1"></i> <span>Updated</span>';
            notify.success('Schedule updated');
            setTimeout(() => {
                toggleScheduleEdit(false);
                status.textContent = '';
                status.className = 'status-msg';
            }, 1200);
        } else {
            const errMsg = result?.error ? `Write rejected: ${result.error}` : 'Write failed on device';
            status.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${escapeHtml(errMsg)}`;
            status.className = 'status-msg error';
            notify.error(errMsg);
            resetBtn();
        }
    } catch (error: unknown) {
        console.error('Save schedule error:', error);
        if (error instanceof ApiError) {
            const isEnvelopeRejection =
                error.body &&
                typeof error.body === 'object' &&
                'success' in error.body &&
                (error.body as Record<string, unknown>).success === false;
            const errMsg = isEnvelopeRejection ? `Write rejected: ${error.message}` : `Error: ${error.message}`;
            const icon = isEnvelopeRejection ? 'fa-exclamation-triangle' : 'fa-bug';
            status.innerHTML = `<i class="fas ${icon}"></i> ${escapeHtml(errMsg)}`;
            status.className = 'status-msg error';
            notify.error(errMsg);
        } else {
            status.innerHTML = '<i class="fas fa-wifi"></i> Failed to connect';
            status.className = 'status-msg error';
            notify.error('Failed to connect');
        }
        resetBtn();
    }
}

// --- Utils ---
function renderModalBreadcrumb(id: string, path: BreadcrumbNode[]): void {
    const container = document.getElementById(id);
    if (!container) return;
    container.innerHTML = '';

    path.forEach((p, index) => {
        const span = document.createElement('span');
        span.textContent = p.name;
        container.appendChild(span);

        if (index < path.length - 1) {
            const sep = document.createElement('span');
            sep.className = 'sep';
            sep.textContent = ' / ';
            container.appendChild(sep);
        }
    });
}

// --- Compatibility Shims ---
window.openHistory = (key: string) => openTelemetryDetails(key);
window.openEdit = (key: string) => openTelemetryDetails(key);
window.openProperties = (key: string) => openTelemetryDetails(key);
window.openScheduleView = (key: string) => openTelemetryDetails(key);
window.openTelemetryDetails = openTelemetryDetails;
window.closeTelemetryDetails = closeTelemetryDetails;
window.closeHistory = closeTelemetryDetails;
window.closeEdit = closeTelemetryDetails;
window.closeProperties = closeTelemetryDetails;
window.closeSchedule = closeTelemetryDetails;

// Expose internal hooks
window.reloadHistory = reloadHistory;
window.startHistoryRefresh = startHistoryRefresh;
window.stopHistoryRefresh = stopHistoryRefresh;
window.refreshHistoryData = refreshHistoryData;
window.step = step;
window.updateBoolLabel = updateBoolLabel;
window.submitEdit = submitEdit;
window.startTelemetryEdit = startTelemetryEdit;
window.cancelTelemetryEdit = cancelTelemetryEdit;
window.toggleScheduleEdit = toggleScheduleEdit;
window.updateScheduleEntry = updateScheduleEntry;
window.addScheduleEntry = addScheduleEntry;
window.removeScheduleEntry = removeScheduleEntry;
window.saveSchedule = saveSchedule;
window.switchTelemetryTab = switchTelemetryTab;

export {
    openTelemetryDetails,
    closeTelemetryDetails,
    switchTelemetryTab,
    reloadHistory,
    startHistoryRefresh,
    stopHistoryRefresh,
    refreshHistoryData,
    step,
    updateBoolLabel,
    submitEdit,
    startTelemetryEdit,
    cancelTelemetryEdit,
    toggleScheduleEdit,
    updateScheduleEntry,
    addScheduleEntry,
    removeScheduleEntry,
    saveSchedule,
    renderModalBreadcrumb
};
