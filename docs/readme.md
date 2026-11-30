---
title: Home
layout: simple
og_type: website
---

<section class="jsontron-hero">
  <div>
    <p class="jsontron-eyebrow">Business rules for JSON Schema</p>
    <h1>The rules your schema cannot say, written in jq, next to the shape they check.</h1>
    <p class="lead">
      JSON Schema checks the shape of a document: types, required fields, formats.
      Jsontron adds the rules that cross fields and compare against the rest of the document,
      as four keywords whose expressions are <a href="https://jqlang.org">jq</a>.
      One specification, one conformance suite, and implementations for .NET, TypeScript and Python.
    </p>
    <div class="d-flex gap-3 mt-4 flex-wrap">
      <a href="#pick-your-language" class="btn btn-primary btn-lg"><i class="bi bi-code-slash" aria-hidden="true"></i> Pick your language</a>
      <a href="{{site.basepath}}/guide/" class="btn btn-outline-secondary btn-lg"><i class="bi bi-journal-check" aria-hidden="true"></i> The guide</a>
    </div>
  </div>
  <div class="jsontron-run" aria-label="A schema with a rule, a document, and the error it reports">
    <div class="jsontron-run-program"><span class="jsontron-run-label">Schema</span><pre>{
  "rules": [ {
    "context": ".orders[] | select(.total > 1000)",
    "asserts": [ {
      "test": ".discount >= $root.policy.minDiscount",
      "message": "order \\(.id): discount below policy"
    } ]
  } ]
}</pre></div>
    <div><span class="jsontron-run-label">Document</span><pre>{
  "policy": { "minDiscount": 0.1 },
  "orders": [
    { "id": "A-1", "total": 2500, "discount": 0.05 },
    { "id": "A-2", "total": 80, "discount": 0 }
  ]
}</pre></div>
    <div><span class="jsontron-run-label">Errors</span><pre>order A-1: discount below policy</pre></div>
  </div>
</section>

<h2 class="jsontron-section-title">Four keywords</h2>
<p class="jsontron-section-lead">
  They sit in any schema object, beside the standard keywords, and take part in <code>allOf</code>, <code>anyOf</code>,
  <code>not</code>, <code>if</code> and <code>$ref</code> like any other assertion.
</p>
<div class="jsontron-cards">
  <a class="jsontron-card" href="{{site.basepath}}/guide/keywords/#rules">
    <span class="jsontron-card-title"><code>rules</code></span>
    <span class="jsontron-card-note">Select nodes with a <code>context</code> expression, then check each one with asserts and reports.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/guide/keywords/#assert">
    <span class="jsontron-card-title"><code>assert</code></span>
    <span class="jsontron-card-note">A test that must hold for the value the schema object applies to.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/guide/keywords/#report">
    <span class="jsontron-card-title"><code>report</code></span>
    <span class="jsontron-card-note">The inverse: a test that must not hold, to call out a forbidden state.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/guide/keywords/#let">
    <span class="jsontron-card-title"><code>let</code></span>
    <span class="jsontron-card-note">Variables computed once and used by every test and message of the rules.</span>
  </a>
</div>

<h2 id="pick-your-language" class="jsontron-section-title">Pick your language</h2>
<p class="jsontron-section-lead">
  Each implementation is a set of real keywords of the most used JSON Schema library of its language, and
  evaluates jq with <a href="https://www.devlooped.com/jqlite/">jqlite</a>, so a rule gives the same result in all three.
  Each has its own guide, with the same topics under the same names.
</p>
<div class="jsontron-cards">
  {{~ for language in site.jsontron_languages ~}}
  <a class="jsontron-card" href="{{site.basepath}}/{{language.id}}/">
    <span class="jsontron-card-title"><span class="jsontron-language-tag" aria-hidden="true">{{language.tag}}</span>{{language.name}}</span>
    <span class="jsontron-card-package">{{language.package}}</span>
    <span class="jsontron-card-note">{{language.note}}</span>
  </a>
  {{~ end ~}}
</div>

