export interface DiscoveredTarget {
    name: string;
    packageName: string;
    options: Record<string, unknown>;
}
export declare function discoverTargets(packageDir: string): Promise<DiscoveredTarget[]>;
//# sourceMappingURL=discover-targets.d.ts.map