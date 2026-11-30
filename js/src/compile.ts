import { Jq, JqError, JqParseError, type JqExpression, type JsonInput } from "@devlooped/jqlite";
import { expressions, lowerRuleSet } from "./lowering.js";
import { buildRuleSet, type SchemaObject } from "./ruleset.js";
import { JsontronSchemaError } from "./types.js";

/** The outcome of evaluating a rule set on one instance: its failure texts, or one evaluation error. */
export type Evaluation = { readonly failures: readonly string[] } | { readonly error: string };

/** A rule set ready to evaluate. */
export interface CompiledRuleSet {
    readonly program: string;
    evaluate(instance: unknown, root: unknown): Evaluation;
}

/**
 * The build-time step of spec section 6: validates the Jsontron keywords of a schema
 * object, parses every jq expression in isolation, then lowers and compiles the rule set
 * to one jqlite expression.
 *
 * Returns `undefined` when there is nothing to evaluate (no keyword, or a lone `let`).
 * @throws {JsontronSchemaError} when a keyword value or an expression is invalid.
 */
export function compileRuleSet(schema: SchemaObject): CompiledRuleSet | undefined {
    const ruleSet = buildRuleSet(schema);
    for (const { where, expression } of expressions(ruleSet))
        parse(expression, `Invalid jq in '${where}'`);
    if (ruleSet.rules.length === 0) return undefined;

    const { program, usesRoot } = lowerRuleSet(ruleSet);
    // Each expression is valid on its own; the assembled program is compiled as well
    // (spec section 6), in case some text is valid alone but not once embedded.
    const compiled = parse(program, "Invalid jq rule set");

    return {
        program,
        evaluate(instance, root) {
            let results: unknown[];
            try {
                results = compiled.evaluate({ root: usesRoot ? root : null, node: instance } as JsonInput);
            } catch (e) {
                if (e instanceof JqError) return { error: e.message };
                throw e;
            }
            const output = results[0];
            if (!Array.isArray(output)) return { error: `unexpected rule set output: ${JSON.stringify(output)}` };
            return { failures: output.map(String) };
        },
    };
}

function parse(expression: string, context: string): JqExpression {
    try {
        return Jq.parse(expression);
    } catch (e) {
        if (e instanceof JqParseError) throw new JsontronSchemaError(`${context}: ${e.message}`);
        throw e;
    }
}
