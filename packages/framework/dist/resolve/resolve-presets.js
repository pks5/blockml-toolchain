const BASE_PRESETS = "basePresets";
function literalId(instance) {
    if (instance.id?.kind !== "literal") {
        return undefined;
    }
    return typeof instance.id.value === "string" ? instance.id.value : String(instance.id.value);
}
function siblingId(token) {
    const trimmed = token.trim();
    const sep = trimmed.lastIndexOf("::");
    return sep >= 0 ? trimmed.slice(sep + 2) : trimmed;
}
function tokensFromLiteral(value) {
    if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed ? [trimmed] : [];
    }
    if (Array.isArray(value)) {
        return value.flatMap((item) => tokensFromLiteral(item));
    }
    if (value === undefined || value === null) {
        return [];
    }
    return [String(value)];
}
function basePresetTokens(instance) {
    const authored = instance.memberValues[BASE_PRESETS];
    if (authored) {
        if (authored.kind !== "literal") {
            return {
                tokens: [],
                unresolved: {
                    property: BASE_PRESETS,
                    reason: `${authored.kind} value is not a literal instance reference`,
                },
            };
        }
        return { tokens: tokensFromLiteral(authored.value).map(siblingId) };
    }
    if (instance.basePresets) {
        return { tokens: tokensFromLiteral(instance.basePresets).map(siblingId) };
    }
    return { tokens: [] };
}
function unresolvedReason(value) {
    if (value.kind === "expression") {
        return `expression \${${value.raw}}`;
    }
    if (value.kind === "interpolated") {
        return `interpolated text ${value.raw}`;
    }
    if (value.kind === "address") {
        return `address ${value.address.raw}`;
    }
    return undefined;
}
function cycleDiagnostic(file, cycle, instance) {
    return {
        severity: "error",
        code: "BML_PRESET_CYCLE",
        message: `Preset references form a cycle: ${cycle.join(" → ")}`,
        source: {
            file,
            line: instance.source?.line ?? 1,
            column: instance.source?.column ?? 1,
        },
    };
}
function mergeUnresolved(into, from) {
    for (const entry of from ?? []) {
        into.set(entry.property, entry.reason);
    }
}
/**
 * Merge a composition of preset instances: basePresets in order, later base
 * wins, own literals win last. Cycles emit BML_PRESET_CYCLE.
 */
export function resolvePresets(instances, options = {}) {
    const file = options.file ?? "<memory>";
    const byId = new Map();
    for (const instance of instances) {
        const id = literalId(instance);
        if (id && !byId.has(id)) {
            byId.set(id, instance);
        }
    }
    const diagnostics = [];
    const resolved = new Map();
    const resolving = new Set();
    const resolveOne = (id) => {
        const cached = resolved.get(id);
        if (cached) {
            return cached;
        }
        const instance = byId.get(id);
        if (!instance) {
            return undefined;
        }
        if (resolving.has(id)) {
            return undefined;
        }
        resolving.add(id);
        const values = {};
        const unresolved = new Map();
        const bases = basePresetTokens(instance);
        if (bases.unresolved) {
            unresolved.set(bases.unresolved.property, bases.unresolved.reason);
        }
        for (const baseId of bases.tokens) {
            if (resolving.has(baseId)) {
                const cycle = [...resolving, baseId];
                diagnostics.push(cycleDiagnostic(file, cycle, instance));
                unresolved.set(BASE_PRESETS, `cycle: ${cycle.join(" → ")}`);
                continue;
            }
            const base = resolveOne(baseId);
            if (!base) {
                unresolved.set(BASE_PRESETS, `unresolved basePresets reference: ${baseId}`);
                continue;
            }
            Object.assign(values, base.values);
            mergeUnresolved(unresolved, base.unresolved);
            for (const property of Object.keys(base.values)) {
                unresolved.delete(property);
            }
        }
        for (const [property, value] of Object.entries(instance.memberValues)) {
            if (property === BASE_PRESETS) {
                continue;
            }
            const reason = unresolvedReason(value);
            if (reason) {
                delete values[property];
                unresolved.set(property, reason);
                continue;
            }
            if (value.kind === "literal") {
                values[property] = value.value;
                unresolved.delete(property);
            }
        }
        resolving.delete(id);
        const preset = { id, values };
        if (typeof values.name === "string") {
            preset.name = values.name;
        }
        if (unresolved.size > 0) {
            preset.unresolved = [...unresolved.entries()].map(([property, reason]) => ({
                property,
                reason,
            }));
        }
        resolved.set(id, preset);
        return preset;
    };
    const presets = [];
    for (const instance of instances) {
        const id = literalId(instance);
        if (!id) {
            continue;
        }
        const preset = resolveOne(id);
        if (preset) {
            presets.push(preset);
        }
    }
    return { presets, diagnostics };
}
//# sourceMappingURL=resolve-presets.js.map