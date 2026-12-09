import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { apiGet, apiPost, apiDelete, notify, confirmAction } from '../../lib';
import { Modal } from '../../components/ui';
import type { Customer, MeterReplacement, Tenant } from './types';

export interface TenantsTabProps {
    tenants: Tenant[];
    customers: Customer[];
    onChanged: () => Promise<void>;
}

const EMPTY_TENANT = { id: '', name: '', meterKey: '', customerId: '' };
const EMPTY_REPLACEMENT = { replacedAt: '', oldFinalKwh: '', newStartKwh: '', note: '' };

export function TenantsTab({ tenants, customers, onChanged }: TenantsTabProps) {
    const [showDialog, setShowDialog] = useState(false);
    const [newTenant, setNewTenant] = useState(EMPTY_TENANT);

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [editingMeterKey, setEditingMeterKey] = useState('');
    const [editingCustomerId, setEditingCustomerId] = useState('');

    const [expandedReplacementTenantId, setExpandedReplacementTenantId] = useState<string | null>(null);
    const [replacements, setReplacements] = useState<Record<string, MeterReplacement[]>>({});
    const [newReplacement, setNewReplacement] = useState(EMPTY_REPLACEMENT);

    const customerOptions = (
        <>
            <option value="">{t('bill_no_customer')}</option>
            {customers.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
            ))}
        </>
    );

    const fetchReplacements = async (tenantId: string) => {
        try {
            const data = await apiGet<MeterReplacement[]>('/plswk/api/billing/meter-replacements', {
                params: { tenantId },
            });
            setReplacements(prev => ({ ...prev, [tenantId]: data ?? [] }));
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleAddTenant = async (e: Event) => {
        e.preventDefault();
        if (!newTenant.id.trim() || !newTenant.name.trim() || !newTenant.meterKey.trim()) return;
        try {
            await apiPost('/plswk/api/billing/tenants', {
                id: newTenant.id.trim(),
                name: newTenant.name.trim(),
                meterKey: newTenant.meterKey.trim(),
                customerId: newTenant.customerId || null,
            });
            setNewTenant(EMPTY_TENANT);
            setShowDialog(false);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleSaveTenantEdit = async (id: string) => {
        if (!editingName.trim() || !editingMeterKey.trim()) return;
        try {
            await apiPost('/plswk/api/billing/tenants', {
                id,
                name: editingName.trim(),
                meterKey: editingMeterKey.trim(),
                customerId: editingCustomerId || null,
            });
            setEditingId(null);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleDeleteTenant = async (id: string) => {
        if (!(await confirmAction(`${t('bill_remove_tenant_confirm')} ${id}?`))) return;
        try {
            await apiDelete(`/plswk/api/billing/tenants/${encodeURIComponent(id)}`);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleAddReplacement = async (tenantId: string, e: Event) => {
        e.preventDefault();
        if (!newReplacement.replacedAt) return;
        const replacedAtMs = new Date(newReplacement.replacedAt).getTime();
        if (isNaN(replacedAtMs)) return;
        try {
            await apiPost('/plswk/api/billing/meter-replacements', {
                tenantId,
                replacedAt: replacedAtMs,
                oldFinalKwh: newReplacement.oldFinalKwh ? parseFloat(newReplacement.oldFinalKwh) : null,
                newStartKwh: newReplacement.newStartKwh ? parseFloat(newReplacement.newStartKwh) : null,
                note: newReplacement.note || null,
            });
            setNewReplacement(EMPTY_REPLACEMENT);
            await fetchReplacements(tenantId);
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleDeleteReplacement = async (tenantId: string, id: number) => {
        if (!(await confirmAction(t('bill_remove_event_confirm')))) return;
        try {
            await apiDelete(`/plswk/api/billing/meter-replacements/${id}`);
            await fetchReplacements(tenantId);
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    return (
        <>
            <div class="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden">
                <div class="px-6 py-4 border-b border-slate-700 bg-black/15 flex items-center justify-between gap-4">
                    <h3 class="font-bold text-slate-50 text-base">
                        {t('bill_metered_tenants_title')}
                        <span class="ml-2 text-xs text-slate-400 font-medium">{tenants.length}</span>
                    </h3>
                    <button
                        type="button"
                        onClick={() => setShowDialog(true)}
                        class="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors"
                    >
                        <i class="fas fa-plus mr-1.5"></i>{t('bill_new_tenant')}
                    </button>
                </div>
                <div class="max-h-[640px] overflow-y-auto">
                    {tenants.length === 0 ? (
                        <div class="p-16 text-center text-slate-500">{t('bill_no_tenants')}</div>
                    ) : (
                        <table class="lv-table text-sm">
                            <thead>
                                <tr>
                                    <th>{t('bill_tenant_id')}</th>
                                    <th>{t('bill_display_name')}</th>
                                    <th>{t('bill_influx_key')}</th>
                                    <th>{t('bill_customer')}</th>
                                    <th class="text-right">{t('bill_actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {tenants.map(ten => {
                                    const isEditing = ten.id === editingId;
                                    const isExpanded = expandedReplacementTenantId === ten.id;
                                    const tenantReplacements = replacements[ten.id] ?? [];
                                    return (
                                        <Fragment key={ten.id}>
                                            <tr>
                                                <td class="font-mono text-slate-300">{ten.id}</td>
                                                <td class="text-slate-100 font-bold">
                                                    {isEditing ? (
                                                        <input
                                                            type="text"
                                                            value={editingName}
                                                            onInput={(e) =>
                                                                setEditingName(
                                                                    (e.target as HTMLInputElement).value
                                                                )
                                                            }
                                                            class="form-input w-full"
                                                        />
                                                    ) : (
                                                        ten.name
                                                    )}
                                                </td>
                                                <td class="text-sky-400 font-mono text-xs">
                                                    {isEditing ? (
                                                        <input
                                                            type="text"
                                                            value={editingMeterKey}
                                                            onInput={(e) =>
                                                                setEditingMeterKey(
                                                                    (e.target as HTMLInputElement).value
                                                                )
                                                            }
                                                            class="form-input w-full font-mono"
                                                        />
                                                    ) : (
                                                        ten.meterKey
                                                    )}
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <select
                                                            value={editingCustomerId}
                                                            onChange={(e) =>
                                                                setEditingCustomerId(
                                                                    (e.target as HTMLSelectElement).value
                                                                )
                                                            }
                                                            class="form-select w-full max-w-[180px]"
                                                        >
                                                            {customerOptions}
                                                        </select>
                                                    ) : ten.customerId ? (
                                                        <span class="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400">
                                                            <i class="fas fa-user text-[0.6rem]"></i>
                                                            {ten.customerName || ten.customerId}
                                                        </span>
                                                    ) : (
                                                        <span class="text-xs text-amber-400/80 italic">
                                                            {t('bill_unassigned')}
                                                        </span>
                                                    )}
                                                </td>
                                                <td class="text-right">
                                                    <div class="flex justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            title={t('bill_meter_replacements')}
                                                            onClick={() => {
                                                                const next = isExpanded ? null : ten.id;
                                                                setExpandedReplacementTenantId(next);
                                                                if (next) void fetchReplacements(next);
                                                            }}
                                                            class={`p-1 px-2.5 rounded text-xs font-semibold transition-colors ${
                                                                isExpanded
                                                                    ? 'bg-orange-500/20 text-orange-400'
                                                                    : 'bg-orange-500/5 text-orange-400/60 hover:bg-orange-500/15'
                                                            }`}
                                                        >
                                                            <i class="fas fa-exchange-alt"></i>
                                                        </button>
                                                        {isEditing ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleSaveTenantEdit(ten.id)}
                                                                    class="p-1 px-2.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 text-xs font-semibold transition-colors"
                                                                >
                                                                    <i class="fas fa-check"></i>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingId(null)}
                                                                    class="p-1 px-2.5 rounded bg-slate-700/40 text-slate-300 hover:bg-slate-700/60 text-xs font-semibold transition-colors"
                                                                >
                                                                    <i class="fas fa-times"></i>
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingId(ten.id);
                                                                        setEditingName(ten.name);
                                                                        setEditingMeterKey(ten.meterKey);
                                                                        setEditingCustomerId(ten.customerId || '');
                                                                    }}
                                                                    class="p-1 px-2.5 rounded bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 text-xs font-semibold transition-colors"
                                                                >
                                                                    <i class="fas fa-edit"></i>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteTenant(ten.id)}
                                                                    class="p-1 px-2.5 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 text-xs font-semibold transition-colors"
                                                                >
                                                                    <i class="fas fa-trash-alt"></i>
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                            {isExpanded && (
                                                <tr>
                                                    <td colSpan={5} class="p-0">
                                                        <div class="mx-4 mb-3 border border-orange-500/20 rounded-xl bg-orange-500/[0.03] overflow-hidden">
                                                            <div class="px-4 py-2.5 bg-orange-500/10 border-b border-orange-500/15 flex items-center justify-between">
                                                                <span class="text-[0.72rem] font-bold text-orange-400 uppercase tracking-wider">
                                                                    <i class="fas fa-exchange-alt mr-1.5"></i>
                                                                    {t('bill_meter_replacements')} — {ten.name}
                                                                </span>
                                                                <span class="text-[0.65rem] text-orange-400/60">
                                                                    {tenantReplacements.length} {t('bill_recorded')}
                                                                </span>
                                                            </div>

                                                            {tenantReplacements.length > 0 ? (
                                                                <table class="w-full text-xs">
                                                                    <thead>
                                                                        <tr class="text-[0.62rem] text-slate-500 uppercase tracking-wider border-b border-white/5">
                                                                            <th class="px-4 py-2 text-left">
                                                                                {t('bill_new_meter_start')}
                                                                            </th>
                                                                            <th class="px-4 py-2 text-right">
                                                                                {t('bill_old_final_kwh')}
                                                                            </th>
                                                                            <th class="px-4 py-2 text-right">
                                                                                {t('bill_new_start_kwh')}
                                                                            </th>
                                                                            <th class="px-4 py-2 text-left">
                                                                                {t('bill_note')}
                                                                            </th>
                                                                            <th class="px-4 py-2"></th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {tenantReplacements.map(r => (
                                                                            <tr
                                                                                key={r.id}
                                                                                class="border-b border-white/5 hover:bg-white/[0.02]"
                                                                            >
                                                                                <td class="px-4 py-2 font-mono text-slate-300">
                                                                                    {new Date(r.replacedAt).toLocaleString()}
                                                                                </td>
                                                                                <td class="px-4 py-2 text-right font-mono text-slate-400">
                                                                                    {r.oldFinalKwh != null
                                                                                        ? r.oldFinalKwh.toFixed(2)
                                                                                        : '–'}
                                                                                </td>
                                                                                <td class="px-4 py-2 text-right font-mono text-slate-400">
                                                                                    {r.newStartKwh != null
                                                                                        ? r.newStartKwh.toFixed(2)
                                                                                        : '–'}
                                                                                </td>
                                                                                <td class="px-4 py-2 text-slate-500 italic">
                                                                                    {r.note || '–'}
                                                                                </td>
                                                                                <td class="px-4 py-2 text-right">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            handleDeleteReplacement(
                                                                                                ten.id,
                                                                                                r.id
                                                                                            )
                                                                                        }
                                                                                        class="p-1 px-2 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 text-xs font-semibold transition-colors"
                                                                                        title={t('bill_remove_event')}
                                                                                    >
                                                                                        <i class="fas fa-trash-alt"></i>
                                                                                    </button>
                                                                                </td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            ) : (
                                                                <div class="px-4 py-3 text-xs text-slate-600 italic">
                                                                    {t('bill_no_replacements')}
                                                                </div>
                                                            )}

                                                            <form
                                                                onSubmit={(e) => handleAddReplacement(ten.id, e)}
                                                                class="px-4 py-3 border-t border-orange-500/10 flex flex-wrap items-end gap-3"
                                                            >
                                                                <div class="flex flex-col gap-1">
                                                                    <label class="text-[0.62rem] font-bold text-slate-500 uppercase tracking-wide">
                                                                        {t('bill_new_meter_start')} *
                                                                    </label>
                                                                    <input
                                                                        type="datetime-local"
                                                                        required
                                                                        value={newReplacement.replacedAt}
                                                                        onInput={(e) =>
                                                                            setNewReplacement(p => ({
                                                                                ...p,
                                                                                replacedAt: (e.target as HTMLInputElement).value,
                                                                            }))
                                                                        }
                                                                        class="form-input text-xs py-1.5"
                                                                    />
                                                                </div>
                                                                <div class="flex flex-col gap-1">
                                                                    <label class="text-[0.62rem] font-bold text-slate-500 uppercase tracking-wide">
                                                                        {t('bill_old_final_kwh')}
                                                                    </label>
                                                                    <input
                                                                        type="number"
                                                                        step="0.001"
                                                                        min="0"
                                                                        value={newReplacement.oldFinalKwh}
                                                                        onInput={(e) =>
                                                                            setNewReplacement(p => ({
                                                                                ...p,
                                                                                oldFinalKwh: (e.target as HTMLInputElement).value,
                                                                            }))
                                                                        }
                                                                        placeholder="e.g. 98751.2"
                                                                        class="form-input text-xs py-1.5 font-mono w-32"
                                                                    />
                                                                </div>
                                                                <div class="flex flex-col gap-1">
                                                                    <label class="text-[0.62rem] font-bold text-slate-500 uppercase tracking-wide">
                                                                        {t('bill_new_start_kwh')}
                                                                    </label>
                                                                    <input
                                                                        type="number"
                                                                        step="0.001"
                                                                        min="0"
                                                                        value={newReplacement.newStartKwh}
                                                                        onInput={(e) =>
                                                                            setNewReplacement(p => ({
                                                                                ...p,
                                                                                newStartKwh: (e.target as HTMLInputElement).value,
                                                                            }))
                                                                        }
                                                                        placeholder="e.g. 0.0"
                                                                        class="form-input text-xs py-1.5 font-mono w-32"
                                                                    />
                                                                </div>
                                                                <div class="flex flex-col gap-1 flex-1 min-w-[160px]">
                                                                    <label class="text-[0.62rem] font-bold text-slate-500 uppercase tracking-wide">
                                                                        {t('bill_note')}
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={newReplacement.note}
                                                                        onInput={(e) =>
                                                                            setNewReplacement(p => ({
                                                                                ...p,
                                                                                note: (e.target as HTMLInputElement).value,
                                                                            }))
                                                                        }
                                                                        placeholder="e.g. Serial #OLD → #NEW"
                                                                        class="form-input text-xs py-1.5"
                                                                    />
                                                                </div>
                                                                <button
                                                                    type="submit"
                                                                    class="py-1.5 px-4 rounded-lg bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 text-xs font-bold transition-colors shrink-0"
                                                                >
                                                                    <i class="fas fa-plus mr-1"></i>
                                                                    {t('bill_record')}
                                                                </button>
                                                            </form>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>

            <Modal
                open={showDialog}
                onClose={() => setShowDialog(false)}
                title={t('bill_new_tenant')}
            >
                <form onSubmit={handleAddTenant} class="flex flex-col gap-4">
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_tenant_id')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newTenant.id}
                            onInput={(e) =>
                                setNewTenant({ ...newTenant, id: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. tenant_101"
                            class="form-input font-mono"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_display_name')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newTenant.name}
                            onInput={(e) =>
                                setNewTenant({ ...newTenant, name: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. Apartment 3B (Miller)"
                            class="form-input"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_meter_key')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newTenant.meterKey}
                            onInput={(e) =>
                                setNewTenant({ ...newTenant, meterKey: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. dev-meter1_energy-active-kwh"
                            class="form-input font-mono"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer')}
                        </label>
                        <select
                            value={newTenant.customerId}
                            onChange={(e) =>
                                setNewTenant({
                                    ...newTenant,
                                    customerId: (e.target as HTMLSelectElement).value,
                                })
                            }
                            class="form-select"
                        >
                            {customerOptions}
                        </select>
                    </div>
                    <div class="flex justify-end gap-2 mt-2">
                        <button
                            type="button"
                            onClick={() => setShowDialog(false)}
                            class="px-4 py-2 rounded-lg bg-slate-700/50 text-slate-300 text-xs font-bold hover:bg-slate-700 transition-colors"
                        >
                            {t('cancel')}
                        </button>
                        <button
                            type="submit"
                            class="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors"
                        >
                            <i class="fas fa-plus mr-1.5"></i>{t('bill_add_tenant_btn')}
                        </button>
                    </div>
                </form>
            </Modal>
        </>
    );
}
