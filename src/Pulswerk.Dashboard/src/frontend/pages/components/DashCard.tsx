import { slugify } from '../../lib/format';

export interface DashCardDashboard {
    id: string;
    name: string;
    description?: string;
    widgets?: unknown[];
}

export interface DashCardProps {
    dashboard: DashCardDashboard;
}

export function DashCard({ dashboard }: DashCardProps) {
    const wc = dashboard.widgets?.length || 0;
    const href = `/plswk/dashboards/${dashboard.id}/${slugify(dashboard.name)}`;

    return (
        <a
            href={href}
            class="dash-card animate-scale-in block no-underline"
        >
            <div class="flex items-center gap-2.5 mb-3">
                <div class="w-9 h-9 rounded-[10px] bg-sky-400/10 flex items-center justify-center shrink-0">
                    <i class="fas fa-th-large text-sky-400 text-base"></i>
                </div>
                <div class="flex-1 min-w-0">
                    <div class="dash-card-title">{dashboard.name}</div>
                </div>
            </div>
            <div class="dash-card-desc">{dashboard.description || 'No description'}</div>
            <div class="dash-card-meta">
                <span>
                    <i class="fas fa-puzzle-piece mr-1.5"></i>
                    {wc} widget{wc !== 1 ? 's' : ''}
                </span>
            </div>
        </a>
    );
}
