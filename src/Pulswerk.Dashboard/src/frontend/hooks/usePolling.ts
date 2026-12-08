import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';

export interface UsePollingOptions {
    /** Whether polling is active. Defaults to true. */
    enabled?: boolean;
    /** Whether to fetch immediately on mount / deps change. Defaults to true. */
    immediate?: boolean;
    /** Additional dependencies that restart polling and trigger a refresh. */
    deps?: readonly unknown[];
}

export interface UsePollingResult<T> {
    data: T | null;
    loading: boolean;
    error: string | null;
    refresh: () => Promise<void>;
    setData: Dispatch<StateUpdater<T | null>>;
}

/**
 * Periodically polls an async fetcher with automatic Page Visibility pause/resume,
 * unmount cleanup, and in-flight overlap prevention.
 */
export function usePolling<T>(
    fetcher: (signal: AbortSignal) => Promise<T>,
    intervalMs: number,
    options: UsePollingOptions = {}
): UsePollingResult<T> {
    const { enabled = true, immediate = true, deps = [] } = options;

    const [data, setData] = useState<T | null>(null);
    const [loading, setLoading] = useState<boolean>(enabled && immediate);
    const [error, setError] = useState<string | null>(null);

    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;

    const inFlightRef = useRef(false);
    const mountedRef = useRef(true);
    const abortRef = useRef<AbortController | null>(null);
    const hasLoadedRef = useRef(false);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
        };
    }, []);

    const execute = useCallback(async () => {
        if (inFlightRef.current) return;
        inFlightRef.current = true;

        const controller = new AbortController();
        abortRef.current = controller;

        if (!hasLoadedRef.current && mountedRef.current) {
            setLoading(true);
        }

        try {
            const result = await fetcherRef.current(controller.signal);
            if (!mountedRef.current || controller.signal.aborted) return;
            hasLoadedRef.current = true;
            setData(result);
            setError(null);
        } catch (err) {
            if (!mountedRef.current || controller.signal.aborted) return;
            const message = err instanceof Error ? err.message : String(err);
            setError(message);
        } finally {
            inFlightRef.current = false;
            if (mountedRef.current) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        if (!enabled) {
            setLoading(false);
            return;
        }

        let timerId: number | null = null;

        const clearTimer = () => {
            if (timerId !== null) {
                window.clearInterval(timerId);
                timerId = null;
            }
        };

        const startTimer = () => {
            clearTimer();
            if (intervalMs > 0) {
                timerId = window.setInterval(() => {
                    if (typeof document === 'undefined' || !document.hidden) {
                        void execute();
                    }
                }, intervalMs);
            }
        };

        const handleVisibilityChange = () => {
            if (typeof document === 'undefined') return;
            if (document.hidden) {
                clearTimer();
            } else {
                void execute();
                startTimer();
            }
        };

        if (immediate && (typeof document === 'undefined' || !document.hidden)) {
            void execute();
        }
        if (typeof document === 'undefined' || !document.hidden) {
            startTimer();
        }

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        return () => {
            clearTimer();
            abortRef.current?.abort();
            inFlightRef.current = false;
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
        };
    }, [enabled, intervalMs, immediate, execute, ...deps]);

    return {
        data,
        loading,
        error,
        refresh: execute,
        setData,
    };
}
