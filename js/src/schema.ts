import Ajv2020 from "ajv/dist/2020.js";
import type { ValidateFunction } from "ajv";
import metaSchemaJson from "../../schemas/jsontron-0.2.json";
import { JsontronSchemaError } from "./types.js";

/** The Jsontron 0.2 meta-schema (`https://www.schemastore.org/jsontron-0.2.json`). */
export const metaSchema: Readonly<Record<string, unknown>> = metaSchemaJson;

/** The Jsontron keywords, in the order that decides which one evaluates the rule set. */
export const KEYWORDS = ["rules", "assert", "report", "let"] as const;
export type Keyword = (typeof KEYWORDS)[number];

let validators: Record<Keyword, ValidateFunction> | undefined;

function getValidators(): Record<Keyword, ValidateFunction> {
    if (!validators) {
        // A private instance, so that the options of the host Ajv do not change what is rejected.
        const ajv = new Ajv2020({ allErrors: true, strict: false });
        ajv.addSchema(metaSchemaJson);
        const id = metaSchemaJson.$id;
        validators = Object.fromEntries(
            KEYWORDS.map((k) => [k, ajv.compile({ $ref: `${id}#/properties/${k}` })]),
        ) as Record<Keyword, ValidateFunction>;
    }
    return validators;
}

/**
 * Validates the value of one Jsontron keyword against the meta-schema.
 * @throws {JsontronSchemaError} when it does not match.
 */
export function validateKeyword(keyword: Keyword, value: unknown): void {
    const validate = getValidators()[keyword];
    if (validate(value)) return;
    const details = (validate.errors ?? [])
        .map((e) => `${keyword}${e.instancePath} ${e.message}`)
        .join("; ");
    throw new JsontronSchemaError(`Invalid '${keyword}': ${details}`);
}
