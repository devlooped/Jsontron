import { describe, expect, it } from "vitest";
import { expressions, lowerRuleSet } from "../src/lowering.js";
import { messageExpression, messagePrefix } from "../src/messages.js";
import { buildRuleSet } from "../src/ruleset.js";

describe("messageExpression", () => {
    it("wraps plain text as a jq string, escaping quotes and control characters", () => {
        expect(messageExpression('field "a" is\nrequired\tnow\r')).toBe('"field \\"a\\" is\\nrequired\\tnow\\r"');
    });

    it("keeps backslashes so interpolation works", () => {
        expect(messageExpression("Line \\(.sku) costs \\\\ 2")).toBe('"Line \\(.sku) costs \\\\ 2"');
    });

    it("uses a message that starts with a quote as is, ignoring leading whitespace", () => {
        expect(messageExpression('"got " + .b')).toBe('"got " + .b');
        expect(messageExpression('  "x" + "y"')).toBe('  "x" + "y"');
    });

    it("wraps the empty message", () => {
        expect(messageExpression("")).toBe('""');
    });
});

describe("messagePrefix", () => {
    it("joins the labels that are set, then one space", () => {
        expect(messagePrefix("orders", { id: "high-value", flag: "warning" })).toBe("[orders][high-value][flag=warning] ");
        expect(messagePrefix(undefined, { id: "i" })).toBe("[i] ");
        expect(messagePrefix("r", {})).toBe("[r] ");
        expect(messagePrefix(undefined, { flag: "info" })).toBe("[flag=info] ");
    });

    it("is empty without labels", () => {
        expect(messagePrefix(undefined, {})).toBe("");
    });
});

describe("lowerRuleSet", () => {
    it("produces the program of the spec example", () => {
        const { program, usesRoot } = lowerRuleSet(
            buildRuleSet({
                let: { cap: ".policy.cap" },
                rules: [
                    {
                        id: "orders",
                        context: ".orders[]",
                        asserts: [{ test: ".lines <= $cap", message: "order \\(.id) over cap" }],
                    },
                ],
                report: ".locked",
            }),
        );
        const STR = 'if type == "string" then . elif . == null then "" else tojson end';
        expect(program).toBe(
            ".root as $root | .node | first((.policy.cap\n\n), null) as $cap | [ " +
                "((.orders[]\n\n) | ((if ([(.lines <= $cap\n\n)] | length > 0 and all(.[]; . != null and . != false)) " +
                `then empty else ("[orders] " + (try first((("order \\(.id) over cap"\n\n) | ${STR}), "") catch "")) end))), ` +
                "((.\n\n) | ((if ([(.locked\n\n)] | length > 0 and all(.[]; . != null and . != false)) " +
                'then ".locked" else empty end))) ]',
        );
        expect(usesRoot).toBe(false);
    });

    it("puts asserts before reports and rule-level let after the context", () => {
        const { program } = lowerRuleSet(
            buildRuleSet({
                rules: [{ context: ".a", let: { n: ".n" }, reports: [{ test: "R" }], asserts: [{ test: "A" }] }],
            }),
        );
        expect(program).toContain("((.a\n\n) | first((.n\n\n), null) as $n | ((if ([(A\n\n)]");
        expect(program.indexOf("(A\n\n)")).toBeLessThan(program.indexOf("(R\n\n)"));
    });

    it("uses the prefixed test text, as a JSON string, when there is no message", () => {
        const { program } = lowerRuleSet(buildRuleSet({ assert: { id: "x", test: '"\\(.a)" == "x"' } }));
        expect(program).toContain(`else ${JSON.stringify('[x] "\\(.a)" == "x"')} end`);
    });

    it("detects $root in any expression, but not a longer name", () => {
        expect(lowerRuleSet(buildRuleSet({ assert: { test: "true", message: "\\($root.a)" } })).usesRoot).toBe(true);
        expect(lowerRuleSet(buildRuleSet({ let: { r: "$root" }, assert: "$r" })).usesRoot).toBe(true);
        expect(lowerRuleSet(buildRuleSet({ let: { rootx: "1" }, assert: "$rootx" })).usesRoot).toBe(false);
    });
});

describe("expressions", () => {
    it("declares the variables in scope for each expression", () => {
        const scoped = expressions(
            buildRuleSet({
                let: { a: "1", b: "$a" },
                rules: [
                    { context: "C1", let: { x: "X", a: "A2" }, asserts: [{ test: "T1", message: "M1" }] },
                    { context: "C2", reports: [{ test: "T2" }] },
                ],
            }),
        );
        expect(scoped.map((s) => [s.where, s.expression, s.variables])).toEqual([
            ["let.a", "1", ["root"]],
            ["let.b", "$a", ["root", "a"]],
            ["rules[0].context", "C1", ["root", "a", "b"]],
            ["rules[0].let.x", "X", ["root", "a", "b"]],
            ["rules[0].let.a", "A2", ["root", "a", "b", "x"]],
            ["rules[0].asserts[0].test", "T1", ["root", "a", "b", "x"]],
            ["rules[0].asserts[0].message", '"M1"', ["root", "a", "b", "x"]],
            ["rules[1].context", "C2", ["root", "a", "b"]],
            ["rules[1].reports[0].test", "T2", ["root", "a", "b"]],
        ]);
    });
});
