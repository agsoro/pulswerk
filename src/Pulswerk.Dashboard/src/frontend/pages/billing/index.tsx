import { useState, useEffect, useCallback } from 'preact/hooks';
import { t } from '../../i18n';
import { apiGet, notify } from '../../lib';
import { ErrorState, PageLoader, Tabs } from '../../components/ui';
import type { TabItem } from '../../components/ui';
import { InvoicesTab } from './InvoicesTab';
import { CustomersTab } from './CustomersTab';
import { RfidsTab } from './RfidsTab';
import { TenantsTab } from './TenantsTab';
import { TariffsTab } from './TariffsTab';
import { InvoicePrintModal } from './InvoicePrintModal';
import type {
    BillingTab,
    Customer,
    Invoice,
    InvoicesResponse,
    RfidMapping,
    TariffConfig,
    Tenant,
} from './types';

export function BillingPage() {
    const [activeTab, setActiveTab] = useState<BillingTab>('invoices');

    const [tariffs, setTariffs] = useState<TariffConfig>({ ratePerKwh: 0.30, baseMonthlyFee: 10.00 });
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [rfids, setRfids] = useState<RfidMapping[]>([]);
    const [tenants, setTenants] = useState<Tenant[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
    const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1);
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [invoiceLoading, setInvoiceLoading] = useState(false);
    const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState<Invoice | null>(null);

    const fetchTariffs = useCallback(async () => {
        const data = await apiGet<TariffConfig>('/plswk/api/billing/tariffs');
        if (data) setTariffs(data);
    }, []);

    const fetchCustomers = useCallback(async () => {
        const data = await apiGet<Customer[]>('/plswk/api/billing/customers');
        setCustomers(data ?? []);
    }, []);

    const fetchRfids = useCallback(async () => {
        const data = await apiGet<RfidMapping[]>('/plswk/api/billing/rfid');
        setRfids(data ?? []);
    }, []);

    const fetchTenants = useCallback(async () => {
        const data = await apiGet<Tenant[]>('/plswk/api/billing/tenants');
        setTenants(data ?? []);
    }, []);

    const loadInitialData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            await Promise.all([fetchTariffs(), fetchCustomers(), fetchRfids(), fetchTenants()]);
        } catch (err) {
            console.error(err);
            setLoadError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoading(false);
        }
    }, [fetchTariffs, fetchCustomers, fetchRfids, fetchTenants]);

    const loadInvoices = useCallback(async () => {
        setInvoiceLoading(true);
        try {
            const data = await apiGet<InvoicesResponse>('/plswk/api/billing/invoice', {
                params: { year: selectedYear, month: selectedMonth },
            });
            setInvoices(data?.invoices ?? []);
        } catch (err) {
            console.error(err);
            notify.error(err instanceof Error ? err.message : String(err));
        } finally {
            setInvoiceLoading(false);
        }
    }, [selectedYear, selectedMonth]);

    useEffect(() => {
        void loadInitialData();
    }, [loadInitialData]);

    useEffect(() => {
        if (!loading && !loadError) {
            void loadInvoices();
        }
    }, [loading, loadError, loadInvoices]);

    const handleCustomersChanged = useCallback(async () => {
        await fetchCustomers();
        await Promise.all([fetchRfids(), fetchTenants()]);
    }, [fetchCustomers, fetchRfids, fetchTenants]);

    if (loading) {
        return <PageLoader label={t('loading')} />;
    }

    if (loadError) {
        return <ErrorState message={loadError} onRetry={() => void loadInitialData()} />;
    }

    const tabItems: TabItem<BillingTab>[] = [
        { id: 'invoices', label: t('bill_monthly_invoices'), icon: 'fa-file-invoice-dollar' },
        { id: 'customers', label: t('bill_customers'), icon: 'fa-address-book' },
        { id: 'rfids', label: t('bill_rfid_cards'), icon: 'fa-id-card' },
        { id: 'tenants', label: t('bill_metered_tenants'), icon: 'fa-users' },
        { id: 'tariffs', label: t('bill_tariff_pricing'), icon: 'fa-sliders-h' },
    ];

    return (
        <div class="flex flex-col gap-6 w-full page-enter print:p-0">
            <div class="shrink-0 print:hidden">
                <Tabs items={tabItems} active={activeTab} onChange={setActiveTab} />
            </div>

            {activeTab === 'invoices' && (
                <InvoicesTab
                    invoices={invoices}
                    loading={invoiceLoading}
                    selectedYear={selectedYear}
                    selectedMonth={selectedMonth}
                    tariffs={tariffs}
                    onYearChange={setSelectedYear}
                    onMonthChange={setSelectedMonth}
                    onPrintInvoice={setSelectedInvoiceForPrint}
                />
            )}

            {activeTab === 'customers' && (
                <CustomersTab customers={customers} onChanged={handleCustomersChanged} />
            )}

            {activeTab === 'rfids' && (
                <RfidsTab rfids={rfids} customers={customers} onChanged={fetchRfids} />
            )}

            {activeTab === 'tenants' && (
                <TenantsTab tenants={tenants} customers={customers} onChanged={fetchTenants} />
            )}

            {activeTab === 'tariffs' && (
                <TariffsTab tariffs={tariffs} onUpdated={fetchTariffs} />
            )}

            <InvoicePrintModal
                invoice={selectedInvoiceForPrint}
                onClose={() => setSelectedInvoiceForPrint(null)}
            />
        </div>
    );
}

export default BillingPage;
