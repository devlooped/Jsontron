import type Ajv from "ajv/dist/core.js";
import { createJqWasmEngine, type JqEngine } from "./engine.js";
import { keywordDefinitions } from "./keywords.js";

export { createJqWasmEngine, JqCompileError, JqRuntimeError, type JqEngine } from "./engine.js";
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

/** Options of {@link loadJsontron}. */
export interface JsontronOptions {
    /**
     * The jq engine. Defaults to jq 1.8 in WebAssembly, loaded from `jq-wasm`.
     * Where the `.wasm` file cannot be fetched or read (some browsers and bundlers),
     * pass `createJqWasmEngine(await loadJq())` with `loadJq` from `jq-wasm/inline`.
     */
    engine?: JqEngine;
}

/** Adds the Jsontron keywords (`rules`, `assert`, `report`, `let`) to an Ajv instance and returns it. */
export type AddJsontron = <T extends Ajv>(ajv: T) => T;

/**
 * Loads the jq engine and returns the function that adds the Jsontron keywords to an
 * Ajv instance. Loading is asynchronous because WebAssembly is; everything after it,
 * `ajv.compile` and validation included, is synchronous.
 *
 * ```ts
 * import Ajv2020 from "ajv/dist/2020.js";
 * import { loadJsontron } from "ajv-jsontron";
 *
 * const addJsontron = await loadJsontron();
 * const ajv = addJsontron(new Ajv2020({ allErrors: true }));
 * ```
 */
export async function loadJsontron(options: JsontronOptions = {}): Promise<AddJsontron> {
    const engine = options.engine ?? createJqWasmEngine(await (await import("jq-wasm")).loadJq());
    return (ajv) => {
        for (const definition of keywordDefinitions(engine)) ajv.addKeyword(definition);
        return ajv;
    };
}
