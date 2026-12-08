import { createPortal } from 'preact/compat';
import { t } from '../../i18n';
import { useEscapeKey } from '../../hooks';
import { formatMoney } from './types';
import type { Invoice } from './types';

export interface InvoicePrintModalProps {
    invoice: Invoice | null;
    onClose: () => void;
}

export function InvoicePrintModal({ invoice, onClose }: InvoicePrintModalProps) {
    useEscapeKey(invoice !== null, onClose);

    if (invoice === null || typeof document === 'undefined') {
        return null;
    }

    return createPortal(
        <div
            class="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[100] p-4 print:static print:bg-transparent print:p-0 print:block"
            onClick={onClose}
        >
            <div
                class="bg-slate-800 border border-slate-700 rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-8 text-slate-100 flex flex-col gap-6 print:border-none print:bg-transparent print:p-0 print:text-black print:max-h-none print:overflow-visible"
                onClick={(e) => e.stopPropagation()}
            >
                <div class="flex justify-between items-start border-b border-slate-700/60 pb-5 print:border-black print:pb-2">
                    <div>
                        <h2 class="text-xl font-extrabold text-slate-50 print:text-black print:text-2xl">
                            {t('bill_invoice_header')}
                        </h2>
                        <p class="text-xs text-slate-400 mt-1 print:text-black font-mono">
                            {t('bill_invoice_no')}: {invoice.invoiceId}
                        </p>
                        <p class="text-xs text-slate-400 mt-0.5 print:text-black font-mono">
                            {t('bill_invoice_date')}: {new Date().toLocaleDateString()} · {t('bill_invoice_period')}: {invoice.billingPeriod}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        class="text-slate-400 hover:text-slate-200 print:hidden"
                    >
                        <i class="fas fa-times text-xl"></i>
                    </button>
                </div>

                <div class="grid grid-cols-2 gap-4 bg-black/10 p-4 rounded-lg border border-slate-700/40 print:bg-transparent print:border-none print:p-0">
                    <div>
                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider block print:text-black">
                            {t('bill_billed_to')}
                        </span>
                        <strong class="text-slate-100 text-base mt-1 block print:text-black">
                            {invoice.customerId ? invoice.customerName : t('bill_unassigned')}
                        </strong>
                        {invoice.customerAddress && (
                            <span class="text-xs text-slate-400 block whitespace-pre-line print:text-black">
                                {invoice.customerAddress}
                            </span>
                        )}
                        {invoice.customerEmail && (
                            <span class="text-xs text-slate-400 font-mono block print:text-black">
                                {invoice.customerEmail}
                            </span>
                        )}
                    </div>
                    <div class="text-right">
                        <span class="text-[0.68rem] font-bold text-slate-400 uppercase tracking-wider block print:text-black">
                            {t('bill_acc_type')}
                        </span>
                        <span class="text-sm font-semibold text-slate-200 mt-1 block print:text-black">
                            {invoice.source === 'ev' ? t('bill_ev_charging') : t('bill_tenant_meter')}
                        </span>
                        <span class="text-xs text-slate-500 font-mono block print:text-black">
                            {invoice.details}
                        </span>
                    </div>
                </div>

                <table class="w-full border-collapse text-sm text-slate-200 print:text-black">
                    <thead>
                        <tr class="text-left text-[0.68rem] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-700 print:border-black print:text-black">
                            <th class="py-2">{t('bill_date')}</th>
                            <th class="py-2">{t('bill_desc')}</th>
                            <th class="py-2 text-right">{t('bill_quantity')}</th>
                            <th class="py-2 text-right">{t('bill_unit_price')}</th>
                            <th class="py-2 text-right">{t('bill_total')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {invoice.lineItems.map((li, i) => (
                            <tr key={i} class="border-b border-slate-700/30 print:border-gray-300">
                                <td class="py-2 font-mono text-xs whitespace-nowrap">{li.date}</td>
                                <td class="py-2">
                                    <div class="font-semibold print:text-black">{li.description}</div>
                                    <div class="text-[0.7rem] text-slate-500 font-mono print:text-black">{li.idTag}</div>
                                </td>
                                <td class="py-2 text-right font-mono">{li.quantity.toFixed(3)} {li.unit}</td>
                                <td class="py-2 text-right font-mono">{li.unitPrice.toFixed(2)} €</td>
                                <td class="py-2 text-right font-mono font-semibold">{formatMoney(li.amount)}</td>
                            </tr>
                        ))}
                        <tr class="border-b border-slate-700/30 print:border-gray-300">
                            <td class="py-3" colSpan={4}>
                                <div class="font-semibold print:text-black">{t('bill_base_service_fee')}</div>
                                <div class="text-[0.72rem] text-slate-400 print:text-black">{t('bill_grid_flatrate')}</div>
                            </td>
                            <td class="py-3 text-right font-mono font-semibold">{formatMoney(invoice.baseFee)}</td>
                        </tr>
                    </tbody>
                </table>

                <div class="flex justify-end items-center gap-6 mt-2 border-t border-slate-700/60 pt-4 print:border-black">
                    <span class="text-sm font-bold text-slate-400 print:text-black">{t('bill_total_due')}</span>
                    <span class="text-2xl font-black text-sky-400 print:text-black">{formatMoney(invoice.totalCost)}</span>
                </div>

                <div class="flex items-center justify-end gap-2 border-t border-slate-700/60 pt-4 mt-2 print:hidden">
                    <button
                        type="button"
                        onClick={onClose}
                        class="py-2 px-4 rounded-lg bg-slate-700 text-slate-200 text-xs font-semibold hover:bg-slate-600 transition-colors"
                    >
                        {t('bill_close_btn')}
                    </button>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        class="py-2 px-4 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold hover:bg-sky-400 transition-colors"
                    >
                        <i class="fas fa-print mr-1.5"></i>{t('bill_print_btn')}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}
