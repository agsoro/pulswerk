import { MODULE_META } from './types';
import type { ModulesConfig } from './types';

export interface ModulesPanelProps {
    modules: Required<ModulesConfig>;
    onChange: (key: keyof ModulesConfig, enabled: boolean) => void;
    readOnly?: boolean;
}

export function ModulesPanel({ modules, onChange, readOnly = false }: ModulesPanelProps) {
    return (
        <div class="bg-slate-800/80 border border-slate-700 rounded-xl p-6 shadow-xl backdrop-blur-sm">
            <div class="flex items-center gap-3 mb-6 border-b border-slate-700 pb-4">
                <h2 class="text-xl font-bold text-slate-100 flex-1">
                    <i class="fas fa-puzzle-piece mr-2 text-violet-400" aria-hidden="true"></i>
                    Feature Modules
                </h2>
                <span class="text-xs text-slate-500">
                    {Object.values(modules).filter(Boolean).length} / {MODULE_META.length} enabled
                </span>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {MODULE_META.map(({ key, label, icon, description }) => {
                    const enabled = modules[key];
                    return (
                        <div
                            key={key}
                            class={`flex items-start gap-3 p-4 rounded-lg border transition-all select-none ${
                                readOnly ? 'cursor-default' : 'cursor-pointer'
                            } ${
                                enabled
                                    ? 'bg-slate-700/40 border-slate-600 hover:border-slate-500'
                                    : 'bg-slate-900/40 border-slate-700/50 opacity-60 hover:opacity-75'
                            }`}
                            onClick={() => {
                                if (!readOnly) onChange(key, !enabled);
                            }}
                        >
                            {/* Icon */}
                            <div
                                class={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${
                                    enabled
                                        ? 'bg-violet-500/20 text-violet-400'
                                        : 'bg-slate-700/50 text-slate-500'
                                }`}
                            >
                                <i class={`fas ${icon} text-sm`} aria-hidden="true"></i>
                            </div>

                            {/* Text */}
                            <div class="flex-1 min-w-0">
                                <div class={`font-semibold text-sm ${enabled ? 'text-slate-100' : 'text-slate-400'}`}>
                                    {label}
                                </div>
                                <div class="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                    {description}
                                </div>
                            </div>

                            {/* Toggle */}
                            <div class="flex-shrink-0 mt-0.5">
                                <div
                                    class={`w-9 h-5 rounded-full relative transition-colors ${
                                        enabled ? 'bg-violet-500' : 'bg-slate-600'
                                    }`}
                                >
                                    <div
                                        class={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-md transition-transform ${
                                            enabled ? 'translate-x-4' : 'translate-x-0.5'
                                        }`}
                                    />
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
