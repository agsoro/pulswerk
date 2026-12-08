import { useState, useEffect, useCallback } from 'preact/hooks';
import { apiGet } from './api';

export interface UserPermissions {
    canWriteValue: boolean;
    canAckAlarm: boolean;
    canEditDashboard: boolean;
    canEditFavorites: boolean;
    canEditConfig: boolean;
    canAccessEms: boolean;
    canAccessBilling: boolean;
    canAccessWallbox: boolean;
    canAccessHistoricalData: boolean;
    canAccessAlarms: boolean;
    canAccessLogs: boolean;
    canAccessHeartbeat: boolean;
    canAccessDashboards: boolean;
    canAccessAssets: boolean;
    canAccessTelemetry: boolean;
    canAccessConnections: boolean;
}

export interface EnabledModules {
    ems: boolean;
    billing: boolean;
    wallbox: boolean;
    historicalData: boolean;
    alarms: boolean;
    logs: boolean;
    heartbeat: boolean;
    dashboards: boolean;
    assets: boolean;
    telemetry: boolean;
    connections: boolean;
}

export interface UserIdentity {
    authenticated: boolean;
    user: string;
    name: string;
    email: string;
    groups: string[];
    isDefault: boolean;
    permissions: UserPermissions;
    modules: EnabledModules;
}

const DEFAULT_PERMISSIONS: UserPermissions = {
    canWriteValue: false,
    canAckAlarm: false,
    canEditDashboard: false,
    canEditFavorites: false,
    canEditConfig: false,
    canAccessEms: false,
    canAccessBilling: false,
    canAccessWallbox: false,
    canAccessHistoricalData: false,
    canAccessAlarms: false,
    canAccessLogs: false,
    canAccessHeartbeat: false,
    canAccessDashboards: false,
    canAccessAssets: false,
    canAccessTelemetry: false,
    canAccessConnections: false,
};

const DEFAULT_MODULES: EnabledModules = {
    ems: true,
    billing: true,
    wallbox: true,
    historicalData: true,
    alarms: true,
    logs: true,
    heartbeat: true,
    dashboards: true,
    assets: true,
    telemetry: true,
    connections: true,
};

export const FALLBACK_PUBLIC_IDENTITY: UserIdentity = {
    authenticated: false,
    user: 'Public',
    name: 'Public',
    email: '',
    groups: [],
    isDefault: false,
    permissions: { ...DEFAULT_PERMISSIONS },
    modules: { ...DEFAULT_MODULES },
};

type AuthListener = (identity: UserIdentity) => void;

let cachedIdentity: UserIdentity | null = null;
let inflightRequest: Promise<UserIdentity> | null = null;
const listeners = new Set<AuthListener>();

function normalizeIdentity(raw: Partial<UserIdentity> | null | undefined): UserIdentity {
    if (!raw) return FALLBACK_PUBLIC_IDENTITY;
    return {
        authenticated: Boolean(raw.authenticated),
        user: raw.user ?? 'Public',
        name: raw.name ?? raw.user ?? 'Public',
        email: raw.email ?? '',
        groups: Array.isArray(raw.groups) ? raw.groups : [],
        isDefault: Boolean(raw.isDefault),
        permissions: {
            ...DEFAULT_PERMISSIONS,
            ...(raw.permissions ?? {}),
        },
        modules: {
            ...DEFAULT_MODULES,
            ...(raw.modules ?? {}),
        },
    };
}

/**
 * Synchronizes legacy window globals so older scripts and E2E selectors stay in sync.
 */
export function syncWindowAuthGlobals(identity: UserIdentity): void {
    if (typeof window === 'undefined') return;
    window._currentUser = identity;
    window.pwCanWriteValue = identity.permissions.canWriteValue;
    window.pwCanAckAlarm = identity.permissions.canAckAlarm;
    window.pwCanEditDashboard = identity.permissions.canEditDashboard;
    window.pwCanEditFavorites = identity.permissions.canEditFavorites;
}

function notifyListeners(identity: UserIdentity): void {
    listeners.forEach((cb) => {
        try {
            cb(identity);
        } catch (err) {
            console.error('[auth] listener error:', err);
        }
    });
}

/**
 * Returns the currently cached user identity, or null if not yet fetched.
 */
export function getCachedIdentity(): UserIdentity | null {
    return cachedIdentity;
}

/**
 * Subscribes to identity updates. Returns an unsubscribe callback.
 */
export function subscribeAuth(cb: AuthListener): () => void {
    listeners.add(cb);
    if (cachedIdentity) {
        cb(cachedIdentity);
    }
    return () => {
        listeners.delete(cb);
    };
}

/**
 * Fetches (or returns cached) user identity from `/plswk/api/user/identity`.
 * Concurrent calls share a single in-flight request.
 * Fails closed to `FALLBACK_PUBLIC_IDENTITY` on network/API errors.
 */
export async function getUserIdentity(force: boolean = false): Promise<UserIdentity> {
    if (!force && cachedIdentity) {
        return cachedIdentity;
    }

    if (!force && inflightRequest) {
        return inflightRequest;
    }

    const request = apiGet<Partial<UserIdentity>>('/plswk/api/user/identity')
        .then((raw) => {
            const identity = normalizeIdentity(raw);
            cachedIdentity = identity;
            syncWindowAuthGlobals(identity);
            notifyListeners(identity);
            return identity;
        })
        .catch(() => {
            // Fail-closed: deny permissions when identity cannot be verified
            const fallback = FALLBACK_PUBLIC_IDENTITY;
            cachedIdentity = fallback;
            syncWindowAuthGlobals(fallback);
            notifyListeners(fallback);
            return fallback;
        })
        .finally(() => {
            if (inflightRequest === request) {
                inflightRequest = null;
            }
        });

    inflightRequest = request;
    return request;
}

export interface UseAuthResult {
    identity: UserIdentity | null;
    loading: boolean;
    permissions: UserPermissions;
    modules: EnabledModules;
    refresh: () => Promise<UserIdentity>;
}

/**
 * Preact hook providing reactive access to the current user identity, permissions, and enabled modules.
 */
export function useAuth(): UseAuthResult {
    const [identity, setIdentity] = useState<UserIdentity | null>(() => getCachedIdentity());
    const [loading, setLoading] = useState<boolean>(() => getCachedIdentity() === null);

    useEffect(() => {
        const unsub = subscribeAuth((next) => {
            setIdentity(next);
            setLoading(false);
        });

        if (!getCachedIdentity()) {
            void getUserIdentity().finally(() => setLoading(false));
        }

        return unsub;
    }, []);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            return await getUserIdentity(true);
        } finally {
            setLoading(false);
        }
    }, []);

    return {
        identity,
        loading,
        permissions: identity?.permissions ?? DEFAULT_PERMISSIONS,
        modules: identity?.modules ?? DEFAULT_MODULES,
        refresh,
    };
}
