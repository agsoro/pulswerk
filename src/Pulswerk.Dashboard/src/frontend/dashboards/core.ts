import { DashboardStore } from './store';
import { IDashboard } from './types';
import { DashboardService } from './api';

// core.js – Custom dashboard engine (Core Initialization & Polling)
export const COLORS = [
    '#38bdf8', '#f59e0b', '#10b981', '#a78bfa', '#f472b6',  // sky, amber, emerald, violet, pink
    '#fb923c', '#34d399', '#60a5fa', '#e879f9', '#fbbf24',  // orange, teal, blue, fuchsia, yellow
    '#22d3ee', '#ef4444', '#84cc16', '#c084fc', '#f97316',  // cyan, red, lime, purple, orange-deep
    '#2dd4bf', '#818cf8', '#facc15', '#ec4899', '#14b8a6',  // teal-bright, indigo, yellow-warm, pink-hot, teal-dark
];

export const token = () => (document.querySelector('input[name="__RequestVerificationToken"]') as HTMLInputElement)?.value || '';
// Legacy api exported for backward compatibility with other files not yet migrated
export const api = async (handler: string, opts?: any) => { const r = await fetch(`${window.location.pathname}?handler=${handler}`, opts); return r.json(); };

export function initDashboards(initial: IDashboard | null, editMode: boolean): void {
    if (initial) { 
        DashboardStore.dashboard = initial; 
        DashboardStore.isEditing = editMode;
        showDashboard(); 
        if (editMode) enterEditMode(); 
    }
    else loadList();
    // Init TW module
    const twContainer = document.getElementById('dashTwContainer');
    if (twContainer) {
        DashboardStore.dashTw = (window as any).createTimeWindowSelector(twContainer, {
            mode: DashboardStore.dashboard?.timewindow?.mode || 'realtime',
            realtimeMs: DashboardStore.dashboard?.timewindow?.realtimeMs || 3600000,
            onChange: () => refreshAllWidgets()
        });
    }
    // Enter key shortcuts
    document.getElementById('newDashName')?.addEventListener('keydown', e => { if (e.key === 'Enter') confirmCreate(); });
    document.getElementById('widgetTitle')?.addEventListener('keydown', e => { if (e.key === 'Enter') confirmAddWidget(); });
}

// ── LIST MODE ────────────────────────────────────────────────────────────
let cachedDashList: IDashboard[] = [];
let isOrganizeMode = false;
let draggedDashId: string | null = null;

