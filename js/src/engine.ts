import type { Jq } from "jq-wasm";

/**
 * A jq engine as Jsontron needs it. Both methods are synchronous, as Ajv requires.
 *
 * The default engine is real jq 1.8 compiled to WebAssembly (`jq-wasm`); any other
 * engine that passes the conformance suite can be given to `loadJsontron`.
 */
export interface JqEngine {
    /**
     * Checks that `expression` is a valid jq program on its own, with the given variable
     * names (without `$`) declared. Must not run the expression.
     * @throws {JqCompileError} when the expression is not valid.
     */
    check(expression: string, variables: readonly string[]): void;

    /**
     * Runs `program` with `input` as its single input and returns its first output.
     * @throws {JqRuntimeError} when jq raises an error.
     */
    run(program: string, input: unknown): unknown;
}

/** A jq expression or program that does not compile. */
export class JqCompileError extends Error {
    override name = "JqCompileError";
}

/** A jq error raised while running a program. Its text is not normative. */
export class JqRuntimeError extends Error {
    override name = "JqRuntimeError";
}

/**
 * Wraps a `jq-wasm` handle (from `loadJq()` of `jq-wasm` or `jq-wasm/inline`) as a {@link JqEngine}.
 */
export function createJqWasmEngine(jq: Pick<Jq, "raw">): JqEngine {
    return {
        check(expression, variables) {
            const flags = variables.flatMap((name) => ["--argjson", name, "null"]);
            // An empty string input is an empty input stream: jq compiles the program
            // and runs it zero times.
            const result = jq.raw("", expression, flags);
            if (result.exitCode !== 0)
                throw new JqCompileError(result.stderr.trim() || `jq exited with code ${result.exitCode}`);
        },
        run(program, input) {
            // A string input is passed to jq as raw text, so serialize it ourselves.
            const result = jq.raw(JSON.stringify(input), program, ["-c"]);
            if (result.exitCode !== 0)
                throw new JqRuntimeError(result.stderr.trim() || `jq exited with code ${result.exitCode}`);
            const newline = result.stdout.indexOf("\n");
            const first = newline < 0 ? result.stdout : result.stdout.slice(0, newline);
            if (first.trim() === "")
                throw new JqRuntimeError("jq produced no output");
            return JSON.parse(first);
        },
    };
}
