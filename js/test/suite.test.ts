// Runs every file of the language-neutral conformance suite (../../tests/*.json) as
// tests/readme.md describes: Ajv 2020-12, strict mode on, allErrors.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020, { type ValidateFunction } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { JsontronSchemaError, loadJsontron } from "../src/index.js";

interface SuiteTest {
    description: string;
    data: unknown;
    valid: boolean;
    errors?: string[];
}

interface SuiteGroup {
    description: string;
    schema: unknown;
    buildError?: boolean;
    tests?: SuiteTest[];
}

const suiteDir = fileURLToPath(new URL("../../tests/", import.meta.url));
const files = readdirSync(suiteDir).filter((f) => f.endsWith(".json") && f !== "schema.json");
const JSONTRON_KEYWORDS = new Set(["rules", "assert", "report"]);

const addJsontron = await loadJsontron();
// Ajv's default strict mode (unknown keywords are errors), with every error collected.
const newAjv = () => addJsontron(new Ajv2020({ allErrors: true, logger: false }));

it("finds the suite files", () => {
    expect(files.length).toBeGreaterThan(0);
});

for (const file of files) {
    const groups = JSON.parse(readFileSync(join(suiteDir, file), "utf8")) as SuiteGroup[];
    describe(file, () => {
        for (const group of groups) {
            describe(group.description, () => {
                if (group.buildError) {
                    it("fails to compile", () => {
                        expect(() => newAjv().compile(group.schema as object)).toThrow(JsontronSchemaError);
                    });
                    return;
                }

                let compiled: ValidateFunction | undefined;
                const getValidate = () => (compiled ??= newAjv().compile(group.schema as object));
                for (const test of group.tests ?? []) {
                    it(test.description, () => {
                        const validate = getValidate();
                        const valid = validate(test.data);
                        const messages = (validate.errors ?? [])
                            .filter((e) => JSONTRON_KEYWORDS.has(e.keyword))
                            .map((e) => e.message ?? "");
                        expect({ valid, messages: valid ? [] : messages.sort() }).toEqual({
                            valid: test.valid,
                            messages: test.errors ? [...test.errors].sort() : valid ? [] : messages.sort(),
                        });
                    });
                }
            });
        }
    });
}
