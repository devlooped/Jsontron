import Ajv2020 from "ajv/dist/2020.js";
import { loadJq } from "jq-wasm";
import { describe, expect, it } from "vitest";
import {
    createJqWasmEngine,
    JqCompileError,
    JqRuntimeError,
    JsontronSchemaError,
    loadJsontron,
    metaSchema,
    specVersion,
    type JqEngine,
} from "../src/index.js";

const jqEngine = createJqWasmEngine(await loadJq());

/** Records the inputs given to `run`. */
function recording(engine: JqEngine) {
    const inputs: unknown[] = [];
    const checks: [string, readonly string[]][] = [];
    const wrapped: JqEngine = {
        check: (expression, variables) => {
            checks.push([expression, variables]);
            engine.check(expression, variables);
        },
        run: (program, input) => {
            inputs.push(input);
            return engine.run(program, input);
        },
    };
    return { engine: wrapped, inputs, checks };
}

const newAjv = async (engine: JqEngine = jqEngine) =>
    (await loadJsontron({ engine }))(new Ajv2020({ allErrors: true }));

describe("jq-wasm engine", () => {
    it("checks without running", () => {
        expect(() => jqEngine.check("error(\"boom\")", [])).not.toThrow();
        expect(() => jqEngine.check("$x + $root", ["x", "root"])).not.toThrow();
        expect(() => jqEngine.check("$x", [])).toThrow(JqCompileError);
        expect(() => jqEngine.check(".a |", [])).toThrow(JqCompileError);
    });

    it("runs and returns the first output, or throws on a jq error", () => {
        expect(jqEngine.run("[.a, 1]", { a: "x" })).toEqual(["x", 1]);
        expect(jqEngine.run(".", "a string")).toBe("a string");
        expect(() => jqEngine.run('error("boom")', null)).toThrow(JqRuntimeError);
    });
});

describe("Ajv keywords", () => {
    it("exposes the meta-schema and the spec version", () => {
        expect(metaSchema.$id).toBe("https://www.schemastore.org/jsontron-0.2.json");
        expect(specVersion).toBe("0.2");
    });

    it("loads the default engine and returns the Ajv instance", async () => {
        const ajv = new Ajv2020();
        expect((await loadJsontron())(ajv)).toBe(ajv);
    });

    it("raises one error per failure, at the instance location", async () => {
        const ajv = await newAjv();
        const validate = ajv.compile({
            properties: {
                order: {
                    rules: [
                        {
                            id: "lines",
                            context: ".lines[]",
                            asserts: [{ test: ". > 0", message: "line \\(.) must be positive" }],
                        },
                    ],
                },
            },
        });
        expect(validate({ order: { lines: [1, -1, 0] } })).toBe(false);
        expect(validate.errors).toMatchObject([
            { keyword: "rules", instancePath: "/order", schemaPath: "#/properties/order/rules", message: "[lines] line -1 must be positive", params: {} },
            { keyword: "rules", instancePath: "/order", message: "[lines] line 0 must be positive" },
        ]);
    });

    it("names the keyword that owns the rule set", async () => {
        const ajv = await newAjv();
        const validate = ajv.compile({ report: ".bad", let: { x: "1" } });
        expect(validate({ bad: true })).toBe(false);
        expect(validate.errors).toMatchObject([{ keyword: "report", message: ".bad" }]);
    });

    it("raises one error for a jq runtime error", async () => {
        const ajv = await newAjv();
        const validate = ajv.compile({ assert: [".a.b == 1", "false"] });
        expect(validate({ a: "text" })).toBe(false);
        expect(validate.errors).toHaveLength(1);
        expect(validate.errors?.[0]).toMatchObject({ keyword: "assert", params: { evaluationError: expect.any(String) } });
        expect(validate.errors?.[0]?.message).toMatch(/^jq evaluation error: /);
    });

    it("passes the root document only when an expression reads $root", async () => {
        const { engine, inputs } = recording(jqEngine);
        const ajv = await newAjv(engine);
        const data = { max: 2, items: [1, 3] };
        const withRoot = ajv.compile({ properties: { items: { items: { assert: ". <= $root.max" } } } });
        expect(withRoot(data)).toBe(false);
        expect(inputs).toEqual([
            { root: data, node: 1 },
            { root: data, node: 3 },
        ]);

        inputs.length = 0;
        const withoutRoot = ajv.compile({ properties: { items: { items: { assert: ". <= 2" } } } });
        expect(withoutRoot(data)).toBe(false);
        expect(inputs).toEqual([
            { root: null, node: 1 },
            { root: null, node: 3 },
        ]);
    });

    it("checks every expression at compile time, and a lone let without evaluating it", async () => {
        const { engine, checks, inputs } = recording(jqEngine);
        const ajv = await newAjv(engine);
        const validate = ajv.compile({ let: { x: "error(\"never\")" } });
        expect(checks).toEqual([['error("never")', ["root"]]]);
        expect(validate({})).toBe(true);
        expect(inputs).toEqual([]);
    });

    it("rejects invalid keyword values and jq when compiling", async () => {
        const ajv = await newAjv();
        expect(() => ajv.compile({ assert: { test: "true", flag: "a", role: "b" } })).toThrow(JsontronSchemaError);
        expect(() => ajv.compile({ rules: [{ context: "." }] })).toThrow(/Invalid 'rules'/);
        expect(() => ajv.compile({ assert: "true) , (false" })).toThrow(/Invalid jq in 'rules\[0\]\.asserts\[0\]\.test'/);
        expect(() => ajv.compile({ let: { x: "$y" } })).toThrow(/Invalid jq in 'let\.x'/);
    });

    it("keeps a comment that ends in a backslash from swallowing the program", async () => {
        const ajv = await newAjv();
        // jq 1.8 continues a comment onto the next line after a trailing backslash.
        const validate = ajv.compile({ assert: ". > 0 # comment \\" });
        expect(validate(1)).toBe(true);
        expect(validate(0)).toBe(false);
    });

    it("keeps strict mode on for other unknown keywords", async () => {
        const ajv = await newAjv();
        expect(() => ajv.compile({ assert: "true", asert: "typo" })).toThrow(/unknown keyword/);
    });

    it("takes part in applicators as an assertion", async () => {
        const ajv = await newAjv();
        const validate = ajv.compile({ if: { assert: '.kind == "a"' }, then: { required: ["x"] } });
        expect(validate({ kind: "a" })).toBe(false);
        expect(validate({ kind: "b" })).toBe(true);
        expect(validate({ kind: "a", x: 1 })).toBe(true);
    });
});
