import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { apiPost, apiDelete, notify, confirmAction } from '../../lib';
import { Modal } from '../../components/ui';
import type { Customer } from './types';

export interface CustomersTabProps {
    customers: Customer[];
    onChanged: () => Promise<void>;
}

const EMPTY_CUSTOMER = { id: '', name: '', address: '', email: '', note: '' };

export function CustomersTab({ customers, onChanged }: CustomersTabProps) {
    const [showDialog, setShowDialog] = useState(false);
    const [newCustomer, setNewCustomer] = useState(EMPTY_CUSTOMER);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingCustomer, setEditingCustomer] = useState(EMPTY_CUSTOMER);

    const handleAdd = async (e: Event) => {
        e.preventDefault();
        if (!newCustomer.id.trim() || !newCustomer.name.trim()) return;
        try {
            await apiPost('/plswk/api/billing/customers', {
                id: newCustomer.id.trim(),
                name: newCustomer.name.trim(),
                address: newCustomer.address.trim() || null,
                email: newCustomer.email.trim() || null,
                note: newCustomer.note.trim() || null,
            });
            setNewCustomer(EMPTY_CUSTOMER);
            setShowDialog(false);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleSaveEdit = async () => {
        if (!editingCustomer.id || !editingCustomer.name.trim()) return;
        try {
            await apiPost('/plswk/api/billing/customers', {
                id: editingCustomer.id,
                name: editingCustomer.name.trim(),
                address: editingCustomer.address.trim() || null,
                email: editingCustomer.email.trim() || null,
                note: editingCustomer.note.trim() || null,
            });
            setEditingId(null);
            await onChanged();
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        }
    };

    const handleDelete = async (id: string) => {
        if (!(await confirmAction(t('bill_delete_customer_confirm')))) return;
        try {
            await apiDelete(`/plswk/api/billing/customers/${encodeURIComponent(id)}`);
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
                        {t('bill_customers_title')}
                        <span class="ml-2 text-xs text-slate-400 font-medium">{customers.length}</span>
                    </h3>
                    <button
                        type="button"
                        onClick={() => setShowDialog(true)}
                        class="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors"
                    >
                        <i class="fas fa-plus mr-1.5"></i>{t('bill_new_customer')}
                    </button>
                </div>
                <div class="max-h-[640px] overflow-y-auto">
                    {customers.length === 0 ? (
                        <div class="p-16 text-center text-slate-500">{t('bill_no_customers')}</div>
                    ) : (
                        <table class="lv-table text-sm">
                            <thead>
                                <tr>
                                    <th>{t('bill_customer_id')}</th>
                                    <th>{t('bill_customer_name')}</th>
                                    <th>{t('bill_customer_address')}</th>
                                    <th>{t('bill_customer_email')}</th>
                                    <th class="text-right">{t('bill_actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {customers.map(c => {
                                    const isEditing = c.id === editingId;
                                    return (
                                        <tr key={c.id}>
                                            <td class="font-mono text-sky-400 text-xs">{c.id}</td>
                                            <td class="text-slate-100 font-bold">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingCustomer.name}
                                                        onInput={(e) =>
                                                            setEditingCustomer({
                                                                ...editingCustomer,
                                                                name: (e.target as HTMLInputElement).value,
                                                            })
                                                        }
                                                        class="form-input w-full"
                                                    />
                                                ) : (
                                                    c.name
                                                )}
                                            </td>
                                            <td class="text-slate-400 text-xs">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingCustomer.address}
                                                        onInput={(e) =>
                                                            setEditingCustomer({
                                                                ...editingCustomer,
                                                                address: (e.target as HTMLInputElement).value,
                                                            })
                                                        }
                                                        class="form-input w-full"
                                                    />
                                                ) : (
                                                    c.address || '–'
                                                )}
                                            </td>
                                            <td class="text-slate-400 text-xs">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingCustomer.email}
                                                        onInput={(e) =>
                                                            setEditingCustomer({
                                                                ...editingCustomer,
                                                                email: (e.target as HTMLInputElement).value,
                                                            })
                                                        }
                                                        class="form-input w-full"
                                                    />
                                                ) : (
                                                    c.email || '–'
                                                )}
                                            </td>
                                            <td class="text-right">
                                                <div class="flex justify-end gap-1.5">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={handleSaveEdit}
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
                                                                    setEditingId(c.id);
                                                                    setEditingCustomer({
                                                                        id: c.id,
                                                                        name: c.name,
                                                                        address: c.address || '',
                                                                        email: c.email || '',
                                                                        note: c.note || '',
                                                                    });
                                                                }}
                                                                class="p-1 px-2.5 rounded bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 text-xs font-semibold transition-colors"
                                                            >
                                                                <i class="fas fa-edit"></i>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDelete(c.id)}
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
                title={t('bill_new_customer')}
            >
                <form onSubmit={handleAdd} class="flex flex-col gap-4">
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer_id')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newCustomer.id}
                            onInput={(e) =>
                                setNewCustomer({ ...newCustomer, id: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. cust_mueller"
                            class="form-input font-mono"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer_name')}
                        </label>
                        <input
                            type="text"
                            required
                            value={newCustomer.name}
                            onInput={(e) =>
                                setNewCustomer({ ...newCustomer, name: (e.target as HTMLInputElement).value })
                            }
                            placeholder="e.g. Müller GmbH"
                            class="form-input"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer_address')}
                        </label>
                        <textarea
                            rows={2}
                            value={newCustomer.address}
                            onInput={(e) =>
                                setNewCustomer({
                                    ...newCustomer,
                                    address: (e.target as HTMLTextAreaElement).value,
                                })
                            }
                            placeholder="Street 1, 12345 City"
                            class="form-input resize-none"
                        ></textarea>
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer_email')}
                        </label>
                        <input
                            type="email"
                            value={newCustomer.email}
                            onInput={(e) =>
                                setNewCustomer({ ...newCustomer, email: (e.target as HTMLInputElement).value })
                            }
                            placeholder="billing@example.com"
                            class="form-input"
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wide">
                            {t('bill_customer_note')}
                        </label>
                        <input
                            type="text"
                            value={newCustomer.note}
                            onInput={(e) =>
                                setNewCustomer({ ...newCustomer, note: (e.target as HTMLInputElement).value })
                            }
                            class="form-input"
                        />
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
                            <i class="fas fa-plus mr-1.5"></i>{t('bill_add_customer_btn')}
                        </button>
                    </div>
                </form>
            </Modal>
        </>
    );
}
