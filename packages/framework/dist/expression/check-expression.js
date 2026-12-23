const UNKNOWN = "unknown";
function isList(type) {
    return typeof type === "object";
}
function describe(type) {
    if (!isList(type)) {
        return type === "text" ? "Text" : type === "object" ? "Struct" : type;
    }
    return type.list === null ? "empty list" : `${describe(type.list)}[]`;
}
function elementOf(type) {
    return isList(type) ? (type.list ?? UNKNOWN) : UNKNOWN;
}
function commonElement(a, b) {
    if (a === null)
        return b;
    if (b === null)
        return a;
    return commonType(a, b) ?? UNKNOWN;
}
/** Common type of two values, or undefined when both are known and incompatible. */
function commonType(a, b) {
    if (a === "unknown" || b === "unknown") {
        return UNKNOWN;
    }
    if (isList(a) && isList(b)) {
        return { list: commonElement(a.list, b.list) };
    }
    if (isList(a) || isList(b)) {
        return undefined;
    }
    return a === b ? a : undefined;
}
const NUMBER_BUILTINS = new Set([
    "#math.min",
    "#math.max",
    "#math.abs",
    "#math.floor",
    "#math.ceil",
    "#math.round",
    "#math.round_n",
    "#math.pow",
    "#math.sqrt",
    "#math.clamp",
    "#strings.length",
    "#lists.size",
]);
const TEXT_BUILTINS = new Set([
    "#numbers.formatDecimal",
    "#strings.concat",
    "#strings.trim",
    "#strings.toUpperCase",
    "#strings.toLowerCase",
]);
const LIST_ARGUMENT_BUILTINS = new Set([
    "#lists.size",
    "#lists.get",
    "#lists.first",
    "#lists.last",
]);
class ExpressionChecker {
    issues = [];
    mismatch(message) {
        this.issues.push({ code: "BML_EXPR_TYPE_MISMATCH", message });
    }
    expect(type, wanted, context) {
        if (type !== "unknown" && type !== wanted) {
            const label = wanted === "number" ? "a number" : "a Boolean";
            this.mismatch(`${context} expects ${label}, got ${describe(type)}`);
        }
    }
    expectList(type, context) {
        if (type !== "unknown" && !isList(type)) {
            this.mismatch(`${context} expects a list, got ${describe(type)}`);
        }
    }
    infer(node) {
        switch (node.kind) {
            case "literal":
                if (typeof node.value === "number")
                    return "number";
                if (typeof node.value === "boolean")
                    return "boolean";
                if (typeof node.value === "string")
                    return "text";
                return UNKNOWN;
            case "property":
                return UNKNOWN;
            case "array": {
                let element = null;
                for (const el of node.elements) {
                    element = commonElement(element, this.infer(el));
                }
                return { list: element };
            }
            case "object":
                for (const value of Object.values(node.entries)) {
                    this.infer(value);
                }
                return "object";
            case "interpolated":
                node.parts.forEach((part) => this.infer(part));
                return "text";
            case "unary": {
                const operand = this.infer(node.operand);
                if (node.operator === "!") {
                    this.expect(operand, "boolean", "'!'");
                    return "boolean";
                }
                this.expect(operand, "number", "unary '-'");
                return "number";
            }
            case "binary":
                return this.inferBinary(node.operator, node.left, node.right);
            case "conditional": {
                this.expect(this.infer(node.test), "boolean", "'?:' condition");
                const consequent = this.infer(node.consequent);
                const alternate = this.infer(node.alternate);
                const common = commonType(consequent, alternate);
                if (common === undefined) {
                    this.mismatch(`'?:' branches have incompatible types ${describe(consequent)} and ${describe(alternate)}`);
                    return UNKNOWN;
                }
                return common;
            }
            case "index": {
                const target = this.infer(node.target);
                this.expectList(target, "Index access");
                this.expect(this.infer(node.index), "number", "Index");
                return elementOf(target);
            }
            case "call":
                return this.inferCall(node);
            default:
                return UNKNOWN;
        }
    }
    inferBinary(operator, leftNode, rightNode) {
        const left = this.infer(leftNode);
        const right = this.infer(rightNode);
        switch (operator) {
            case "&&":
            case "||":
                this.expect(left, "boolean", `'${operator}'`);
                this.expect(right, "boolean", `'${operator}'`);
                return "boolean";
            case "-":
            case "*":
            case "/":
            case "%":
                this.expect(left, "number", `'${operator}'`);
                this.expect(right, "number", `'${operator}'`);
                if ((operator === "/" || operator === "%") &&
                    isNumberLiteral(leftNode) &&
                    isNumberLiteral(rightNode) &&
                    rightNode.value === 0) {
                    this.issues.push({
                        code: "BML_EXPR_DIVISION_BY_ZERO",
                        message: `Division by zero in '${operator}'`,
                    });
                }
                return "number";
            case "+":
                if (left === "number" && right === "number")
                    return "number";
                if (left === "text" || right === "text")
                    return "text";
                return UNKNOWN;
            default:
                return "boolean";
        }
    }
    inferCall(node) {
        const args = node.args.map((arg) => this.infer(arg));
        const { callee } = node;
        if (LIST_ARGUMENT_BUILTINS.has(callee) && args[0] !== undefined) {
            this.expectList(args[0], callee);
        }
        if (NUMBER_BUILTINS.has(callee))
            return "number";
        if (TEXT_BUILTINS.has(callee))
            return "text";
        switch (callee) {
            case "#lists.get":
            case "#lists.first":
            case "#lists.last":
                return args[0] === undefined ? UNKNOWN : elementOf(args[0]);
            case "#lists.sequence":
                return { list: "number" };
            case "#lists.concat": {
                let element = null;
                for (const arg of args) {
                    this.expectList(arg, callee);
                    element = commonElement(element, isList(arg) ? arg.list : UNKNOWN);
                }
                return { list: element };
            }
            default:
                return UNKNOWN;
        }
    }
}
function isNumberLiteral(node) {
    return node.kind === "literal" && typeof node.value === "number";
}
/**
 * Static operand checks on a parsed `${ }` value. Only types that follow from literals,
 * operators, and built-in output types are checked; property references stay unknown.
 */
export function checkExpression(node) {
    const checker = new ExpressionChecker();
    const type = checker.infer(node);
    return { type, issues: checker.issues };
}
//# sourceMappingURL=check-expression.js.map