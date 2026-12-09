import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { apiGet, notify } from '../../lib';
import { Modal, PageLoader } from '../../components/ui';
import { formatKwh, formatMoney } from './types';
import type { CustomerGroup, Invoice, InvoiceLineItem, OcppBillingMessage, TariffConfig } from './types';

export interface InvoicesTabProps {
    invoices: Invoice[];
    loading: boolean;
    selectedYear: number;
    selectedMonth: number;
    tariffs: TariffConfig;
    onYearChange: (year: number) => void;
    onMonthChange: (month: number) => void;
    onPrintInvoice: (invoice: Invoice) => void;
}

export function InvoicesTab({
    invoices,
    loading,
    selectedYear,
    selectedMonth,
    tariffs,
    onYearChange,
    onMonthChange,
    onPrintInvoice,
}: InvoicesTabProps) {
    const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
    const [receiptItem, setReceiptItem] = useState<InvoiceLineItem | null>(null);
    const [receiptMessages, setReceiptMessages] = useState<OcppBillingMessage[]>([]);
    const [loadingReceipt, setLoadingReceipt] = useState(false);

    const openOcppReceipt = async (item: InvoiceLineItem) => {
        if (!item.transactionId) return;
        setReceiptItem(item);
        setReceiptMessages([]);
        setLoadingReceipt(true);
        try {
            const msgs = await apiGet<OcppBillingMessage[]>(
                `/plswk/api/billing/transactions/${item.transactionId}/ocpp-messages`
            );
            setReceiptMessages(Array.isArray(msgs) ? msgs : []);
        } catch (err) {
            console.error('Failed to load OCPP messages:', err);
            notify.error('Failed to load OCPP messages.');
        } finally {
            setLoadingReceipt(false);
        }
    };

    const copyText = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            notify.success('Copied to clipboard.');
        } catch {
            notify.error('Copy failed.');
        }
    };

    const downloadReceiptJson = () => {
        if (!receiptItem?.transactionId) return;
        const blob = new Blob([JSON.stringify(receiptMessages, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ocpp-tx-${receiptItem.transactionId}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const formatPayload = (raw: string): string => {
        try {
            return JSON.stringify(JSON.parse(raw), null, 2);
        } catch {
            return raw;
        }
    };

    const customerGroups = useMemo<CustomerGroup[]>(() => {
        const map = new Map<string, CustomerGroup>();
        for (const inv of invoices) {
            const key = inv.customerId ?? '__unassigned__';
            let g = map.get(key);
            if (!g) {
                g = {
                    key,
                    customerId: inv.customerId,
                    customerName: inv.customerName,
                    customerAddress: inv.customerAddress,
                    customerEmail: inv.customerEmail,
                    invoices: [],
                    totalKwh: 0,
                    energyCost: 0,
                    baseFee: 0,
                    totalCost: 0,
                };
                map.set(key, g);
            }
            g.invoices.push(inv);
            g.totalKwh += inv.totalKwh;
            g.energyCost += inv.energyCost;
            g.baseFee += inv.baseFee;
            g.totalCost += inv.totalCost;
        }
        return Array.from(map.values()).sort((a, b) => {
            if (a.customerId === null) return 1;
            if (b.customerId === null) return -1;
            return a.customerName.localeCompare(b.customerName);
        });
    }, [invoices]);

    const grandTotal = customerGroups.reduce((sum, g) => sum + g.totalCost, 0);
    const grandKwh = customerGroups.reduce((sum, g) => sum + g.totalKwh, 0);

    return (
        <div class="flex flex-col gap-5">
            {/* Period picker + totals */}
            <div class="glass p-5 rounded-xl border border-slate-700/60 flex flex-wrap items-center justify-between gap-4 print:hidden">
                <div class="flex items-center gap-3">
                    <div>
                        <label class="text-[0.65rem] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                            {t('bill_billing_period')}
                        </label>
                        <div class="flex items-center gap-2">
                            <select
                                value={selectedYear}
                                onChange={(e) => onYearChange(parseInt((e.target as HTMLSelectElement).value, 10))}
                                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-400 font-semibold"
                            >
                                {[2024, 2025, 2026, 2027].map(y => (
                                    <option key={y} value={y}>{y}</option>
                                ))}
                            </select>
                            <select
                                value={selectedMonth}
                                onChange={(e) => onMonthChange(parseInt((e.target as HTMLSelectElement).value, 10))}
                                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-400 font-semibold"
                            >
                                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                    <option key={m} value={m}>
                                        {new Date(2000, m - 1).toLocaleString('default', { month: 'long' })}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>

                <div class="flex items-center gap-6">
                    <div class="text-right">
                        <span class="text-[0.65rem] font-bold text-slate-400 uppercase tracking-wider block">
                            {t('bill_consumption')}
                        </span>
                        <span class="text-sm font-bold text-slate-100 font-mono">{formatKwh(grandKwh)}</span>
                    </div>
                    <div class="text-right">
                        <span class="text-[0.65rem] font-bold text-slate-400 uppercase tracking-wider block">
                            {t('bill_grand_total')}
                        </span>
                        <span class="text-lg font-black text-sky-400 font-mono">{formatMoney(grandTotal)}</span>
                    </div>
                    <div class="text-right border-l border-slate-700/60 pl-6">
                        <span class="text-[0.65rem] font-bold text-slate-400 uppercase tracking-wider block">
                            {t('bill_standard_tariff')}
                        </span>
                        <span class="text-xs font-semibold text-slate-300 font-mono">
                            {tariffs.ratePerKwh.toFixed(2)} €/kWh · {tariffs.baseMonthlyFee.toFixed(2)} € {t('bill_base')}
                        </span>
                    </div>
                </div>
            </div>

            {loading ? (
                <PageLoader label={t('loading')} />
            ) : customerGroups.length === 0 ? (
                <div class="p-16 text-center text-slate-500 font-medium bg-slate-800 border border-slate-700 rounded-xl">
                    {t('bill_no_records')}
                </div>
            ) : (
                <>
                    {/* Per-customer summary cards */}
                    <div>
                        <h3 class="text-[0.7rem] font-bold text-slate-400 uppercase tracking-wider mb-2">
                            {t('bill_per_customer_summary')}
                        </h3>
                        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                            {customerGroups.map(g => (
                                <div key={g.key} class="glass rounded-xl border border-slate-700/60 p-4 flex flex-col gap-2">
                                    <div class="flex items-start justify-between gap-2">
                                        <div class="min-w-0">
                                            <div
                                                class={`font-bold text-sm truncate ${
                                                    g.customerId ? 'text-slate-100' : 'text-amber-400'
                                                }`}
                                            >
                                                {g.customerId ? g.customerName : t('bill_unassigned')}
                                            </div>
                                            <div class="text-[0.68rem] text-slate-500 truncate">
                                                {g.customerId
                                                    ? g.customerAddress || g.customerEmail || g.customerId
                                                    : t('bill_no_customer')}
                                            </div>
                                        </div>
                                        <span class="text-[0.62rem] font-bold px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-300 shrink-0">
                                            {g.invoices.length} {t('bill_invoices_count')}
                                        </span>
                                    </div>
                                    <div class="flex items-end justify-between gap-2 pt-1 border-t border-white/5">
                                        <div>
                                            <div class="text-[0.6rem] font-bold text-slate-500 uppercase tracking-wider">
                                                {t('bill_consumption')}
                                            </div>
                                            <div class="text-xs font-mono text-slate-300">{formatKwh(g.totalKwh)}</div>
                                        </div>
                                        <div class="text-right">
                                            <div class="text-[0.6rem] font-bold text-slate-500 uppercase tracking-wider">
                                                {t('bill_total_cost')}
                                            </div>
                                            <div class="text-base font-black text-sky-400 font-mono">
                                                {formatMoney(g.totalCost)}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Invoice documents per customer */}
                    {customerGroups.map(g => (
                        <div key={g.key} class="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden">
                            <div class="px-5 py-3.5 border-b border-slate-700 bg-black/20 flex flex-wrap items-center justify-between gap-3">
                                <div class="flex items-center gap-3 min-w-0">
                                    <div
                                        class={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                            g.customerId
                                                ? 'bg-sky-500/15 text-sky-400'
                                                : 'bg-amber-500/15 text-amber-400'
                                        }`}
                                    >
                                        <i class={`fas ${g.customerId ? 'fa-user' : 'fa-user-slash'} text-sm`}></i>
                                    </div>
                                    <div class="min-w-0">
                                        <div class="font-bold text-slate-50 text-sm truncate">
                                            {g.customerId ? g.customerName : t('bill_unassigned')}
                                        </div>
                                        <div class="text-[0.68rem] text-slate-500 truncate">
                                            {[g.customerAddress, g.customerEmail].filter(Boolean).join(' · ') ||
                                                g.customerId ||
                                                '—'}
                                        </div>
                                    </div>
                                </div>
                                <div class="flex items-center gap-5">
                                    <div class="text-right">
                                        <div class="text-[0.6rem] font-bold text-slate-500 uppercase tracking-wider">
                                            {t('bill_consumption')}
                                        </div>
                                        <div class="text-xs font-mono text-slate-300">{formatKwh(g.totalKwh)}</div>
                                    </div>
                                    <div class="text-right">
                                        <div class="text-[0.6rem] font-bold text-slate-500 uppercase tracking-wider">
                                            {t('bill_total_cost')}
                                        </div>
                                        <div class="text-sm font-black text-sky-400 font-mono">
                                            {formatMoney(g.totalCost)}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div class="overflow-x-auto">
                                <table class="lv-table text-sm">
                                    <thead>
                                        <tr>
                                            <th>{t('bill_invoice_no')}</th>
                                            <th>{t('bill_source')}</th>
                                            <th>{t('bill_details')}</th>
                                            <th class="text-right">{t('bill_consumption')}</th>
                                            <th class="text-right">{t('bill_energy_cost')}</th>
                                            <th class="text-right">{t('bill_base')}</th>
                                            <th class="text-right">{t('bill_total_cost')}</th>
                                            <th class="text-center print:hidden">{t('bill_action')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {g.invoices.map(inv => {
                                            const isOpen = expandedInvoiceId === inv.invoiceId;
                                            return (
                                                <Fragment key={inv.invoiceId}>
                                                    <tr>
                                                        <td class="font-mono text-[0.7rem] text-slate-400">
                                                            {inv.invoiceId}
                                                        </td>
                                                        <td>
                                                            <div class="flex items-center gap-1.5 flex-wrap">
                                                                <span
                                                                    class={`inline-block text-[0.68rem] font-bold px-2 py-0.5 rounded-full ${
                                                                        inv.source === 'ev'
                                                                            ? 'bg-amber-400/10 text-amber-400'
                                                                            : 'bg-sky-400/10 text-sky-400'
                                                                    }`}
                                                                >
                                                                    {inv.source === 'ev'
                                                                        ? t('bill_ev_charging')
                                                                        : t('bill_tenant_meter')}
                                                                </span>
                                                                {inv.replacementCount > 0 && (
                                                                    <span
                                                                        class="inline-flex items-center gap-1 text-[0.65rem] font-bold px-1.5 py-0.5 rounded-full bg-orange-500/15 text-orange-400"
                                                                        title={t('bill_meter_replaced_title')}
                                                                    >
                                                                        <i class="fas fa-exchange-alt"></i>
                                                                        {inv.replacementCount}× {t('bill_replaced_badge')}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td
                                                            class="text-slate-400 font-mono text-[0.7rem] max-w-[220px] truncate"
                                                            title={inv.details}
                                                        >
                                                            {inv.details}
                                                        </td>
                                                        <td class="text-right font-mono text-slate-100 font-semibold">
                                                            {formatKwh(inv.totalKwh)}
                                                        </td>
                                                        <td class="text-right font-mono text-slate-300">
                                                            {formatMoney(inv.energyCost)}
                                                        </td>
                                                        <td class="text-right font-mono text-slate-400">
                                                            {formatMoney(inv.baseFee)}
                                                        </td>
                                                        <td class="text-right font-mono text-sky-400 font-bold">
                                                            {formatMoney(inv.totalCost)}
                                                        </td>
                                                        <td class="text-center print:hidden">
                                                            <div class="flex items-center justify-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setExpandedInvoiceId(
                                                                            isOpen ? null : inv.invoiceId
                                                                        )
                                                                    }
                                                                    class={`py-1 px-2.5 rounded text-xs font-semibold transition-colors ${
                                                                        isOpen
                                                                            ? 'bg-sky-500/20 text-sky-300'
                                                                            : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                                                                    }`}
                                                                    title={
                                                                        isOpen
                                                                            ? t('bill_hide_items')
                                                                            : t('bill_show_items')
                                                                    }
                                                                >
                                                                    <i
                                                                        class={`fas ${
                                                                            isOpen ? 'fa-chevron-up' : 'fa-list-ul'
                                                                        } mr-1`}
                                                                    ></i>
                                                                    {inv.transactionCount}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onPrintInvoice(inv)}
                                                                    class="py-1 px-2.5 rounded bg-slate-700 text-slate-200 text-xs font-semibold hover:bg-slate-600 transition-colors"
                                                                    title={t('bill_print_btn')}
                                                                >
                                                                    <i class="fas fa-file-invoice"></i>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                    {isOpen && (
                                                        <tr>
                                                            <td colSpan={8} class="p-0">
                                                                <div class="mx-4 mb-3 border border-sky-500/20 rounded-xl bg-sky-500/[0.03] overflow-hidden">
                                                                    <div class="px-4 py-2 bg-sky-500/10 border-b border-sky-500/15 flex items-center justify-between">
                                                                        <span class="text-[0.7rem] font-bold text-sky-400 uppercase tracking-wider">
                                                                            <i class="fas fa-list-ul mr-1.5"></i>
                                                                            {t('bill_line_items')}
                                                                        </span>
                                                                        <span class="text-[0.65rem] text-sky-400/70">
                                                                            {inv.lineItems.length} {t('bill_items')}
                                                                        </span>
                                                                    </div>
                                                                    {inv.lineItems.length === 0 ? (
                                                                        <div class="px-4 py-3 text-xs text-slate-600 italic">
                                                                            {t('bill_no_line_items')}
                                                                        </div>
                                                                    ) : (
                                                                        <table class="w-full text-xs">
                                                                            <thead>
                                                                                <tr class="text-[0.6rem] text-slate-500 uppercase tracking-wider border-b border-white/5">
                                                                                    <th class="px-4 py-2 text-left">
                                                                                        {t('bill_date')}
                                                                                    </th>
                                                                                    <th class="px-4 py-2 text-left">
                                                                                        {t('bill_desc')}
                                                                                    </th>
                                                                                    <th class="px-4 py-2 text-left">
                                                                                        {t('bill_token_id')}
                                                                                    </th>
                                                                                    <th class="px-4 py-2 text-right">
                                                                                        {t('bill_quantity')}
                                                                                    </th>
                                                                                    <th class="px-4 py-2 text-right">
                                                                                        {t('bill_unit_price')}
                                                                                    </th>
                                                                                    <th class="px-4 py-2 text-right">
                                                                                        {t('bill_amount')}
                                                                                    </th>
                                                                                    {inv.source === 'ev' && (
                                                                                        <th class="px-4 py-2 text-center print:hidden">
                                                                                            OCPP
                                                                                        </th>
                                                                                    )}
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {inv.lineItems.map((li, i) => (
                                                                                    <tr
                                                                                        key={i}
                                                                                        class="border-b border-white/5 hover:bg-white/[0.02]"
                                                                                    >
                                                                                        <td class="px-4 py-1.5 font-mono text-slate-400 whitespace-nowrap">
                                                                                            {li.date}
                                                                                        </td>
                                                                                        <td class="px-4 py-1.5 text-slate-200">
                                                                                            {li.description}
                                                                                        </td>
                                                                                        <td class="px-4 py-1.5 font-mono text-slate-500">
                                                                                            {li.idTag}
                                                                                        </td>
                                                                                        <td class="px-4 py-1.5 text-right font-mono text-slate-300">
                                                                                            {li.quantity.toFixed(3)}{' '}
                                                                                            {li.unit}
                                                                                        </td>
                                                                                        <td class="px-4 py-1.5 text-right font-mono text-slate-500">
                                                                                            {li.unitPrice.toFixed(2)} €
                                                                                        </td>
                                                                                        <td class="px-4 py-1.5 text-right font-mono font-semibold text-slate-100">
                                                                                            {formatMoney(li.amount)}
                                                                                        </td>
                                                                                        {inv.source === 'ev' && (
                                                                                            <td class="px-4 py-1.5 text-center print:hidden">
                                                                                                {li.transactionId ? (
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => void openOcppReceipt(li)}
                                                                                                        class={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[0.65rem] font-bold transition-colors ${
                                                                                                            li.hasSignedReceipt
                                                                                                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25'
                                                                                                                : (li.ocppMessageCount ?? 0) > 0
                                                                                                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25'
                                                                                                                  : 'bg-slate-800 text-slate-500 border border-slate-700 hover:text-slate-300'
                                                                                                        }`}
                                                                                                        title={
                                                                                                            li.hasSignedReceipt
                                                                                                                ? `TX #${li.transactionId} · Signed receipt (${li.ocppMessageCount ?? 0} messages)`
                                                                                                                : `TX #${li.transactionId} · ${li.ocppMessageCount ?? 0} OCPP message(s)`
                                                                                                        }
                                                                                                    >
                                                                                                        <i
                                                                                                            class={`fas ${
                                                                                                                li.hasSignedReceipt
                                                                                                                    ? 'fa-shield-alt'
                                                                                                                    : 'fa-file-code'
                                                                                                            }`}
                                                                                                        ></i>
                                                                                                        <span>
                                                                                                            #{li.transactionId}
                                                                                                            {(li.ocppMessageCount ?? 0) > 0
                                                                                                                ? ` (${li.ocppMessageCount})`
                                                                                                                : ''}
                                                                                                        </span>
                                                                                                    </button>
                                                                                                ) : (
                                                                                                    <span class="text-slate-600">—</span>
                                                                                                )}
                                                                                            </td>
                                                                                        )}
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                        </table>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ))}
                </>
            )}

            <Modal
                open={receiptItem !== null}
                onClose={() => setReceiptItem(null)}
                title={receiptItem ? `OCPP Receipt · TX #${receiptItem.transactionId}` : 'OCPP Receipt'}
                subtitle={receiptItem ? `${receiptItem.description} · ${receiptItem.date}` : undefined}
            >
                <div class="space-y-3 text-xs">
                    {loadingReceipt ? (
                        <div class="py-8 text-center text-slate-400">
                            <i class="fas fa-spinner fa-spin mr-2"></i>
                            {t('loading')}
                        </div>
                    ) : receiptMessages.length === 0 ? (
                        <div class="py-6 text-center text-slate-500 italic">
                            No OCPP messages archived for this transaction.
                        </div>
                    ) : (
                        <>
                            <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                                <span class="text-slate-400">
                                    {receiptMessages.length} archived OCPP message(s)
                                </span>
                                <button
                                    type="button"
                                    onClick={downloadReceiptJson}
                                    class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold border border-slate-700 transition-colors"
                                >
                                    <i class="fas fa-download"></i>
                                    <span>JSON</span>
                                </button>
                            </div>

                            <div class="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                                {receiptMessages.map(msg => (
                                    <div
                                        key={msg.id}
                                        class="rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden"
                                    >
                                        <div class="px-3 py-2 bg-slate-800/70 flex items-center justify-between gap-2">
                                            <div class="flex items-center gap-2 min-w-0">
                                                <span class="font-bold text-sky-300 font-mono">{msg.action}</span>
                                                {msg.hasSignature && (
                                                    <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[0.62rem] font-bold">
                                                        <i class="fas fa-shield-alt"></i>
                                                        Signed
                                                    </span>
                                                )}
                                                <span class="text-[0.65rem] text-slate-400 font-mono truncate">
                                                    {msg.chargepointId} #{msg.connectorId}
                                                </span>
                                            </div>
                                            <span class="text-[0.65rem] text-slate-400 font-mono shrink-0">
                                                {msg.timestamp}
                                            </span>
                                        </div>

                                        {msg.signedData && (
                                            <div class="p-3 border-b border-slate-800 bg-emerald-950/20 space-y-1.5">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-[0.65rem] font-bold uppercase tracking-wider text-emerald-400">
                                                        Digital Signature / SignedData
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => void copyText(msg.signedData!)}
                                                        class="text-[0.65rem] font-bold text-emerald-300 hover:text-emerald-200 flex items-center gap-1"
                                                    >
                                                        <i class="fas fa-copy"></i>
                                                        Copy
                                                    </button>
                                                </div>
                                                <pre class="text-[0.68rem] font-mono text-emerald-200/90 bg-slate-950/70 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap break-all">
                                                    {msg.signedData}
                                                </pre>
                                            </div>
                                        )}

                                        <div class="p-3 space-y-1.5">
                                            <div class="flex items-center justify-between">
                                                <span class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-500">
                                                    Raw OCPP Payload
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => void copyText(msg.rawPayload)}
                                                    class="text-[0.65rem] font-bold text-slate-400 hover:text-sky-300 flex items-center gap-1"
                                                >
                                                    <i class="fas fa-copy"></i>
                                                    Copy
                                                </button>
                                            </div>
                                            <pre class="text-[0.68rem] font-mono text-slate-300 bg-slate-950/70 p-2 rounded-lg overflow-x-auto max-h-48">
                                                {formatPayload(msg.rawPayload)}
                                            </pre>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </Modal>
        </div>
    );
}
