# Jsontron: implementation notes

Jsontron is a JSON Schema vocabulary (`rules`, `assert`, `report`, `let`) for Schematron-style
business rules written in jq. This repository holds the specification and one implementation
per language.

## Layout

| Path | Content |
|------|---------|
| `spec/jsontron.md` | Normative specification. The source of truth for behaviour. |
| `schemas/` | Meta-schema of the keywords (published on SchemaStore). The version of the meta-schema is the version of the spec. |
| `tests/` | Language-neutral conformance suite (JSON). Every implementation runs every file. |
| `dotnet/` | .NET: JsonSchema.Net keywords, jq by `JQLite`. NuGet `Jsontron`. |
| `js/` | JavaScript/TypeScript: Ajv keywords, jq by `@devlooped/jqlite`. npm `@devlooped/jsontron`. |
| `python/` | Python: `jsonschema` keywords, jq by `devlooped-jqlite`. PyPI `jsontron`. |
| `docs/` | The website, a Lunet site: see Website below. |

## Rules for changes

- Behaviour changes start in `spec/jsontron.md` and `tests/`, then reach every implementation
  in the same change. An implementation never special-cases a suite case.
- All three implementations share [`devlooped/jqlite`](https://github.com/devlooped/jqlite)
  (a portable profile of jq 1.8) for jq semantics. A difference between jqlite and jq 1.8
  outside the documented jqlite profile is a bug to fix in jqlite, not a reason to change a
  case.
- Each implementation is a real assertion keyword of its host library, so that it takes part
  in `if`, `not`, `anyOf`, `oneOf` and `$ref`. Post-processing annotations is not conforming.

## Key decisions

- **Shared jq engine**: all three implementations use `devlooped/jqlite` (`JQLite` on NuGet,
  `@devlooped/jqlite` on npm, `devlooped-jqlite` on PyPI), giving identical jq semantics,
  zero native/WASM dependencies, and synchronous evaluation everywhere.
- **Reference lowering** (spec section 7): a rule set compiles to one jq program with input
  `{root, node}` and the array of failure texts as output. JS and Python run this lowering;
  .NET evaluates expression by expression with `JQLite` variables; the suite keeps the two
  equal.
- **One error per failure**, in every language (spec section 5).
- **Default message is literal**: an item without `message` reports its `test` text as is.
- **Build-time checks**: every expression is checked in isolation, because text such as
  `true) , (false` is valid once embedded in the lowered program. Unbound `$variable`
  references are checked at evaluation time under `jqlite` (which treats unbound `$name` as
  a host variable).
- **Python root document**: `jsonschema` does not pass the root instance to keyword callbacks.
  The outermost `iter_errors` of the extended class registers the validator with the document,
  and `evolve()` registers every validator derived from it. A context variable was ruled out:
  `iter_errors` is a generator, so the variable would stay set between two errors and leak
  into an interleaved validation.
- **.NET errors**: a JsonSchema.Net keyword result holds one error string, so each Jsontron
  keyword evaluates a private subschema once per failure; failures appear as child results
  of the schema object, at `<schema path>/<keyword>`.
- **Message wrapping** (spec section 4) copies `\(...)` interpolations unchanged, because jq
  rejects `\"` inside an interpolation.
- **Go and Rust** are not implemented: santhosh-tekuri/jsonschema and the `jsonschema` crate
  do not give a custom keyword the root instance. The plan is to get a root accessor upstream
  rather than ship a wrapper API.
- **Java** is planned on networknt json-schema-validator with jqlite (when a Java port exists)
  or jackson-jq.
- **Versions**: one GitHub release publishes NuGet, npm and PyPI with the same version.

## Website

`docs/` is the website, a [Lunet](https://lunet.io) site (`config.scriban`) published to GitHub Pages
at https://www.devlooped.com/jsontron by `.github/workflows/site.yml`. `pwsh docs/build.ps1` builds it
into `docs/.lunet/build/www` and `pwsh docs/build.ps1 -Serve` serves it (`dotnet tool install -g lunet`).
It follows the jqlite website (devlooped/jqlite `docs/`): same layouts, styles and import script.

- General content is apart from the implementations: `docs/guide/` (the keywords, the same for every
  implementation) and `docs/project/` (how the parts fit, the suite, releases).
- Each implementation has a section, `docs/dotnet/`, `docs/typescript/` and `docs/python/`, with the
  same pages under the same file names (`jsontron_topics` in `config.scriban`): the language switcher
  takes a reader to the same topic in another language. A topic added to one section is added to all.
- The .NET API reference (`/dotnet/api/`) is generated from the XML documentation of
  `dotnet/Jsontron`; the other sections have a hand-written `api.md`.
- The site keeps no copy of a document of the repository: `docs/import.ps1` turns
  `spec/jsontron.md`, `tests/readme.md`, `js/readme.md` and `python/readme.md` into pages, with their
  links rewritten, in the git-ignored Lunet extension `docs/.lunet/extends/repo`. Edit the document,
  not the page. A change of behaviour that a guide page describes updates that page too.
- A page is a Scriban template: two opening or two closing braces in a row must not appear in its
  text or its code.

## Repository mechanics

- Many files are synced from `devlooped/oss` by dotnet-file (`.netconfig`). The .NET code
  lives in `dotnet/`, not the upstream `src/`: the `Directory.Build.*` and `nuget.config`
  entries are keyed by their `dotnet/` path, and the upstream `src/` paths are marked `skip`
  so that the sync does not recreate them. `.github/workflows/includes.yml` and `_config.yml`
  carry local edits and are also `skip`.
- `.github/copilot-instructions.md` is synced and still says `src/`; read it as `dotnet/`.
- `build.yml` and `publish.yml` are synced and cover .NET only. `js.yml` and `python.yml` are
  local and cover the other two, including publishing by OIDC trusted publishing.
- `changelog.md` is generated on release; do not edit it by hand.

## Adding a language

1. Pick the most used JSON Schema library that lets a custom keyword see its sibling keywords,
   run a step at schema compile time, and read the root instance.
2. Pick a jq engine; prefer `devlooped/jqlite` if available for the language, or one that
   tracks jq 1.8.
3. Implement normalization and merge (spec section 2), then either the lowering or direct
   evaluation, and a runner over `tests/*.json` as `tests/readme.md` describes.
4. Add a workflow, a row in the root `readme.md`, a row in the layout table above, and a website
   section (`jsontron_languages` in `docs/config.scriban`, and its folder in `docs/`).
