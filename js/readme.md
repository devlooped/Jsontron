# ajv-jsontron

[Jsontron](../readme.md) for [Ajv](https://ajv.js.org): Schematron-style `rules`, `assert`,
`report` and `let` keywords for JSON Schema (draft 2020-12), whose `context` and `test`
expressions are [jq](https://jqlang.org). jq runs as real jq 1.8 compiled to WebAssembly
([`jq-wasm`](https://www.npmjs.com/package/jq-wasm)).

- Structural validation stays with JSON Schema; cross-field business rules sit next to it.
- Implements the [Jsontron 0.2 specification](../spec/jsontron.md) and passes its
  [conformance suite](../tests/readme.md).
- Every jq expression is checked when the schema is compiled; Ajv strict mode stays on.

## Quick start

```sh
npm install ajv ajv-jsontron
```

```js
import Ajv2020 from "ajv/dist/2020.js";
import { loadJsontron } from "ajv-jsontron";

// Once per process: loads the jq WebAssembly module.
const addJsontron = await loadJsontron();
const ajv = addJsontron(new Ajv2020({ allErrors: true }));

const validate = ajv.compile({
  type: "object",
  required: ["orders", "policy", "approvedCustomers"],
  rules: [
    {
      context: ".orders[] | select(.total > 1000)",
      asserts: [
        {
          test: ".discount >= ($root.policy.minHighValueDiscount // 0.1)",
          message: "High-value order \\(.id) discount \\(.discount) is below policy",
        },
        {
          test: ".customer.id | IN($root.approvedCustomers[])",
          message: "Customer \\(.customer.id) is not on the approved list",
        },
      ],
    },
  ],
});

const valid = validate({
  policy: { minHighValueDiscount: 0.15 },
  approvedCustomers: ["acme", "globex"],
  orders: [
    { id: "O-1001", total: 2500, discount: 0.05, customer: { id: "initech" } },
    { id: "O-1002", total: 80, discount: 0, customer: { id: "unknown" } },
  ],
});

// O-1001 fails both asserts (discount + customer).
// O-1002 is ignored by the rule (total ≤ 1000).
console.log(valid); // false
console.log(validate.errors.map((e) => e.message));
// [ 'High-value order O-1001 discount 0.05 is below policy',
//   'Customer initech is not on the approved list' ]
```

The keywords, messages, labels and `let` bindings are described in the
[root readme](../readme.md#keywords) and defined by the [specification](../spec/jsontron.md).

## Loading is asynchronous, validation is not

`loadJsontron()` returns a promise because WebAssembly modules load asynchronously. It
resolves to `addJsontron(ajv)`, which adds the four keywords to any Ajv instance and returns
it. From then on everything is synchronous, as Ajv requires: `ajv.compile` checks every jq
expression and throws a `JsontronSchemaError` for an invalid keyword value or invalid jq,
and validation runs jq synchronously.

Load once and reuse `addJsontron` for every Ajv instance.

## Errors

Each failed assert or report is one Ajv error, at the instance location of the schema object
that holds the keywords:

```js
{ keyword: "rules", instancePath: "/order", schemaPath: "#/properties/order/rules",
  message: "[orders][flag=warning] order O-1 discount is below policy", params: {} }
```

`keyword` is the keyword that evaluates the schema object's rule set: `rules` when present,
else `assert`, else `report`. A jq error while evaluating (in a `let`, `context` or `test`)
discards the failures of that rule set and raises a single error whose `params` is
`{ evaluationError: "<jq error text>" }`.

## The jq engine

The default engine is `jq-wasm`. Pass another one with the `engine` option; it implements
`JqEngine`:

```ts
interface JqEngine {
  /** Throws JqCompileError when `expression` is not valid jq with these variables declared. Never runs it. */
  check(expression: string, variables: readonly string[]): void;
  /** Runs `program` on `input` and returns its first output; throws JqRuntimeError on a jq error. */
  run(program: string, input: unknown): unknown;
}
```

Each schema object becomes one jq program (the
[reference lowering](../spec/jsontron.md#7-reference-lowering)): input `{ root, node }`,
output the array of failure texts. An engine only has to compile and run plain jq.

### Browsers

In Node.js and in bundlers that serve `.wasm` files, the default works as is. Elsewhere, use
the build of `jq-wasm` that inlines the WebAssembly module (larger, but needs no file):

```js
import { loadJq } from "jq-wasm/inline";
import { createJqWasmEngine, loadJsontron } from "ajv-jsontron";

const addJsontron = await loadJsontron({ engine: createJqWasmEngine(await loadJq()) });
```

## Performance

Each evaluation of a schema object is one call into jq, which serializes its input to JSON.
Measured with jq-wasm 3.0 (jq 1.8.2) on Node.js:

- about **0.6 ms** per jq call;
- about **3.4 ms** per call when the program reads `$root` and the document holds a
  2,000-item array, because the whole document is serialized on each call;
- a schema with a rule set under `items` that reads `$root`, over 2,000 items, took
  **3.5 to 6.8 s**: 2,000 calls, each serializing the whole document. The same check as one
  rule at the root with `context: ".items[]"` took **9 ms**: one call for all items.

The root document is passed to jq only when an expression of the rule set references
`$root`. Prefer one rule at the level of the array to a rule set under `items`, especially
when it reads `$root`.
A native TypeScript jq engine, planned, removes the serialization cost.

## Requirements

- Node.js 20 or later; ESM and CommonJS builds.
- Ajv 8 (peer dependency); the suite runs with `ajv/dist/2020`.
- Implements Jsontron specification 0.2 (`specVersion`); the meta-schema is exported as
  `metaSchema`.

## Development

```sh
npm install
npm test           # unit tests and the conformance suite in ../tests
npm run typecheck
npm run build      # dist/: ESM, CommonJS and type declarations
```
