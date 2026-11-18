import { messageExpression, messagePrefix } from "./messages.js";
import type { Binding, Item, Rule, RuleSet } from "./ruleset.js";

/** A jq expression of a rule set and the variables in scope for it (spec section 6). */
export interface ScopedExpression {
    /** What the expression is, for error messages, such as `rules[0].context`. */
    readonly where: string;
    readonly expression: string;
    /** Variable names without `$`, `root` included. */
    readonly variables: readonly string[];
}

/** The program of a rule set (spec section 7). */
export interface LoweredRuleSet {
    /** One jq program: input `{ root, node }`, output the array of failure texts. */
    readonly program: string;
    /** Whether any expression references `$root`, so that the root must be passed in. */
    readonly usesRoot: boolean;
}

const STR = 'if type == "string" then . elif . == null then "" else tojson end';
const ROOT = /\$root(?![A-Za-z0-9_])/;

/**
 * `⟨x⟩`: the expression and two newlines, so that a trailing comment cannot swallow what
 * follows, even one that a final backslash continues onto the next line.
 */
const text = (expression: string) => `${expression}\n\n`;

const lets = (bindings: readonly Binding[]) =>
    bindings.map((b) => `first((${text(b.expression)}), null) as $${b.name} | `).join("");

const truthy = (item: Item) => `([(${text(item.test)})] | length > 0 and all(.[]; . != null and . != false))`;

function failureText(rule: Rule, item: Item): string {
    const prefix = messagePrefix(rule.id, item);
    if (item.message === undefined) return JSON.stringify(prefix + item.test);
    return `(${JSON.stringify(prefix)} + (try first(((${text(messageExpression(item.message))}) | ${STR}), "") catch ""))`;
}

function lowerRule(rule: Rule): string {
    const items = [
        ...rule.asserts.map((a) => `(if ${truthy(a)} then empty else ${failureText(rule, a)} end)`),
        ...rule.reports.map((r) => `(if ${truthy(r)} then ${failureText(rule, r)} else empty end)`),
    ];
    return `((${text(rule.context)}) | ${lets(rule.let)}(${items.join(", ")}))`;
}

/** Lowers a rule set to the single jq program of spec section 7. */
export function lowerRuleSet(ruleSet: RuleSet): LoweredRuleSet {
    const program = `.root as $root | .node | ${lets(ruleSet.let)}[ ${ruleSet.rules.map(lowerRule).join(", ")} ]`;
    const usesRoot = expressions(ruleSet).some((e) => ROOT.test(e.expression));
    return { program, usesRoot };
}

/**
 * Every jq expression of a rule set with the variables in scope for it: schema-level
 * bindings see the ones before them, `context` sees the schema-level ones, rule-level
 * bindings add to those in order, and tests and messages see all of the rule's.
 */
export function expressions(ruleSet: RuleSet): ScopedExpression[] {
    const result: ScopedExpression[] = [];
    const scope = ["root"];
    const bind = (bindings: readonly Binding[], where: string, variables: string[]) => {
        for (const b of bindings) {
            result.push({ where: `${where}.${b.name}`, expression: b.expression, variables: [...variables] });
            if (!variables.includes(b.name)) variables.push(b.name);
        }
    };
    bind(ruleSet.let, "let", scope);
    ruleSet.rules.forEach((rule, r) => {
        result.push({ where: `rules[${r}].context`, expression: rule.context, variables: [...scope] });
        const ruleScope = [...scope];
        bind(rule.let, `rules[${r}].let`, ruleScope);
        const items = (kind: "asserts" | "reports", list: readonly Item[]) =>
            list.forEach((item, i) => {
                const where = `rules[${r}].${kind}[${i}]`;
                result.push({ where: `${where}.test`, expression: item.test, variables: ruleScope });
                if (item.message !== undefined)
                    result.push({
                        where: `${where}.message`,
                        expression: messageExpression(item.message),
                        variables: ruleScope,
                    });
            });
        items("asserts", rule.asserts);
        items("reports", rule.reports);
    });
    return result;
}
