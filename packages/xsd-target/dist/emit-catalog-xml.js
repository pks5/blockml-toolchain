export function catalogRelativePath(outDir, schemaFileName, rootDir) {
    const normalized = toPosix(outDir);
    const fromRoot = rootDir === undefined || !isAbsolutePosix(normalized)
        ? normalized
        : relativePosix(toPosix(rootDir), normalized);
    return fromRoot === "" || fromRoot === "."
        ? `./${schemaFileName}`
        : `./${fromRoot}/${schemaFileName}`;
}
function toPosix(path) {
    return path.replace(/\\/g, "/").replace(/\/+$/, "");
}
function isAbsolutePosix(path) {
    return path.startsWith("/") || /^[A-Za-z]:\//.test(path);
}
function relativePosix(from, to) {
    const fromParts = from.split("/").filter((part) => part.length > 0);
    const toParts = to.split("/").filter((part) => part.length > 0);
    let shared = 0;
    while (shared < fromParts.length &&
        shared < toParts.length &&
        fromParts[shared] === toParts[shared]) {
        shared += 1;
    }
    const ups = fromParts.slice(shared).map(() => "..");
    return [...ups, ...toParts.slice(shared)].join("/");
}
export function emitCatalogXml(entries) {
    const uris = entries
        .map((e) => `  <uri\n    name="${e.namespaceUri}"\n    uri="${e.relativePath}"/>`)
        .join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">
${uris}
</catalog>
`;
}
//# sourceMappingURL=emit-catalog-xml.js.map