import type { AnySchemaObject, DataValidationCxt, ErrorObject, FuncKeywordDefinition } from "ajv/dist/types/index.js";
import { compileRuleSet, type CompiledRuleSet } from "./compile.js";
import type { JqEngine } from "./engine.js";
import { KEYWORDS, type Keyword } from "./schema.js";

/** `params` of the Ajv error raised for a jq error while evaluating a rule set. */
export interface JsontronEvaluationErrorParams {
    /** The engine's error text; not normative. */
    evaluationError: string;
}

type Validate = ((data: unknown, cxt?: DataValidationCxt) => boolean) & { errors?: Partial<ErrorObject>[] };

const alwaysValid: Validate = () => true;

/** The keyword that evaluates the rule set of a schema object: `rules`, else `assert`, else `report`, else `let`. */
function owner(schema: AnySchemaObject): Keyword {
    return KEYWORDS.find((k) => schema[k] !== undefined) ?? "let";
}

/** The Ajv definitions of the four Jsontron keywords, sharing `engine`. */
export function keywordDefinitions(engine: JqEngine): FuncKeywordDefinition[] {
    // A schema object that Ajv compiles more than once is validated and lowered once.
    const compiled = new WeakMap<AnySchemaObject, CompiledRuleSet | undefined>();

    return KEYWORDS.map((keyword) => ({
        keyword,
        errors: true,
        compile(_value: unknown, parentSchema: AnySchemaObject): Validate {
            // All four keywords are registered so that strict mode accepts them; the
            // first present one validates and evaluates them all as one rule set.
            if (owner(parentSchema) !== keyword) return alwaysValid;
            if (!compiled.has(parentSchema)) compiled.set(parentSchema, compileRuleSet(parentSchema, engine));
            const ruleSet = compiled.get(parentSchema);
            if (!ruleSet) return alwaysValid;

            const validate: Validate = (data, cxt) => {
                const result = ruleSet.evaluate(data, cxt ? cxt.rootData : data);
                if ("error" in result) {
                    const params: JsontronEvaluationErrorParams = { evaluationError: result.error };
                    validate.errors = [{ keyword, message: `jq evaluation error: ${result.error}`, params }];
                    return false;
                }
                if (result.failures.length === 0) return true;
                validate.errors = result.failures.map((message) => ({ keyword, message, params: {} }));
                return false;
            };
            return validate;
        },
    }));
}
