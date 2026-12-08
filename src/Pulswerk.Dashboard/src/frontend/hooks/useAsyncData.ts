import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';

export interface UseAsyncDataResult<T> {
    data: T | null;
    loading: boolean;
    error: string | null;
    reload: () => Promise<void>;
    setData: Dispatch<StateUpdater<T | null>>;
}

/**
 * Loads async data once on mount (and whenever `deps` change) with AbortController
 * cancellation on unmount or re-fetch.
 */
export function useAsyncData<T>(
    fetcher: (signal: AbortSignal) => Promise<T>,
    deps: readonly unknown[] = []
): UseAsyncDataResult<T> {
    const [data, setData] = useState<T | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;

    const abortRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
        };
    }, []);

    const reload = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (mountedRef.current) {
            setLoading(true);
            setError(null);
        }

        try {
            const result = await fetcherRef.current(controller.signal);
            if (!mountedRef.current || controller.signal.aborted) return;
            setData(result);
            setError(null);
        } catch (err) {
            if (!mountedRef.current || controller.signal.aborted) return;
            const message = err instanceof Error ? err.message : String(err);
            setError(message);
        } finally {
            if (mountedRef.current && !controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        void reload();
        return () => {
            abortRef.current?.abort();
        };
    }, [reload, ...deps]);

    return {
        data,
        loading,
        error,
        reload,
        setData,
    };
}
