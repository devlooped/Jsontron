---
title: "Jsontron for Python"
---

# Jsontron for Python

The PyPI package `jsontron` adds the Jsontron keywords to [jsonschema](https://python-jsonschema.readthedocs.io). `JsontronValidator` is jsonschema's `Draft202012Validator` with `rules`, `assert`, `report` and `let`, used like any jsonschema validator class, and their failures are ordinary `ValidationError`s. jq is evaluated by [`devlooped-jqlite`](https://pypi.org/project/devlooped-jqlite/), in pure Python.

## Requirements

- Python 3.11 or later.
- jsonschema 4.18 or later, attrs and devlooped-jqlite, which the package brings. No native extension.
- The package implements the [Jsontron 0.2 specification](../guide/spec.md); `jsontron.SPEC_VERSION` says so. It ships type information (`py.typed`).

## Getting it

```shell-session
$ python -m pip install jsontron
```

## A first example

```python
from jsontron import JsontronValidator

schema = {
    "type": "object",
    "required": ["orders", "policy"],
    "rules": [
        {
            "context": ".orders[] | select(.total > 1000)",
            "asserts": [
                {
                    "test": ".discount >= $root.policy.minDiscount",
                    "message": "order \\(.id): discount \\(.discount) is below policy",
                }
            ],
        }
    ],
}

orders = {
    "policy": {"minDiscount": 0.1},
    "orders": [
        {"id": "A-1", "total": 2500, "discount": 0.05},
        {"id": "A-2", "total": 80, "discount": 0},
    ],
}

JsontronValidator.check_schema(schema)
validator = JsontronValidator(schema)

print(validator.is_valid(orders))  # False
for error in validator.iter_errors(orders):
    print(f"{error.json_path} {error.validator}: {error.message}")
```

```text
False
$ rules: order A-1: discount 0.05 is below policy
```

The rule selects the orders over 1000, so only `A-1` is tested. The failure is reported at the location of the instance the schema object applies to, here the document itself, under the keyword `rules`: see [Validation results](errors.md).

## In this section

| Page | What it covers |
| --- | --- |
| [Building schemas](schemas.md) | `JsontronValidator`, `extend`, `check_schema` and `SchemaError` |
| [Validation results](errors.md) | the `ValidationError`s of failures and of evaluation errors |
| [API reference](api.md) | every public name of the package |
| [Package readme](package.md) | the readme published with the package |

The keywords themselves are described in [the guide](../guide/readme.md).
