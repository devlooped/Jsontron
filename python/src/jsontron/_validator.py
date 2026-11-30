"""The Jsontron keywords for `jsonschema` validator classes."""

from __future__ import annotations

import copy
import weakref
from collections.abc import Iterator, Mapping
from typing import Any, TypeVar, cast

import attrs
from jqlite import JqError
from jsonschema import Draft202012Validator, validators
from jsonschema.exceptions import SchemaError, ValidationError
from jsonschema.protocols import Validator

from ._compiler import cache
from ._lowering import KEYWORDS

V = TypeVar("V", bound=type[Validator])

# The root document of a validation.
#
# jsonschema gives keyword callbacks the validator and the instance at hand, not the document.
# The outermost `iter_errors` call works on a copy of the validator that it registers here with
# the document; `evolve`, which jsonschema calls for every subschema it applies (`descend`,
# `if`, `not`, `contains`, ...), registers each derived validator with the same document. A
# callback then finds the document from the validator it receives.
#
# Tying the document to the validator lineage, rather than to a ContextVar set around the
# outermost call, keeps it right when validations interleave: `iter_errors` is a generator, so a
# ContextVar set in its body would stay set in the caller's context between two errors and leak
# into another validation started meanwhile.
#
# Entries are keyed by id() and dropped by a weakref callback when the validator is collected,
# before its id can be reused. No lock: single dict operations are atomic, and a lock taken here
# could deadlock when garbage collection runs the callback on a thread that holds it.
_roots: dict[int, tuple[weakref.ref[Any], list[Any]]] = {}


def _register(validator: Any, root: list[Any]) -> None:
    key = id(validator)

    def drop(ref: weakref.ref[Any]) -> None:
        entry = _roots.get(key)
        if entry is not None and entry[0] is ref:
            _roots.pop(key, None)

    _roots[key] = (weakref.ref(validator, drop), root)


def _root_of(validator: Any) -> list[Any] | None:
    entry = _roots.get(id(validator))
    if entry is not None and entry[0]() is validator:
        return entry[1]
    return None


def _owner(schema: Mapping[str, Any]) -> str:
    # `rules` owns the evaluation of the rule set; without it `assert`, else `report`.
    return "rules" if "rules" in schema else "assert" if "assert" in schema else "report"


def _evaluating(keyword: str) -> Any:
    def evaluate(
        validator: Any, value: Any, instance: Any, schema: Mapping[str, Any]
    ) -> Iterator[ValidationError]:
        compiled = cache.get(schema)
        if compiled.program is None or _owner(schema) != keyword:
            return
        root = None
        if compiled.reads_root:
            box = _root_of(validator)
            root = box[0] if box is not None else instance
        try:
            results = compiled.program.evaluate({"root": root, "node": instance})
        except JqError as e:
            yield ValidationError(f"Jsontron evaluation error: {e}")
            return
        texts = results[0] if results else []
        for text in texts:
            yield ValidationError(text)

    evaluate.__name__ = f"jsontron_{keyword}"
    return evaluate


def _let(validator: Any, value: Any, instance: Any, schema: Mapping[str, Any]) -> None:
    # Never evaluates on its own; compiling reports an invalid `let` on first use.
    cache.get(schema)


_APPLICATORS_ONE = (
    "additionalProperties",
    "items",
    "additionalItems",
    "contains",
    "propertyNames",
    "if",
    "then",
    "else",
    "not",
    "unevaluatedItems",
    "unevaluatedProperties",
    "contentSchema",
)
_APPLICATORS_MANY = ("allOf", "anyOf", "oneOf", "prefixItems", "items")
_APPLICATORS_MAP = (
    "properties",
    "patternProperties",
    "$defs",
    "definitions",
    "dependentSchemas",
    "dependencies",
)


def _subschemas(schema: Mapping[str, Any]) -> Iterator[tuple[tuple[str | int, ...], Any]]:
    for keyword in _APPLICATORS_ONE:
        if keyword in schema:
            yield (keyword,), schema[keyword]
    for keyword in _APPLICATORS_MANY:
        value = schema.get(keyword)
        if isinstance(value, list):
            for index, item in enumerate(value):
                yield (keyword, index), item
    for keyword in _APPLICATORS_MAP:
        value = schema.get(keyword)
        if isinstance(value, Mapping):
            for name, item in value.items():
                yield (keyword, name), item


def check_jsontron(schema: Any) -> None:
    """Checks the Jsontron keywords of every schema object in `schema` (spec section 6).

    Raises `jsonschema.exceptions.SchemaError` for the first invalid one; on success the compiled
    rule sets are cached for validation.
    """
    seen: set[int] = set()
    pending: list[tuple[tuple[str | int, ...], Any]] = [((), schema)]
    while pending:
        path, node = pending.pop()
        if not isinstance(node, Mapping) or id(node) in seen:
            continue
        seen.add(id(node))
        if any(k in node for k in KEYWORDS):
            try:
                cache.get(node)
            except SchemaError as e:
                pointer = "/" + "/".join(str(p) for p in path)
                raise SchemaError(f"{e.message} (schema location '{pointer}')", path=path) from None
        pending.extend((path + sub, child) for sub, child in _subschemas(node))


def _same_dialect(one: Any, other: Any) -> bool:
    return bool(one.ID_OF(one.META_SCHEMA) == other.ID_OF(other.META_SCHEMA))


def extend(validator_class: V) -> V:
    """Returns a new validator class: `validator_class` with the Jsontron keywords."""
    extended: Any = validators.extend(
        validator_class,
        {
            "rules": _evaluating("rules"),
            "assert": _evaluating("assert"),
            "report": _evaluating("report"),
            "let": _let,
        },
    )
    base_iter_errors = extended.iter_errors
    base_evolve = extended.evolve
    base_check_schema = extended.check_schema.__func__

    def iter_errors(self: Any, instance: Any, *args: Any, **kwargs: Any) -> Iterator[Any]:
        if _root_of(self) is not None:
            yield from base_iter_errors(self, instance, *args, **kwargs)
            return
        top = copy.copy(self)
        _register(top, [instance])
        yield from base_iter_errors(top, instance, *args, **kwargs)

    def evolve(self: Any, **changes: Any) -> Any:
        child = base_evolve(self, **changes)
        child_class = type(child)
        if child_class is not extended and _same_dialect(child_class, extended):
            # A subschema that declares its `$schema` gets jsonschema's own class for that
            # dialect, without the Jsontron keywords: keep this class for the same dialect.
            child = extended(
                **{f.alias: getattr(child, f.name) for f in attrs.fields(child_class) if f.init}
            )
        root = _root_of(self)
        if root is not None and child is not self:
            _register(child, root)
        return child

    def check_schema(cls: Any, schema: Any, *args: Any, **kwargs: Any) -> None:
        base_check_schema(cls, schema, *args, **kwargs)
        check_jsontron(schema)

    extended.iter_errors = iter_errors
    extended.evolve = evolve
    extended.check_schema = classmethod(check_schema)
    return cast(V, extended)


JsontronValidator = extend(Draft202012Validator)
"""`Draft202012Validator` with the Jsontron keywords."""
JsontronValidator.__name__ = JsontronValidator.__qualname__ = "JsontronValidator"
