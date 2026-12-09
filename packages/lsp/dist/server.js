#!/usr/bin/env node
import { createConnection, ProposedFeatures } from "vscode-languageserver/node.js";
import { startLanguageServer } from "./language-server.js";
const connection = createConnection(ProposedFeatures.all);
startLanguageServer(connection);
connection.listen();
//# sourceMappingURL=server.js.map