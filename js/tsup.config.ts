import { defineConfig } from "tsup";

// The meta-schema `../schemas/jsontron-0.2.json` is imported by `src/schema.ts`
// and bundled into both outputs: it is copied into the package at build time,
// never duplicated in the source tree.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  target: "node20",
  external: ["ajv", "@devlooped/jqlite"],
});
