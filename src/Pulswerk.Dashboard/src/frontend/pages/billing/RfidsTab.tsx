import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { apiPost, apiDelete, notify, confirmAction } from '../../lib';
import { Modal } from '../../components/ui';
import type { Customer, RfidMapping } from './types';

export interface RfidsTabProps {
    rfids: RfidMapping[];
    customers: Customer[];
    onChanged: () => Promise<void>;
}

export function RfidsTab({ rfids, customers, onChanged }: RfidsTabProps) {
    const [showDialog, setShowDialog] = useState(false);
    const [newRfid, setNewRfid] = useState({ idTag: '', userName: '', customerId: '' });
    const [editingTag, setEditingTag] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [editingCustomerId, setEditingCustomerId] = useState('');

    const customerOptions = (
        <>
            <option value="">{t('bill_no_customer')}</option>
            {customers.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
            ))}
        </>
    );

    const handleAdd = async (e: Event) => {
        e.preventDefault();
        if (!newRfid.idTag.trim() || !newRfid.userName.trim()) return;
        try {
            await apiPost('/plswk/api/billing/rfid', {
                idTag: newRfid.idTag.trim(),
                userName: newRfid.userName.trim(),
                customerId: newRfid.customerId || null,
            });
            setNewRfid({ idTag: '', userName: '', customerId: '' });
            setShowDialog(false);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleSaveEdit = async (idTag: string) => {
        if (!editingName.trim()) return;
        try {
            await apiPost('/plswk/api/billing/rfid', {
                idTag,
                userName: editingName.trim(),
                customerId: editingCustomerId || null,
            });
            setEditingTag(null);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleDelete = async (idTag: string) => {
        if (!(await confirmAction(`${t('bill_remove_rfid_confirm')} ${idTag}?`))) return;
        try {
            await apiDelete(`/plswk/api/billing/rfid/${encodeURIComponent(idTag)}`);
            await onChanged();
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
                        {t('bill_registered_cards')}
                        <span class="ml-2 text-xs text-slate-400 font-medium">{rfids.length}</span>
                    </h3>
                    <button
                        type="button"
                        onClick={() => setShowDialog(true)}
                        class="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors"
                    >
                        <i class="fas fa-plus mr-1.5"></i>{t('bill_new_rfid')}
                    </button>
                </div>
                <div class="max-h-[640px] overflow-y-auto">
                    {rfids.length === 0 ? (
                        <div class="p-16 text-center text-slate-500">{t('bill_no_rfid')}</div>
                    ) : (
                        <table class="lv-table text-sm">
                            <thead>
                                <tr>
                                    <th>{t('bill_token_id')}</th>
                                    <th>{t('bill_user_name')}</th>
                                    <th>{t('bill_customer')}</th>
                                    <th class="text-right">{t('bill_actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rfids.map(r => {
                                    const isEditing = r.idTag === editingTag;
                                    return (
                                        <tr key={r.idTag}>
                                            <td class="font-mono font-bold text-sky-400">{r.idTag}</td>
                                            <td class="text-slate-100">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingName}
                                                        onInput={(e) =>
                                                            setEditingName((e.target as HTMLInputElement).value)
                                                        }
                                                        class="form-input w-full max-w-[200px]"
                                                    />
                                                ) : (
                                                    r.userName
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
                                                        class="form-select w-full max-w-[200px]"
                                                    >
                                                        {customerOptions}
                                                    </select>
                                                ) : r.customerId ? (
                                                    <span class="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400">
                                                        <i class="fas fa-user text-[0.6rem]"></i>
                                                        {r.customerName || r.customerId}
                                                    </span>
                                                ) : (
                                                    <span class="text-xs text-amber-400/80 italic">
                                                        {t('bill_unassigned')}
                                                    </span>
                                                )}
                                            </td>
                                            <td class="text-right">
                                                <div class="flex justify-end gap-1.5">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSaveEdit(r.idTag)}
                                                                class="p-1 px-2.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 text-xs font-semibold transition-colors"
                                                            >
                                                                <i class="fas fa-check"></i>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingTag(null)}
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
                                                                    setEditingTag(r.idTag);
                                                                    setEditingName(r.userName);
                                                                    setEditingCustomerId(r.customerId || '');
                                                                }}
                                                                class="p-1 px-2.5 rounded bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 text-xs font-semibold transition-colors"
                                                            >
                                                                <i class="fas fa-edit"></i>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDelete(r.idTag)}
                                                                class="p-1 px-2.5 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 text-xs font-semibold transition-colors"
                                                            >
                                                                <i class="fas fa-trash-alt"></i>
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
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
                title={t('bill_new_rfid')}
            >
                <form onSubmit={handleAdd} class="flex flex-col gap-4">
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_rfid_token')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newRfid.idTag}
                            onInput={(e) =>
                                setNewRfid({ ...newRfid, idTag: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. 04A1B2C3"
                            class="form-input font-mono"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_owner_name')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newRfid.userName}
                            onInput={(e) =>
                                setNewRfid({ ...newRfid, userName: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. John Doe"
                            class="form-input"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer')}
                        </label>
                        <select
                            value={newRfid.customerId}
                            onChange={(e) =>
                                setNewRfid({ ...newRfid, customerId: (e.target as HTMLSelectElement).value })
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
                            <i class="fas fa-plus mr-1.5"></i>{t('bill_add_mapping')}
                        </button>
                    </div>
                </form>
            </Modal>
        </>
    );
}
