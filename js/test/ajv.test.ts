import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { addJsontron, JsontronSchemaError, metaSchema, specVersion } from "../src/index.js";

const newAjv = () => addJsontron(new Ajv2020({ allErrors: true }));

describe("Ajv keywords", () => {
    it("exposes the meta-schema and the spec version", () => {
        expect(metaSchema.$id).toBe("https://www.schemastore.org/jsontron-0.2.json");
        expect(specVersion).toBe("0.2");
    });

    it("adds the keywords and returns the Ajv instance", () => {
        const ajv = new Ajv2020();
        expect(addJsontron(ajv)).toBe(ajv);
    });

    it("raises one error per failure, at the instance location", () => {
        const ajv = newAjv();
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
            {
                keyword: "rules",
                instancePath: "/order",
                schemaPath: "#/properties/order/rules",
                message: "[lines] line -1 must be positive",
                params: {},
            },
            { keyword: "rules", instancePath: "/order", message: "[lines] line 0 must be positive" },
        ]);
    });

    it("names the keyword that owns the rule set", () => {
        const ajv = newAjv();
        const validate = ajv.compile({ report: ".bad", let: { x: "1" } });
        expect(validate({ bad: true })).toBe(false);
        expect(validate.errors).toMatchObject([{ keyword: "report", message: ".bad" }]);
    });

    it("raises one error for a jq runtime error", () => {
        const ajv = newAjv();
        const validate = ajv.compile({ assert: [".a.b == 1", "false"] });
        expect(validate({ a: "text" })).toBe(false);
        expect(validate.errors).toHaveLength(1);
        expect(validate.errors?.[0]).toMatchObject({
            keyword: "assert",
            params: { evaluationError: expect.any(String) },
        });
        expect(validate.errors?.[0]?.message).toMatch(/^jq evaluation error: /);
    });

    it("reads $root from nested locations", () => {
        const ajv = newAjv();
        const data = { max: 2, items: [1, 3] };
        const validate = ajv.compile({ properties: { items: { items: { assert: ". <= $root.max" } } } });
        expect(validate(data)).toBe(false);
        expect(validate.errors).toMatchObject([
            { keyword: "assert", instancePath: "/items/1", message: ". <= $root.max" },
        ]);
    });

    it("checks a lone let at compile time without evaluating it", () => {
        const ajv = newAjv();
        const validate = ajv.compile({ let: { x: 'error("never")' } });
        expect(validate({})).toBe(true);
        expect(() => ajv.compile({ let: { x: ".a |" } })).toThrow(/Invalid jq in 'let\.x'/);
    });

    it("rejects invalid keyword values and jq when compiling", () => {
        const ajv = newAjv();
        expect(() => ajv.compile({ assert: { test: "true", flag: "a", role: "b" } })).toThrow(JsontronSchemaError);
        expect(() => ajv.compile({ rules: [{ context: "." }] })).toThrow(/Invalid 'rules'/);
        expect(() => ajv.compile({ assert: "true) , (false" })).toThrow(/Invalid jq in 'rules\[0\]\.asserts\[0\]\.test'/);
        expect(() => ajv.compile({ assert: "no_such_function" })).toThrow(/Invalid jq in 'rules\[0\]\.asserts\[0\]\.test'/);
    });

    it("keeps a comment that ends in a backslash from swallowing the program", () => {
        const ajv = newAjv();
        // jq 1.8 continues a comment onto the next line after a trailing backslash.
        const validate = ajv.compile({ assert: ". > 0 # comment \\" });
        expect(validate(1)).toBe(true);
        expect(validate(0)).toBe(false);
    });

    it("keeps strict mode on for other unknown keywords", () => {
        const ajv = newAjv();
        expect(() => ajv.compile({ assert: "true", asert: "typo" })).toThrow(/unknown keyword/);
    });

    it("takes part in applicators as an assertion", () => {
        const ajv = newAjv();
        const validate = ajv.compile({ if: { assert: '.kind == "a"' }, then: { required: ["x"] } });
        expect(validate({ kind: "a" })).toBe(false);
        expect(validate({ kind: "b" })).toBe(true);
        expect(validate({ kind: "a", x: 1 })).toBe(true);
    });
});
