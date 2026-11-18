import { validateKeyword } from "./schema.js";
import { JsontronSchemaError, type JsontronItem, type JsontronLet, type JsontronRule } from "./types.js";

/** A `let` binding: `$name` bound to the first value of `expression`. */
export interface Binding {
    readonly name: string;
    readonly expression: string;
}

/** A normalized assert or report item. Labels are trimmed; `flag` holds `flag` or `role`. */
export interface Item {
    readonly test: string;
    readonly message?: string;
    readonly id?: string;
    readonly flag?: string;
}

/** A normalized rule. */
export interface Rule {
    readonly context: string;
    readonly id?: string;
    readonly let: readonly Binding[];
    readonly asserts: readonly Item[];
    readonly reports: readonly Item[];
}

/** The rule set of a schema object (spec section 2); without rules when the object has none. */
export interface RuleSet {
    readonly let: readonly Binding[];
    readonly rules: readonly Rule[];
}

/** A schema object; Jsontron reads its `rules`, `assert`, `report` and `let`. */
export type SchemaObject = { readonly [keyword: string]: unknown };

/**
 * Validates the Jsontron keywords of a schema object and builds its rule set
 * (spec sections 1 and 2): `rules` in order, then the `assert` / `report` sugar
 * merged into the first rule whose context is exactly `"."`, or a new one.
 *
 * When the object has none of `rules`, `assert`, `report`, the result has no rules:
 * a lone `let` is checked at build time and never evaluated.
 * @throws {JsontronSchemaError} when a keyword value is invalid.
 */
export function buildRuleSet(schema: SchemaObject): RuleSet {
    const bindings = schema.let === undefined ? [] : toBindings(checked("let", schema.let) as JsontronLet);

    const rules: Rule[] =
        schema.rules === undefined
            ? []
            : (checked("rules", schema.rules) as JsontronRule[]).map((rule, index) => ({
                  context: rule.context,
                  id: label(rule.id, `rules[${index}].id`),
                  let: rule.let === undefined ? [] : toBindings(rule.let),
                  asserts: (rule.asserts ?? []).map((item, i) => toItem(item, `rules[${index}].asserts[${i}]`)),
                  reports: (rule.reports ?? []).map((item, i) => toItem(item, `rules[${index}].reports[${i}]`)),
              }));

    const asserts = sugar("assert", schema.assert);
    const reports = sugar("report", schema.report);
    if (asserts.length > 0 || reports.length > 0) {
        const index = rules.findIndex((rule) => rule.context === ".");
        const target = rules[index];
        if (target)
            rules[index] = {
                ...target,
                asserts: [...target.asserts, ...asserts],
                reports: [...target.reports, ...reports],
            };
        else rules.push({ context: ".", let: [], asserts, reports });
    }

    return { let: bindings, rules };
}

function checked(keyword: "rules" | "assert" | "report" | "let", value: unknown): unknown {
    validateKeyword(keyword, value);
    return value;
}

function sugar(keyword: "assert" | "report", value: unknown): Item[] {
    if (value === undefined) return [];
    checked(keyword, value);
    const items = Array.isArray(value) ? (value as (string | JsontronItem)[]) : [value as string | JsontronItem];
    return items.map((item, i) => toItem(typeof item === "string" ? { test: item } : item, `${keyword}[${i}]`));
}

function toItem(item: JsontronItem, where: string): Item {
    if (item.flag !== undefined && item.role !== undefined)
        throw new JsontronSchemaError(`Invalid '${where}': 'flag' and 'role' are mutually exclusive.`);
    return {
        test: item.test,
        message: item.message,
        id: label(item.id, `${where}.id`),
        flag: label(item.flag ?? item.role, `${where}.${item.flag !== undefined ? "flag" : "role"}`),
    };
}

/** Labels are non-empty once trimmed; the meta-schema only checks `minLength`. */
function label(value: string | undefined, where: string): string | undefined {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    if (trimmed === "") throw new JsontronSchemaError(`Invalid '${where}': must not be blank.`);
    return trimmed;
}

function toBindings(value: JsontronLet): Binding[] {
    // Binding names cannot look like array indexes, so object key order is document order.
    return Object.entries(value).map(([name, expression]) => ({ name, expression }));
}