<h2 class="jsontron-section-title">The same schema, three ways</h2>
<p class="jsontron-section-lead">
  The schema and the document above, in <code>schema</code> and <code>orders</code>, validated from each language.
  The schema is the same JSON everywhere.
</p>
<div class="jsontron-samples">
  <ul class="nav nav-tabs" role="tablist">
    {{~ for language in site.jsontron_languages ~}}
    <li class="nav-item" role="presentation">
      <button class="nav-link{{ for.first ? " active" : "" }}" id="sample-tab-{{language.id}}" data-bs-toggle="tab" data-bs-target="#sample-{{language.id}}" type="button" role="tab" aria-controls="sample-{{language.id}}" aria-selected="{{ for.first }}">{{language.name}}</button>
    </li>
    {{~ end ~}}
  </ul>
  <div class="tab-content">
    <div class="tab-pane show active" id="sample-dotnet" role="tabpanel" aria-labelledby="sample-tab-dotnet" tabindex="0">

```csharp
using Json.Schema;

Jsontron.MetaSchemas.Register(); // once per process: adds the keywords to JsonSchema.Net

var result = schema.Evaluate(orders, new EvaluationOptions { OutputFormat = OutputFormat.List });

foreach (var detail in result.Details ?? [])
    if (detail.Errors is { } errors)
        foreach (var error in errors.Values)
            Console.WriteLine(error); // order A-1: discount below policy
```

</div>
    <div class="tab-pane" id="sample-typescript" role="tabpanel" aria-labelledby="sample-tab-typescript" tabindex="0">

```typescript
import Ajv2020 from "ajv/dist/2020.js";
import { addJsontron } from "@devlooped/jsontron";

const ajv = addJsontron(new Ajv2020({ allErrors: true }));
const validate = ajv.compile(schema);

if (!validate(orders))
  for (const error of validate.errors ?? [])
    console.log(error.message); // order A-1: discount below policy
```

</div>
    <div class="tab-pane" id="sample-python" role="tabpanel" aria-labelledby="sample-tab-python" tabindex="0">

```python
from jsontron import JsontronValidator

JsontronValidator.check_schema(schema)  # the shape of the keywords and every jq expression

for error in JsontronValidator(schema).iter_errors(orders):
    print(error.message)  # order A-1: discount below policy
```

</div>
  </div>
</div>

<h2 class="jsontron-section-title">What every implementation shares</h2>
<p class="jsontron-section-lead">
  The keywords are defined once. These pages hold for every implementation, whichever language you validate from.
</p>
<div class="jsontron-cards">
  <a class="jsontron-card" href="{{site.basepath}}/guide/">
    <span class="jsontron-card-title"><i class="bi bi-journal-check" aria-hidden="true"></i>The guide</span>
    <span class="jsontron-card-note">How a rule set is evaluated, and where each keyword fits.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/guide/keywords/">
    <span class="jsontron-card-title"><i class="bi bi-braces-asterisk" aria-hidden="true"></i>Keywords</span>
    <span class="jsontron-card-note"><code>rules</code>, <code>assert</code>, <code>report</code> and <code>let</code>, with examples.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/guide/spec/">
    <span class="jsontron-card-title"><i class="bi bi-file-earmark-ruled" aria-hidden="true"></i>Specification</span>
    <span class="jsontron-card-note">The normative text: syntax, merge, evaluation, messages, build-time checks.</span>
  </a>
  <a class="jsontron-card" href="{{site.basepath}}/project/">
    <span class="jsontron-card-title"><i class="bi bi-diagram-3" aria-hidden="true"></i>The project</span>
    <span class="jsontron-card-note">How the specification, the suite and the implementations are kept equal.</span>
  </a>
</div>

<p class="jsontron-section-lead mt-5">
  Jsontron is open source under the <a href="https://github.com/devlooped/jsontron/blob/main/license.txt">MIT license</a>.
  Its use is subject to the <a href="https://github.com/devlooped/jsontron/blob/main/osmfeula.txt">Open Source Maintenance Fee EULA</a>:
  if you use it to generate revenue, <a href="https://github.com/sponsors/devlooped">sponsoring</a> is required.
</p>
