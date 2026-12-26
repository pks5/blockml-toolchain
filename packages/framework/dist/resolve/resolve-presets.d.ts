import type { BlockInstance, Diagnostic } from "@blockml/bom";
export interface UnresolvedPresetProperty {
    property: string;
    reason: string;
}
/** Merged property values of one preset instance, in authored JSON form. */
export interface ResolvedPreset {
    /** Literal bml:id of the instance. */
    id: string;
    /** Literal name property after merge, when present. */
    name?: string;
    /** Property → LiteralValue.value. Does not include basePresets. */
    values: Record<string, unknown>;
    unresolved?: UnresolvedPresetProperty[];
}
export interface ResolvePresetsOptions {
    /** Source file path for cycle diagnostics. Default `<memory>`. */
    file?: string;
}
export interface ResolvePresetsResult {
    presets: ResolvedPreset[];
    diagnostics: Diagnostic[];
}
/**
 * Merge a composition of preset instances: basePresets in order, later base
 * wins, own literals win last. Cycles emit BML_PRESET_CYCLE.
 */
export declare function resolvePresets(instances: BlockInstance[], options?: ResolvePresetsOptions): ResolvePresetsResult;
//# sourceMappingURL=resolve-presets.d.ts.map