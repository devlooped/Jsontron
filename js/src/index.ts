import type Ajv from "ajv/dist/core.js";
import { keywordDefinitions } from "./keywords.js";

export type { JsontronEvaluationErrorParams } from "./keywords.js";
export { metaSchema } from "./schema.js";
export {
    JsontronSchemaError,
    type JsontronItem,
    type JsontronKeywords,
    type JsontronLet,
    type JsontronRule,
    type JsontronSugar,
} from "./types.js";

/** The version of the Jsontron specification this package implements. */
export const specVersion = "0.2";

/**
 * Adds the Jsontron keywords (`rules`, `assert`, `report`, `let`) to an Ajv instance
 * and returns it.
 *
 * ```ts
 * import Ajv2020 from "ajv/dist/2020.js";
 * import { addJsontron } from "@devlooped/jsontron";
 *
 * const ajv = addJsontron(new Ajv2020({ allErrors: true }));
 * ```
 */
export function addJsontron<T extends Ajv>(ajv: T): T {
    for (const definition of keywordDefinitions()) ajv.addKeyword(definition);
    return ajv;
}
