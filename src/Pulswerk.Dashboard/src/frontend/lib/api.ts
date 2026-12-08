/**
 * Centralized typed API client for the Pulswerk Dashboard.
 * Automatically attaches ASP.NET Core antiforgery tokens on state-changing requests
 * and normalizes error responses (plain text, RFC 7807 ProblemDetails, and { success: false, error } envelopes).
 */

export class ApiError extends Error {
    public readonly status: number;
    public readonly statusText: string;
    public readonly url: string;
    public readonly body: unknown;
    public readonly code?: string;

    constructor(
        message: string,
        status: number,
        statusText: string,
        url: string,
        body?: unknown,
        code?: string
    ) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.statusText = statusText;
        this.url = url;
        this.body = body;
        this.code = code;
    }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'method'> {
    body?: unknown;
    /** Return raw response text instead of parsing JSON. */
    rawText?: boolean;
    /** Skip attaching RequestVerificationToken header. */
    skipCsrf?: boolean;
    /** Optional query parameters appended to the URL. */
    params?: Record<string, string | number | boolean | null | undefined>;
}

/**
 * Reads the ASP.NET Core antiforgery token from the DOM.
 */
export function getCsrfToken(): string {
    if (typeof document === 'undefined') return '';
    const input = document.querySelector<HTMLInputElement>(
        'input[name="__RequestVerificationToken"]'
    );
    if (input?.value) return input.value;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
    return meta?.content ?? '';
}

function appendQueryParams(
    url: string,
    params?: Record<string, string | number | boolean | null | undefined>
): string {
    if (!params) return url;
    const entries = Object.entries(params).filter(
        ([, v]) => v !== undefined && v !== null
    );
    if (entries.length === 0) return url;
    const sep = url.includes('?') ? '&' : '?';
    const qs = entries
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
    return `${url}${sep}${qs}`;
}

/**
 * Extracts a human-readable error message from a parsed error body
 * (RFC 7807 ProblemDetails, { success: false, error }, { message }, or plain text).
 */
export function extractErrorMessage(body: unknown, fallback: string): string {
    if (typeof body === 'string') {
        const trimmed = body.trim();
        return trimmed.length > 0 ? trimmed : fallback;
    }
    if (body && typeof body === 'object') {
        const rec = body as Record<string, unknown>;
        if (typeof rec.detail === 'string' && rec.detail.trim()) return rec.detail.trim();
        if (typeof rec.error === 'string' && rec.error.trim()) return rec.error.trim();
        if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
        if (typeof rec.title === 'string' && rec.title.trim()) return rec.title.trim();
        if (rec.errors && typeof rec.errors === 'object') {
            const firstKey = Object.keys(rec.errors as Record<string, unknown>)[0];
            if (firstKey) {
                const val = (rec.errors as Record<string, unknown>)[firstKey];
                if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
                if (typeof val === 'string') return val;
            }
        }
    }
    return fallback;
}

function isBodyInitPassthrough(body: unknown): body is BodyInit {
    return (
        typeof body === 'string' ||
        body instanceof FormData ||
        body instanceof Blob ||
        body instanceof ArrayBuffer ||
        body instanceof URLSearchParams ||
        ArrayBuffer.isView(body)
    );
}

/**
 * Core typed request function.
 */
export async function apiRequest<T = unknown>(
    url: string,
    method: string = 'GET',
    options: ApiRequestOptions = {}
): Promise<T> {
    const { body, rawText, skipCsrf, params, headers: customHeaders, ...rest } = options;
    const fullUrl = appendQueryParams(url, params);
    const upperMethod = method.toUpperCase();

    const headers = new Headers(customHeaders);

    if (!skipCsrf && upperMethod !== 'GET' && upperMethod !== 'HEAD') {
        const token = getCsrfToken();
        if (token && !headers.has('RequestVerificationToken')) {
            headers.set('RequestVerificationToken', token);
        }
    }

    let requestBody: BodyInit | undefined;
    if (body !== undefined && body !== null) {
        if (isBodyInitPassthrough(body)) {
            requestBody = body;
        } else {
            if (!headers.has('Content-Type')) {
                headers.set('Content-Type', 'application/json');
            }
            requestBody = JSON.stringify(body);
        }
    }

    const response = await fetch(fullUrl, {
        method: upperMethod,
        headers,
        body: requestBody,
        ...rest,
    });

    if (!response.ok) {
        let parsedBody: unknown = null;
        const contentType = response.headers.get('content-type') ?? '';
        try {
            const text = await response.text();
            if (text) {
                if (
                    contentType.includes('application/json') ||
                    contentType.includes('application/problem+json')
                ) {
                    try {
                        parsedBody = JSON.parse(text);
                    } catch {
                        parsedBody = text;
                    }
                } else {
                    try {
                        parsedBody = JSON.parse(text);
                    } catch {
                        parsedBody = text;
                    }
                }
            }
        } catch {
            parsedBody = null;
        }

        const fallback = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
        const message = extractErrorMessage(parsedBody, fallback);
        const code =
            parsedBody && typeof parsedBody === 'object' && typeof (parsedBody as Record<string, unknown>).code === 'string'
                ? ((parsedBody as Record<string, unknown>).code as string)
                : undefined;

        throw new ApiError(message, response.status, response.statusText, fullUrl, parsedBody, code);
    }

    if (response.status === 204 || response.status === 205) {
        return undefined as T;
    }

    const text = await response.text();
    if (rawText) {
        return text as unknown as T;
    }

    if (!text || text.trim() === '') {
        return undefined as T;
    }

    try {
        const parsed = JSON.parse(text) as unknown;
        if (
            parsed &&
            typeof parsed === 'object' &&
            'success' in parsed &&
            (parsed as Record<string, unknown>).success === false &&
            typeof (parsed as Record<string, unknown>).error === 'string'
        ) {
            const errMsg = ((parsed as Record<string, unknown>).error as string).trim() || 'Request failed';
            throw new ApiError(errMsg, response.status, response.statusText, fullUrl, parsed);
        }
        return parsed as T;
    } catch (err) {
        if (err instanceof ApiError) throw err;
        return text as unknown as T;
    }
}

export function apiGet<T = unknown>(
    url: string,
    options?: Omit<ApiRequestOptions, 'body'>
): Promise<T> {
    return apiRequest<T>(url, 'GET', options);
}

export function apiPost<T = unknown>(
    url: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'body'>
): Promise<T> {
    return apiRequest<T>(url, 'POST', { ...options, body });
}

export function apiPut<T = unknown>(
    url: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'body'>
): Promise<T> {
    return apiRequest<T>(url, 'PUT', { ...options, body });
}

export function apiDelete<T = unknown>(
    url: string,
    options?: ApiRequestOptions
): Promise<T> {
    return apiRequest<T>(url, 'DELETE', options);
}
