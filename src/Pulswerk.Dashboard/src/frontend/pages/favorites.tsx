import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import { DashCard, type DashCardDashboard } from './components/DashCard';
import { PointCard, type PointCardData } from './components/PointCard';
import { DashboardService } from '../dashboards/api';
import { apiGet } from '../lib/api';
import { PageLoader, ErrorState, EmptyState } from '../components/ui';
import { t } from '../i18n';

function readFavList(storageKey: string): string[] {
    const raw = (window as unknown as { pw_fav?: { get: (k: string) => string[] } }).pw_fav?.get(storageKey);
    return Array.isArray(raw) ? raw : [];
}

export function FavoritesPage() {
    const [dashboards, setDashboards] = useState<DashCardDashboard[]>([]);
    const [points, setPoints] = useState<PointCardData[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const liveUnsubRef = useRef<(() => void) | null>(null);

    const loadData = useCallback(async () => {
        if (liveUnsubRef.current) {
            liveUnsubRef.current();
            liveUnsubRef.current = null;
        }

        setLoading(true);
        setError(null);

        const favDashIds = readFavList('pw_fav_dashboards');
        const favKeys = readFavList('deziko_favorites');

        try {
            // Load dashboards (filtered once)
            if (favDashIds.length > 0) {
                const allDashes = await apiGet<DashCardDashboard[]>('/plswk/api/dashboards');
                setDashboards(
                    Array.isArray(allDashes)
                        ? allDashes.filter((d) => favDashIds.includes(d.id))
                        : []
                );
            } else {
                setDashboards([]);
            }

            // Load points
            if (favKeys.length > 0) {
                const pointsData = (await DashboardService.fetchAvailableTelemetries(favKeys, true)) as PointCardData[];
                setPoints(Array.isArray(pointsData) ? pointsData : []);

                // Subscribe to live SSE updates
                liveUnsubRef.current = DashboardService.listenToLiveUpdates(favKeys, (newData) => {
                    setPoints((prevPoints) =>
                        prevPoints.map((p) =>
                            newData[p.key] !== undefined ? { ...p, value: newData[p.key] } : p
                        )
                    );
                });
            } else {
                setPoints([]);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to load favorites';
            console.error('Failed to load favorites page data:', err);
            setError(msg);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadData();

        return () => {
            if (liveUnsubRef.current) {
                liveUnsubRef.current();
                liveUnsubRef.current = null;
            }
        };
    }, [loadData]);

    if (loading) {
        return <PageLoader label={t('loading')} />;
    }

    if (error) {
        return <ErrorState message={error} onRetry={() => void loadData()} />;
    }

    return (
        <div class="flex flex-col gap-8 w-full page-enter">
            {/* Dashboard section */}
            <div>
                <h2 class="text-sm uppercase tracking-wider text-slate-500 font-bold mb-4 flex items-center gap-2">
                    <i class="fas fa-th-large text-slate-500/70"></i>
                    {t('fav_dashboards')}
                </h2>
                {dashboards.length === 0 ? (
                    <div class="glass rounded-2xl">
                        <EmptyState
                            icon="fa-th-large"
                            title={t('no_fav_dashboards')}
                            description={t('fav_dashboards_hint')
                                .replace('{0}', t('nav_dashboards'))
                                .replace('{1}', '★')}
                            compact
                        />
                    </div>
                ) : (
                    <div class="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5">
                        {dashboards.map((d) => (
                            <DashCard key={d.id} dashboard={d} />
                        ))}
                    </div>
                )}
            </div>

            {/* Points section */}
            <div>
                <h2 class="text-sm uppercase tracking-wider text-slate-500 font-bold mb-4 flex items-center gap-2">
                    <i class="fas fa-star text-amber-400/80"></i>
                    {t('favorites')}
                </h2>
                {points.length === 0 ? (
                    <div class="glass rounded-2xl">
                        <EmptyState
                            icon="fa-tag"
                            title={t('no_favorites')}
                            description={t('favorites_hint')
                                .replace('{0}', t('nav_assets'))
                                .replace('{1}', '★')}
                            compact
                        />
                    </div>
                ) : (
                    <div class="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5">
                        {points.map((p) => (
                            <PointCard key={p.key} point={p} />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
