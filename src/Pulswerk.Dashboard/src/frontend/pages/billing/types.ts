export type BillingTab = 'invoices' | 'customers' | 'rfids' | 'tenants' | 'tariffs';

export interface TariffConfig {
    ratePerKwh: number;
    baseMonthlyFee: number;
}

export interface Customer {
    id: string;
    name: string;
    address: string | null;
    email: string | null;
    note: string | null;
}

export interface RfidMapping {
    idTag: string;
    userName: string;
    customerId: string | null;
    customerName: string | null;
}

export interface Tenant {
    id: string;
    name: string;
    meterKey: string;
    customerId: string | null;
    customerName: string | null;
}

export interface MeterReplacement {
    id: number;
    tenantId: string;
    replacedAt: number;     // unix ms
    replacedAtIso: string;  // ISO 8601
    oldFinalKwh: number | null;
    newStartKwh: number | null;
    note: string | null;
}

export interface InvoiceLineItem {
    transactionId?: number | null;
    date: string;
    description: string;
    idTag: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    amount: number;
    ocppMessageCount?: number;
    hasSignedReceipt?: boolean;
}

export interface OcppBillingMessage {
    id: number;
    transactionId: number | null;
    chargepointId: string;
    connectorId: number;
    action: string;
    messageId: string | null;
    timestamp: string;
    hasSignature: boolean;
    signedData: string | null;
    rawPayload: string;
}

export interface Invoice {
    invoiceId: string;
    source: 'ev' | 'meter';
    type: 'EV Charging' | 'Tenant Meter';
    customerId: string | null;
    customerName: string;
    customerAddress: string | null;
    customerEmail: string | null;
    details: string;
    transactionCount: number;
    totalKwh: number;
    ratePerKwh: number;
    baseFee: number;
    energyCost: number;
    totalCost: number;
    replacementCount: number;
    billingPeriod: string;
    lineItems: InvoiceLineItem[];
}

export interface InvoicesResponse {
    invoices?: Invoice[];
}

export interface CustomerGroup {
    key: string;
    customerId: string | null;
    customerName: string;
    customerAddress: string | null;
    customerEmail: string | null;
    invoices: Invoice[];
    totalKwh: number;
    energyCost: number;
    baseFee: number;
    totalCost: number;
}

export const formatMoney = (v: number): string => `${v.toFixed(2)} €`;
export const formatKwh = (v: number): string => `${v.toFixed(2)} kWh`;
