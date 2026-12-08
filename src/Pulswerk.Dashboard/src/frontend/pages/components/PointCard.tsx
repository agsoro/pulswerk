import { getPointIconClass } from '../../lib/pointIcons';

export interface PointParentPathItem {
    id: string;
    name: string;
}

export interface PointCardData {
    key: string;
    name: string;
    fullName?: string;
    type?: string;
    value?: unknown;
    units?: string;
    parentPath?: PointParentPathItem[];
}

export interface PointCardProps {
    point: PointCardData;
}

export function PointCard({ point }: PointCardProps) {
    const iconClass = getPointIconClass(point.type || point.key, point.units);
    const parentPath = point.parentPath ?? [];

    const pathHtml = parentPath.map((p, index) => (
        <span key={p.id}>
            <a href={`/plswk/assets?node=${p.id}`} class="text-sky-400 no-underline hover:underline">
                {p.name}
            </a>
            {index < parentPath.length - 1 && (
                <i class="fas fa-chevron-right mx-2 text-[0.7rem] opacity-50"></i>
            )}
        </span>
    ));

    const isSchedule = point.type === 'OBJECT_SCHEDULE';
    const formatDisplay = (window as unknown as { PulswerkValue?: { formatDisplay: (v: unknown, type?: string) => string } }).PulswerkValue?.formatDisplay;
    const displayValue = formatDisplay ? formatDisplay(point.value, point.type) : String(point.value ?? '');
    const openDetails = (window as unknown as { openTelemetryDetails?: (key: string) => void }).openTelemetryDetails;

    return (
        <div class="glass rounded-xl p-5 flex flex-col transition-all duration-300">
            <div class="text-sky-400 text-sm font-medium w-full border-b border-white/5 pb-2.5 mb-3 break-words leading-relaxed">
                {pathHtml}
            </div>
            <div class="flex items-center gap-5 w-full">
                <div class="w-[42px] h-[42px] rounded-[10px] bg-cyan-500/10 text-cyan-500 flex items-center justify-center text-lg shrink-0">
                    <i class={iconClass}></i>
                </div>
                <div class="flex-1 min-w-0">
                    <a
                        href="#"
                        onClick={(e) => {
                            e.preventDefault();
                            openDetails?.(point.key);
                        }}
                        class="font-bold text-white text-lg no-underline block hover:text-sky-400"
                    >
                        {point.name}
                    </a>
                    <div class="text-[0.62rem] opacity-40 font-mono">{point.fullName}</div>
                </div>
                <div
                    class="text-right min-w-[90px] cursor-pointer hover:opacity-85"
                    onClick={() => openDetails?.(point.key)}
                >
                    {isSchedule ? (
                        <span class="text-sky-400/50 text-[0.65rem] font-black tracking-widest uppercase">
                            <i class="fas fa-clock mr-1 opacity-70"></i>Schedule
                        </span>
                    ) : (
                        <span class="text-xl font-bold text-sky-400 point-value" data-key={point.key}>
                            {displayValue}
                        </span>
                    )}
                    <span class="text-xs text-slate-400 ml-0.5">{point.units}</span>
                </div>
            </div>
        </div>
    );
}
