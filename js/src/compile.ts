import { JqCompileError, JqRuntimeError, type JqEngine } from "./engine.js";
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
 * object, checks every jq expression in isolation with the variables in scope declared,
 * then lowers the rule set to one program.
 *
 * Returns `undefined` when there is nothing to evaluate (no keyword, or a lone `let`).
 * @throws {JsontronSchemaError} when a keyword value or an expression is invalid.
 */
export function compileRuleSet(schema: SchemaObject, engine: JqEngine): CompiledRuleSet | undefined {
    const ruleSet = buildRuleSet(schema);
    for (const { where, expression, variables } of expressions(ruleSet))
        check(engine, expression, variables, `Invalid jq in '${where}'`);
    if (ruleSet.rules.length === 0) return undefined;

    const { program, usesRoot } = lowerRuleSet(ruleSet);
    // Each expression is valid on its own; this catches the rare text that is valid alone
    // but not once embedded, such as a comment that a trailing backslash continues.
    check(engine, program, [], "Invalid jq rule set");

    return {
        program,
        evaluate(instance, root) {
            let output: unknown;
            try {
                output = engine.run(program, { root: usesRoot ? root : null, node: instance });
            } catch (e) {
                if (e instanceof JqRuntimeError) return { error: e.message };
                throw e;
            }
            if (!Array.isArray(output)) return { error: `unexpected rule set output: ${JSON.stringify(output)}` };
            return { failures: output.map(String) };
        },
    };
}

function check(engine: JqEngine, expression: string, variables: readonly string[], context: string): void {
    try {
        engine.check(expression, variables);
    } catch (e) {
        if (e instanceof JqCompileError) throw new JsontronSchemaError(`${context}: ${e.message}`);
        throw e;
    }
}
