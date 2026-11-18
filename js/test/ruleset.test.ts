import { describe, expect, it } from "vitest";
import { buildRuleSet } from "../src/ruleset.js";
import { JsontronSchemaError } from "../src/types.js";

describe("buildRuleSet", () => {
    it("has no rules without rules, assert or report", () => {
        expect(buildRuleSet({ type: "object" })).toEqual({ let: [], rules: [] });
        expect(buildRuleSet({ let: { x: "1" } })).toEqual({ let: [{ name: "x", expression: "1" }], rules: [] });
    });

    it("turns sugar strings into items and merges assert and report into one rule", () => {
        expect(buildRuleSet({ assert: ".a", report: [".b", { test: ".c", message: "m" }] })).toEqual({
            let: [],
            rules: [
                {
                    context: ".",
                    let: [],
                    asserts: [{ test: ".a" }],
                    reports: [{ test: ".b" }, { test: ".c", message: "m" }],
                },
            ],
        });
    });

    it("appends sugar to the first rule whose context is exactly '.'", () => {
        const ruleSet = buildRuleSet({
            rules: [
                { context: " . ", asserts: [{ test: "1" }] },
                { id: "first", context: ".", let: { n: ".n" }, asserts: [{ test: "2" }], reports: [{ test: "3" }] },
                { context: ".", asserts: [{ test: "4" }] },
            ],
            assert: "5",
            report: { test: "6" },
        });
        expect(ruleSet.rules.map((r) => [r.context, r.asserts.map((a) => a.test), r.reports.map((a) => a.test)])).toEqual([
            [" . ", ["1"], []],
            [".", ["2", "5"], ["3", "6"]],
            [".", ["4"], []],
        ]);
        expect(ruleSet.rules[1]?.let).toEqual([{ name: "n", expression: ".n" }]);
    });

    it("adds a new '.' rule after the others when none exists", () => {
        const ruleSet = buildRuleSet({ rules: [{ context: ".items[]", asserts: [{ test: "1" }] }], assert: "2" });
        expect(ruleSet.rules.map((r) => r.context)).toEqual([".items[]", "."]);
        expect(ruleSet.rules[1]).toEqual({ context: ".", let: [], asserts: [{ test: "2" }], reports: [] });
    });

    it("keeps let bindings in document order", () => {
        expect(buildRuleSet({ let: { b: "1", a: "2", _c: "3" }, assert: "true" }).let.map((b) => b.name)).toEqual([
            "b",
            "a",
            "_c",
        ]);
    });

    it("trims labels and reads role as flag", () => {
        const ruleSet = buildRuleSet({
            rules: [{ id: " r ", context: ".", asserts: [{ test: "1", id: " i ", role: " error " }] }],
        });
        expect(ruleSet.rules[0]).toMatchObject({ id: "r", asserts: [{ test: "1", id: "i", flag: "error" }] });
    });

    it.each([
        ["assert must be a string, object or array", { assert: 5 }],
        ["assert string must not be empty", { assert: "" }],
        ["rules must not be empty", { rules: [] }],
        ["rule requires asserts or reports", { rules: [{ context: "." }] }],
        ["rule items must be objects", { rules: [{ context: ".", asserts: ["true"] }] }],
        ["flag and role together", { assert: { test: "1", flag: "a", role: "b" } }],
        ["blank id", { assert: { test: "1", id: "  " } }],
        ["blank flag", { rules: [{ context: ".", reports: [{ test: "1", flag: "\t" }] }] }],
        ["let binds root", { let: { root: "1" } }],
        ["let name not an identifier", { let: { "my-var": "1" } }],
        ["let value not a string", { let: { x: 1 } }],
        ["unknown item property", { assert: { test: "1", severity: "x" } }],
    ])("rejects %s", (_, schema) => {
        expect(() => buildRuleSet(schema)).toThrow(JsontronSchemaError);
    });
});