function escAttr(str: string): string {
    return (str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalizeCategory(cat?: string | null): string {
    return (cat || '').trim();
}

function getOrderedCategories(list: IDashboard[]): string[] {
    const cats: string[] = [];
    for (const d of list) {
        const c = normalizeCategory(d.category);
        if (c && !cats.includes(c)) cats.push(c);
    }
    return cats;
}

function populateCategoryDatalist(list: IDashboard[]): void {
    const dl = document.getElementById('dashCategoryOptions');
    if (!dl) return;
    const cats = getOrderedCategories(list);
    dl.innerHTML = cats.map(c => `<option value="${escAttr(c)}"></option>`).join('');
}

function updateOrganizeButton(): void {
    const btn = document.getElementById('btnOrganizeDash');
    const lbl = document.getElementById('btnOrganizeDashLabel');
    if (!btn || !lbl) return;
    btn.classList.toggle('border-sky-400', isOrganizeMode);
    btn.classList.toggle('text-sky-400', isOrganizeMode);
    btn.classList.toggle('bg-sky-400/10', isOrganizeMode);
    lbl.textContent = isOrganizeMode ? 'Done' : 'Organize';
}

export function toggleOrganizeMode(): void {
    if (!(window as any).pwCanEditDashboard) return;
    isOrganizeMode = !isOrganizeMode;
    updateOrganizeButton();
    renderDashList();
}

async function persistCurrentOrder(categoryOrder?: string[]): Promise<void> {
    const cats = categoryOrder ?? getOrderedCategories(cachedDashList);
    const items: Array<{ id: string; category: string | null; sortOrder: number }> = [];

    // Group dashboards in their current order per category and assign sequential sortOrder
    const groups = new Map<string, IDashboard[]>();
    for (const c of cats) groups.set(c, []);
    groups.set('', []);

    for (const d of cachedDashList) {
        const key = normalizeCategory(d.category);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(d);
    }

    const orderedList: IDashboard[] = [];
    for (const [catKey, dashes] of groups.entries()) {
        dashes.forEach((d, idx) => {
            d.category = catKey || null;
            d.sortOrder = idx;
            orderedList.push(d);
            items.push({ id: d.id, category: catKey || null, sortOrder: idx });
        });
    }

    cachedDashList = orderedList;
    populateCategoryDatalist(cachedDashList);
    renderDashList();

    try {
        await DashboardService.reorderDashboards(items, cats);
    } catch (err) {
        console.error('Failed to persist dashboard order:', err);
        if (typeof window.pwToast === 'function') window.pwToast('Failed to save dashboard order.', 'error');
    }
}

export async function moveDashInCategory(id: string, delta: number): Promise<void> {
    const target = cachedDashList.find(d => d.id === id);
    if (!target) return;
    const catKey = normalizeCategory(target.category);
    const sameCat = cachedDashList.filter(d => normalizeCategory(d.category) === catKey);
    const idx = sameCat.findIndex(d => d.id === id);
    const newIdx = idx + delta;
    if (newIdx < 0 || newIdx >= sameCat.length) return;

    const [moved] = sameCat.splice(idx, 1);
    sameCat.splice(newIdx, 0, moved);

    // Rebuild cachedDashList preserving category order
    const cats = getOrderedCategories(cachedDashList);
    const rebuilt: IDashboard[] = [];
    for (const c of cats) {
        rebuilt.push(...(c === catKey ? sameCat : cachedDashList.filter(d => normalizeCategory(d.category) === c)));
    }
    if (catKey === '') {
        rebuilt.push(...sameCat);
    } else {
        rebuilt.push(...cachedDashList.filter(d => normalizeCategory(d.category) === ''));
    }
    cachedDashList = rebuilt;
    await persistCurrentOrder(cats);
}

export async function setDashCategory(id: string, value: string): Promise<void> {
    const target = cachedDashList.find(d => d.id === id);
    if (!target) return;

    let newCat = value;
    if (value === '__new__') {
        const entered = window.prompt('Enter new category / subheader name:');
        if (entered === null) {
            renderDashList(); // reset select back to previous value
            return;
        }
        newCat = entered.trim();
        if (!newCat) {
            renderDashList();
            return;
        }
    }

    const cats = getOrderedCategories(cachedDashList);
    target.category = newCat || null;
    if (newCat && !cats.includes(newCat)) {
        cats.push(newCat);
    }
    await persistCurrentOrder(cats);
}

export async function moveCategory(category: string, delta: number): Promise<void> {
    const cats = getOrderedCategories(cachedDashList);
    const idx = cats.indexOf(category);
    const newIdx = idx + delta;
    if (idx < 0 || newIdx < 0 || newIdx >= cats.length) return;
    const [moved] = cats.splice(idx, 1);
    cats.splice(newIdx, 0, moved);
    await persistCurrentOrder(cats);
}

export async function renameCategoryPrompt(oldCategory: string): Promise<void> {
    const entered = window.prompt('Rename category / subheader:', oldCategory);
    if (entered === null) return;
    const newCategory = entered.trim();
    if (newCategory === oldCategory) return;

    try {
        await DashboardService.renameCategory(oldCategory, newCategory);
        await loadList();
    } catch (err) {
        console.error('Failed to rename category:', err);
        if (typeof window.pwToast === 'function') window.pwToast('Failed to rename category.', 'error');
    }
}

function renderDashCard(d: IDashboard, idxInCat: number, totalInCat: number, allCategories: string[], favs: string[]): string {
    const wc = d.widgets?.length || 0;
    const ago = timeAgo(d.updatedAt || '');
    const isFav = favs.includes(d.id);
    const canEdit = !!(window as any).pwCanEditDashboard;
    const catKey = normalizeCategory(d.category);
    const clickAttr = isOrganizeMode ? '' : `onclick="location.href='/plswk/dashboards/${d.id}/${slugify(d.name)}'"`;
    const dragAttrs = canEdit ? `draggable="true" data-dash-id="${escAttr(d.id)}" data-category="${escAttr(catKey)}"` : `data-dash-id="${escAttr(d.id)}" data-category="${escAttr(catKey)}"`;

    let organizeBar = '';
    if (isOrganizeMode && canEdit) {
        const catOptions = [
            `<option value="" ${!catKey ? 'selected' : ''}>(No category)</option>`,
            ...allCategories.map(c => `<option value="${escAttr(c)}" ${catKey === c ? 'selected' : ''}>${(window as any).esc(c)}</option>`),
            `<option value="__new__">+ New category...</option>`
        ].join('');

        organizeBar = `<div class="dash-organize-bar" onclick="event.stopPropagation()">
            <div class="flex items-center gap-1">
                <i class="fas fa-grip-vertical text-slate-500 mr-1 text-xs" title="Drag to reorder"></i>
                <button class="btn-ghost btn-sm !px-2 !py-1" onclick="moveDashInCategory('${d.id}', -1)" ${idxInCat === 0 ? 'disabled style="opacity:0.35;pointer-events:none"' : ''} title="Move earlier"><i class="fas fa-arrow-left text-[0.65rem]"></i></button>
                <button class="btn-ghost btn-sm !px-2 !py-1" onclick="moveDashInCategory('${d.id}', 1)" ${idxInCat >= totalInCat - 1 ? 'disabled style="opacity:0.35;pointer-events:none"' : ''} title="Move later"><i class="fas fa-arrow-right text-[0.65rem]"></i></button>
            </div>
            <select class="dash-organize-select" onchange="setDashCategory('${d.id}', this.value)" title="Assign category">
                ${catOptions}
            </select>
        </div>`;
    }

    return `<div class="dash-card ${isOrganizeMode ? 'organize-mode' : ''}" ${dragAttrs} ${clickAttr}>
        <div style="display:flex;align-items:center;gap:0.6rem;margin-bottom:0.75rem">
            <div style="width:36px;height:36px;border-radius:10px;background:rgba(56,189,248,0.1);display:flex;align-items:center;justify-content:center;flex-shrink:0">
                <i class="fas fa-th-large" style="color:#38bdf8;font-size:1rem"></i>
            </div>
            <div style="flex:1;min-width:0"><div class="dash-card-title">${(window as any).esc(d.name)}</div></div>
            <button class="btn-icon ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); toggleFavoriteDash('${d.id}')" title="Favorite" style="display:${(window as any).pwCanEditFavorites ? 'flex' : 'none'}">
                <i class="${isFav ? 'fas' : 'far'} fa-star" style="color:${isFav ? '#fbbf24' : 'inherit'}"></i>
            </button>
        </div>
        <div class="dash-card-desc">${(window as any).esc(d.description || 'No description')}</div>
        <div class="dash-card-meta">
            <span><i class="fas fa-puzzle-piece" style="margin-right:0.3rem"></i>${wc} widget${wc !== 1 ? 's' : ''} · ${ago}</span>
            <div class="dash-card-actions" onclick="event.stopPropagation()" style="display:${canEdit ? 'flex' : 'none'}">
                <button class="btn-ghost btn-sm" onclick="location.href='/plswk/dashboards/${d.id}/${slugify(d.name)}?edit=true'"><i class="fas fa-pen"></i></button>
                <button class="btn-ghost btn-sm btn-danger" onclick="deleteDash('${d.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>
        ${organizeBar}
    </div>`;
}

function bindDashDragAndDrop(container: HTMLElement): void {
    if (!(window as any).pwCanEditDashboard) return;

    const clearDropIndicators = () => {
        container.querySelectorAll('.drag-over-before, .drag-over-after, .drag-over-grid').forEach(el => {
            el.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-grid');
        });
    };

    const moveDraggedCard = async (sourceId: string, targetCategory: string, targetId?: string, insertAfter: boolean = false) => {
        if (sourceId === targetId) return;
        const cats = getOrderedCategories(cachedDashList);
        const sourceIdx = cachedDashList.findIndex(d => d.id === sourceId);
        if (sourceIdx < 0) return;

        const [moved] = cachedDashList.splice(sourceIdx, 1);
        moved.category = targetCategory || null;
        if (targetCategory && !cats.includes(targetCategory)) {
            cats.push(targetCategory);
        }

        if (targetId) {
            const targetIdx = cachedDashList.findIndex(d => d.id === targetId);
            if (targetIdx >= 0) {
                cachedDashList.splice(insertAfter ? targetIdx + 1 : targetIdx, 0, moved);
            } else {
                cachedDashList.push(moved);
            }
        } else {
            cachedDashList.push(moved);
        }

        await persistCurrentOrder(cats);
    };

    container.querySelectorAll<HTMLElement>('.dash-card[draggable="true"]').forEach(card => {
        card.addEventListener('dragstart', (e: DragEvent) => {
            const targetEl = e.target as HTMLElement | null;
            if (targetEl && (targetEl.tagName === 'SELECT' || targetEl.tagName === 'INPUT' || targetEl.tagName === 'BUTTON')) {
                e.preventDefault();
                return;
            }
            draggedDashId = card.dataset.dashId || null;
            if (!draggedDashId) return;
            card.classList.add('dragging');
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', draggedDashId);
            }
        });

        card.addEventListener('dragend', () => {
            draggedDashId = null;
            card.classList.remove('dragging');
            clearDropIndicators();
        });

        card.addEventListener('dragover', (e: DragEvent) => {
            if (!draggedDashId || draggedDashId === card.dataset.dashId) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            clearDropIndicators();
            const rect = card.getBoundingClientRect();
            const after = e.clientX > rect.left + rect.width / 2;
            card.classList.add(after ? 'drag-over-after' : 'drag-over-before');
        });

        card.addEventListener('drop', (e: DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const sourceId = draggedDashId || e.dataTransfer?.getData('text/plain');
            const targetId = card.dataset.dashId;
            const targetCategory = card.dataset.category || '';
            const after = card.classList.contains('drag-over-after');
            clearDropIndicators();
            if (sourceId && targetId && sourceId !== targetId) {
                moveDraggedCard(sourceId, targetCategory, targetId, after);
            }
        });
    });

    container.querySelectorAll<HTMLElement>('.dash-category-grid').forEach(grid => {
        grid.addEventListener('dragover', (e: DragEvent) => {
            if (!draggedDashId) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            if ((e.target as HTMLElement) === grid) {
                clearDropIndicators();
                grid.classList.add('drag-over-grid');
            }
        });

        grid.addEventListener('dragleave', (e: DragEvent) => {
            if (e.target === grid) grid.classList.remove('drag-over-grid');
        });

        grid.addEventListener('drop', (e: DragEvent) => {
            e.preventDefault();
            const sourceId = draggedDashId || e.dataTransfer?.getData('text/plain');
            const targetCategory = grid.dataset.category || '';
            clearDropIndicators();
            if (sourceId) {
                moveDraggedCard(sourceId, targetCategory);
            }
        });
    });
}

function renderDashList(): void {
    const g = document.getElementById('dashGrid')!, e = document.getElementById('emptyDashboards')!;
    if (!cachedDashList || cachedDashList.length === 0) {
        g.style.display = 'none';
        e.style.display = 'flex';
        return;
    }
    g.style.display = '';
    e.style.display = 'none';

    const favs = (window as any).pw_fav.get('pw_fav_dashboards');
    const canEdit = !!(window as any).pwCanEditDashboard;
    const allCategories = getOrderedCategories(cachedDashList);
    const hasCategories = allCategories.length > 0;

    if (!hasCategories && !isOrganizeMode) {
        g.className = 'grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5';
        g.innerHTML = cachedDashList
            .map((d, idx) => renderDashCard(d, idx, cachedDashList.length, allCategories, favs))
            .join('');
        bindDashDragAndDrop(g);
        return;
    }

    g.className = 'flex flex-col gap-7';

    const sections: Array<{ key: string; label: string; isNamed: boolean; items: IDashboard[] }> = [];
    for (const cat of allCategories) {
        sections.push({
            key: cat,
            label: cat,
            isNamed: true,
            items: cachedDashList.filter(d => normalizeCategory(d.category) === cat)
        });
    }
    const uncategorized = cachedDashList.filter(d => !normalizeCategory(d.category));
    if (uncategorized.length > 0) {
        sections.push({
            key: '',
            label: hasCategories ? 'Other' : 'Dashboards',
            isNamed: false,
            items: uncategorized
        });
    }

    g.innerHTML = sections.map((sec) => {
        const catIdx = sec.isNamed ? allCategories.indexOf(sec.key) : -1;
        const headerControls = (isOrganizeMode && canEdit && sec.isNamed)
            ? `<div class="flex items-center gap-1">
                <button class="btn-ghost btn-sm !px-2 !py-1" onclick="moveCategory('${escAttr(sec.key).replace(/'/g, "\\'")}', -1)" ${catIdx <= 0 ? 'disabled style="opacity:0.35;pointer-events:none"' : ''} title="Move section up"><i class="fas fa-chevron-up text-[0.65rem]"></i></button>
                <button class="btn-ghost btn-sm !px-2 !py-1" onclick="moveCategory('${escAttr(sec.key).replace(/'/g, "\\'")}', 1)" ${catIdx >= allCategories.length - 1 ? 'disabled style="opacity:0.35;pointer-events:none"' : ''} title="Move section down"><i class="fas fa-chevron-down text-[0.65rem]"></i></button>
                <button class="btn-ghost btn-sm !px-2 !py-1" onclick="renameCategoryPrompt('${escAttr(sec.key).replace(/'/g, "\\'")}')" title="Rename section"><i class="fas fa-pen text-[0.65rem]"></i></button>
            </div>`
            : '';

        const cardsHtml = sec.items
            .map((d, idx) => renderDashCard(d, idx, sec.items.length, allCategories, favs))
            .join('');

        return `<section class="dash-category-section" data-category-section="${escAttr(sec.key)}">
            <div class="dash-category-header">
                <h3 class="dash-category-title">${(window as any).esc(sec.label)}</h3>
                ${headerControls}
            </div>
            <div class="dash-category-grid" data-category="${escAttr(sec.key)}">
                ${cardsHtml}
            </div>
        </section>`;
    }).join('');

    bindDashDragAndDrop(g);
}

export async function loadList(): Promise<void> {
    const pageHeader = document.getElementById('pageHeader'); if (pageHeader) pageHeader.style.display = '';
    document.getElementById('dashMode')!.style.display = 'none';
    document.getElementById('listMode')!.style.display = '';
    updateOrganizeButton();
    const list = await DashboardService.fetchDashboardList();
    cachedDashList = list || [];
    populateCategoryDatalist(cachedDashList);
    renderDashList();
}

export function toggleFavoriteDash(id: string): void {
    let favs = (window as any).pw_fav.get('pw_fav_dashboards');
    if (favs.includes(id)) favs = favs.filter((x: string) => x !== id);
    else favs.push(id);
    (window as any).pw_fav.set('pw_fav_dashboards', favs);
    
    // Refresh UI
    if (document.getElementById('listMode')!.style.display !== 'none') renderDashList();
    else {
        const btn = document.getElementById('btnFavDash');
        if (btn) {
            const isFav = favs.includes(id);
            btn.classList.toggle('active', isFav);
            btn.querySelector('i')!.className = (isFav ? 'fas' : 'far') + ' fa-star';
            btn.querySelector('i')!.style.color = isFav ? '#fbbf24' : '';
        }
    }
}

export function createDashboard(): void {
    const catInput = document.getElementById('newDashCategory') as HTMLInputElement | null;
    if (catInput) catInput.value = '';
    document.getElementById('createModal')!.style.display = 'flex';
    document.getElementById('newDashName')!.focus();
}
export async function confirmCreate(): Promise<void> {
    const name = (document.getElementById('newDashName') as HTMLInputElement).value.trim();
    if (!name) return;
    const desc = (document.getElementById('newDashDesc') as HTMLInputElement).value;
    const category = (document.getElementById('newDashCategory') as HTMLInputElement | null)?.value.trim() || '';
    const d = await DashboardService.createDashboard(name, desc, category);
    location.href = `/plswk/dashboards/${d.id}/${slugify(d.name)}?edit=true`;
}
export async function deleteDash(id: string): Promise<void> {
    if (!await window.pwConfirm('Delete this dashboard?', 'Delete Dashboard')) return;
    await DashboardService.deleteDashboard(id);
    loadList();
}

// ── DASHBOARD VIEW ────────────────────────────────────────────────────────
export async function showDashboard(): Promise<void> {
    const pageHeader = document.getElementById('pageHeader'); if (pageHeader) pageHeader.style.display = 'none';
    document.getElementById('listMode')!.style.display = 'none';
    document.getElementById('dashMode')!.style.display = '';
    document.getElementById('dashTitleView')!.textContent = DashboardStore.dashboard!.name;
    (document.getElementById('dashTitle') as HTMLInputElement).value = DashboardStore.dashboard!.name;
    const descView = document.getElementById('dashDescView');
    if (descView) descView.textContent = DashboardStore.dashboard!.description || 'No description';
    const descInput = document.getElementById('dashDesc') as HTMLInputElement;
    if (descInput) descInput.value = DashboardStore.dashboard!.description || '';
    const catView = document.getElementById('dashCategoryView');
    const catVal = normalizeCategory(DashboardStore.dashboard!.category);
    if (catView) {
        catView.textContent = catVal;
        catView.style.display = catVal ? '' : 'none';
    }
    const sep = document.getElementById('dashBreadcrumbSep'); if (sep) sep.style.display = '';
    
    // Init favorite star
    const favs = (window as any).pw_fav.get('pw_fav_dashboards');
    const isFav = favs.includes(DashboardStore.dashboard!.id);
    const btn = document.getElementById('btnFavDash');
    if (btn) {
        btn.classList.toggle('active', isFav);
        btn.querySelector('i')!.className = (isFav ? 'fas' : 'far') + ' fa-star';
        btn.querySelector('i')!.style.color = isFav ? '#fbbf24' : '';
        btn.style.display = (window as any).pwCanEditFavorites ? 'flex' : 'none';
    }
    const keysUsed = new Set<string>();
    if (DashboardStore.dashboard?.widgets) {
        DashboardStore.dashboard.widgets.forEach((w: any) => {
            if (w.config?.keys) w.config.keys.forEach((k: string) => keysUsed.add(k));
            if (w.config?.key) keysUsed.add(w.config.key);
            if (w.config?.rules) {
                w.config.rules.forEach((r: any) => {
                    if (r.telemetryKeys) r.telemetryKeys.forEach((k: string) => keysUsed.add(k));
                    if (r.telemetryKey) keysUsed.add(r.telemetryKey);
                });
            }
            if (w.config?.animationRules) {
                w.config.animationRules.forEach((r: any) => {
                    if (r.telemetryKeys) r.telemetryKeys.forEach((k: string) => keysUsed.add(k));
                    if (r.telemetryKey) keysUsed.add(r.telemetryKey);
                });
            }
        });
    }

    if (keysUsed.size > 0) {
        try {
            const neededMeta = await DashboardService.fetchAvailableTelemetries(Array.from(keysUsed));
            const existing = (window as any).allKeys || [];
            const merged = [...existing];
            neededMeta.forEach((m: any) => {
                if (!merged.some(x => x.key === m.key)) merged.push(m);
            });
            (window as any).allKeys = merged;
        } catch (e) { }
    }
    initGrid();
    if (DashboardStore.dashboard!.widgets?.length) {
        (window as any).renderAllWidgets();
        if (DashboardStore.grid && !DashboardStore.isEditing) {
            DashboardStore.grid.setStatic(true);
        }
        setTimeout(() => {
            if ((window as any).updateAllSvgAnimations) {
                (window as any).updateAllSvgAnimations();
            }
        }, 100);
    }
    else document.getElementById('emptyDash')!.style.display = 'flex';
    startPolling();
}

export function initGrid(): void {
    if (DashboardStore.grid) DashboardStore.grid.destroy(false);
    DashboardStore.grid = (window as any).GridStack.init({
        column: 12,
        columnOpts: { breakpoints: [{ w: 768, c: 1 }] },
        cellHeight: 80,
        margin: 8,
        staticGrid: false,
        float: true
    }, '#dashGrid2');
    DashboardStore.grid.on('resizestop', function (_event: Event, el: HTMLElement) {
        const id = el.getAttribute('gs-id');
        if (id && DashboardStore.charts[id]) {
            setTimeout(() => DashboardStore.charts[id].windowResize(), 50);
        }
    });
}

export function enterEditMode(): void {
    DashboardStore.isEditing = true;
    if (DashboardStore.grid) { DashboardStore.grid.setStatic(false); }
    document.getElementById('dashTitle')!.style.display = ''; document.getElementById('dashTitleView')!.style.display = 'none';
    const descInput = document.getElementById('dashDesc');
    const descView = document.getElementById('dashDescView');
    if (descInput) descInput.style.display = '';
    if (descView) descView.style.display = 'none';
    document.getElementById('btnEdit')!.style.display = 'none';
    document.getElementById('btnSave')!.style.display = ''; document.getElementById('btnCancel')!.style.display = ''; document.getElementById('btnAddWidget')!.style.display = '';
    document.querySelectorAll('.widget-actions').forEach(e => (e as HTMLElement).style.display = 'flex');
    document.getElementById('emptyDash')!.style.display = DashboardStore.dashboard!.widgets?.length ? 'none' : 'flex';
    // Raise bg layer above grid so SVG widgets can be dragged
    const bgLayer = document.getElementById('scadaBg');
    if (bgLayer) bgLayer.classList.add('edit-mode');
    document.querySelectorAll('.scada-point').forEach(el => {
        el.classList.add('edit-mode');
        const wid = (el as HTMLElement).dataset.wid;
        const w = DashboardStore.dashboard!.widgets!.find((x: any) => x.id === wid);
        if (w) (window as any).initScadaPointDrag(el as HTMLElement, w);
    });
    document.querySelectorAll('.scada-svg-widget').forEach(el => {
        el.classList.add('edit-mode');
        const wid = (el as HTMLElement).dataset.wid;
        const w = DashboardStore.dashboard!.widgets!.find((x: any) => x.id === wid);
        if (w) (window as any).initSvgWidgetDrag(el as HTMLElement, w);
    });
}

export function cancelEdit(): void { location.href = `/plswk/dashboards/${DashboardStore.dashboard!.id}/${slugify(DashboardStore.dashboard!.name)}`; }

export async function saveDashboard(): Promise<void> {
    DashboardStore.dashboard!.name = (document.getElementById('dashTitle') as HTMLInputElement).value.trim() || DashboardStore.dashboard!.name;
    const descInput = document.getElementById('dashDesc') as HTMLInputElement;
    if (descInput) {
        DashboardStore.dashboard!.description = descInput.value.trim();
    }
    const r = DashboardStore.dashTw ? DashboardStore.dashTw.getRange() : {};
    DashboardStore.dashboard!.timewindow = { mode: r.mode || 'realtime', realtimeMs: r.realtimeMs || 3600000 };
    // Sync widget positions from grid
    const items = DashboardStore.grid.getGridItems();
    items.forEach((el: HTMLElement) => {
        const wid = el.getAttribute('gs-id');
        const w = DashboardStore.dashboard!.widgets!.find((x: any) => x.id === wid);
        if (w) { w.x = parseInt(el.getAttribute('gs-x') || '0') || 0; w.y = parseInt(el.getAttribute('gs-y') || '0') || 0; w.w = parseInt(el.getAttribute('gs-w') || '6') || 6; w.h = parseInt(el.getAttribute('gs-h') || '4') || 4; }
    });
    // Note: scada-point positions are already synced to config by the drag handler's onUp
    await DashboardService.saveDashboard(DashboardStore.dashboard);
    location.href = `/plswk/dashboards/${DashboardStore.dashboard!.id}/${slugify(DashboardStore.dashboard!.name)}`;
}

// ── POLLING ──────────────────────────────────────────────────────────────
export function startPolling(): void { 
    if (DashboardStore.pollTimer) {
        if (typeof DashboardStore.pollTimer === 'function') {
            DashboardStore.pollTimer(); // unsubscribe
        } else {
            clearInterval(DashboardStore.pollTimer);
        }
    } 
    
    if (!DashboardStore.dashboard?.widgets) return;

    const allKeys = new Set<string>();
    DashboardStore.dashboard.widgets.forEach((w: any) => {
        if (w.type === 'timeseries' || w.type === 'scada-point') {
            if (w.config?.keys) w.config.keys.forEach((k: string) => allKeys.add(k));
        } else if (w.type === 'background-svg') {
            if (w.config?.animationRules) {
                w.config.animationRules.forEach((r: any) => {
                    if (r.telemetryKeys) r.telemetryKeys.forEach((k: string) => allKeys.add(k));
                    if (r.telemetryKey) allKeys.add(r.telemetryKey);
                });
            }
        }
    });

    DashboardStore.pollTimer = DashboardService.listenToLiveUpdates(Array.from(allKeys), (newData) => {
        if (!DashboardStore.dashboard?.widgets) return;
        
        DashboardStore.dashboard.widgets.forEach((w: any) => {
            if (w.type === 'timeseries' && (!DashboardStore.dashTw || DashboardStore.dashTw.mode === 'realtime')) {
                if ((window as any).appendTimeseriesData) {
                    (window as any).appendTimeseriesData(w, newData);
                }
            }
        });

        if ((window as any).updateAllScadaPointsWithData) {
            (window as any).updateAllScadaPointsWithData(newData);
        }
        
        if ((window as any).updateAllSvgAnimations) {
            (window as any).updateAllSvgAnimations(newData);
        }
    });
}
export function refreshAllWidgets(): void {
    if (!DashboardStore.dashboard?.widgets) return;
    DashboardStore.dashboard.widgets.forEach((w: any) => {
        if (w.type === 'timeseries') {
            const body = document.getElementById('wb_' + w.id);
            if (body) {
                (window as any).renderTimeseries(w, body, w.config || {});
            }
        }
        // LatestValuesWidget and SingleValueWidget handle their own initial fetch in Preact
    });
    (window as any).updateAllScadaPoints();
    if ((window as any).updateAllSvgAnimations) {
        (window as any).updateAllSvgAnimations();
    }
}

// ── HELPERS ──────────────────────────────────────────────────────────────
// esc() and friendlyName() are provided by base.js
export function keyName(key: string): string { const parts = key.split('_'); return parts.length > 2 ? parts.slice(1, -1).join(' ') : key; }
export function hexToRgba(hex: string, a: number): string { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return `rgba(${r},${g},${b},${a})`; }
export function timeAgo(isoStr: string): string {
    if (!isoStr) return '';
    const diff = Date.now() - new Date(isoStr).getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' min ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' hr ago';
    return Math.floor(diff / 86400000) + ' days ago';
}

export function slugify(text: string): string {
    return text.toString().toLowerCase()
        .replace(/\s+/g, '-')           // Replace spaces with -
        .replace(/[^\w\-]+/g, '')       // Remove all non-word chars
        .replace(/\-\-+/g, '-')         // Replace multiple - with single -
        .replace(/^-+/, '')             // Trim - from start of text
        .replace(/-+$/, '');            // Trim - from end of text
}

export function updateHistoryLiveValue(key: string, value: any): void {
    if (typeof (window as any).currentHistoryKey !== 'undefined' && (window as any).currentHistoryKey === key) {
        const hlv = document.getElementById('chartLiveValue');
        if (hlv && document.getElementById('historyModal')?.style.display === 'flex') {
            hlv.textContent = value;
        }
    }
}

// Keep exporting globally for older scripts and Razor pages until they are converted to ES Modules
Object.assign(window, {
    initDashboards, loadList, toggleFavoriteDash, createDashboard, confirmCreate, deleteDash,
    toggleOrganizeMode, moveDashInCategory, setDashCategory, moveCategory, renameCategoryPrompt,
    showDashboard, initGrid, enterEditMode, cancelEdit, saveDashboard, startPolling, refreshAllWidgets,
    keyName, hexToRgba, timeAgo, slugify, updateHistoryLiveValue, api, token, COLORS, DashboardStore, DashboardService
});

// Deprecated Global Accessors (to be removed once all files use DashboardStore directly)
Object.defineProperties(window, {
    grid: { get: () => DashboardStore.grid, set: (v) => { DashboardStore.grid = v; }, configurable: true },
    dashboard: { get: () => DashboardStore.dashboard, set: (v) => { DashboardStore.dashboard = v; }, configurable: true },
    isEditing: { get: () => DashboardStore.isEditing, set: (v) => { DashboardStore.isEditing = v; }, configurable: true },
    charts: { get: () => DashboardStore.charts, set: (v) => { DashboardStore.charts = v; }, configurable: true },
    pollTimer: { get: () => DashboardStore.pollTimer, set: (v) => { DashboardStore.pollTimer = v; }, configurable: true },
    pendingSvgContent: { get: () => DashboardStore.pendingSvgContent, set: (v) => { DashboardStore.pendingSvgContent = v; }, configurable: true },
    selectedType: { get: () => DashboardStore.selectedType, set: (v) => { DashboardStore.selectedType = v; }, configurable: true },
    editingWidgetId: { get: () => DashboardStore.editingWidgetId, set: (v) => { DashboardStore.editingWidgetId = v; }, configurable: true },
    activeKeyOrder: { get: () => DashboardStore.activeKeyOrder, set: (v) => { DashboardStore.activeKeyOrder = v; }, configurable: true },
    isKeySelectorOpen: { get: () => DashboardStore.isKeySelectorOpen, set: (v) => { DashboardStore.isKeySelectorOpen = v; }, configurable: true },
    dashTw: { get: () => DashboardStore.dashTw, set: (v) => { DashboardStore.dashTw = v; }, configurable: true },
    pendingRenders: { get: () => DashboardStore.pendingRenders, set: (_v) => { /* noop */ }, configurable: true }
});
