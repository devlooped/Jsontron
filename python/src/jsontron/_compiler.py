"""Build time (spec section 6): shape checks, jq checks in isolation, lowering and caches."""

from __future__ import annotations

import json
import threading
from collections import OrderedDict
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources
from pathlib import Path
from typing import Any

import jq
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, best_match

from ._lowering import KEYWORDS, RuleSet, ShapeError, expressions, lower, normalize, references_root

META_SCHEMA_FILE = "jsontron-0.2.json"


def _read_meta_schema() -> Any:
    packaged = resources.files("jsontron") / META_SCHEMA_FILE
    if packaged.is_file():
        return json.loads(packaged.read_text(encoding="utf-8"))
    # Running from a source checkout (editable install, tests): the repository's single copy.
    repository = Path(__file__).resolve().parents[3] / "schemas" / META_SCHEMA_FILE
    return json.loads(repository.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def meta_schema() -> Any:
    """The Jsontron 0.2 meta-schema (`schemas/jsontron-0.2.json`)."""
    return _read_meta_schema()


@lru_cache(maxsize=1)
def _shape_validator() -> Draft202012Validator:
    return Draft202012Validator(meta_schema())


@dataclass(frozen=True)
class Compiled:
    """What a schema object compiles to. `program` is None when it has no rule set."""

    rule_set: RuleSet | None
    program: Any  # jq program; the jq package does not export its type
    reads_root: bool


@lru_cache(maxsize=4096)
def _check(expression: str, variables: frozenset[str]) -> None:
    jq.compile(expression, args=dict.fromkeys(variables))


@lru_cache(maxsize=1024)
def _program(text: str) -> Any:
    return jq.compile(text)


def compile_schema(schema: Mapping[str, Any]) -> Compiled:
    """Checks and compiles the Jsontron keywords of one schema object.

    Raises `jsonschema.exceptions.SchemaError` when they are invalid.
    """
    keywords = {k: schema[k] for k in KEYWORDS if k in schema}
    error = best_match(_shape_validator().iter_errors(keywords))
    if error is not None:
        location = "/".join(str(p) for p in error.absolute_path)
        raise SchemaError(f"Invalid Jsontron keyword at '{location}': {error.message}")
    try:
        rule_set = normalize(schema)
    except ShapeError as e:
        raise SchemaError(f"Invalid Jsontron keyword: {e}") from None
    for where, expression, variables in expressions(schema, rule_set):
        try:
            _check(expression, variables)
        except ValueError as e:
            raise SchemaError(f"Invalid jq in {where}: {expression!r}: {e}") from None
    if rule_set is None:
        return Compiled(rule_set=None, program=None, reads_root=False)
    text = lower(rule_set)
    try:
        program = _program(text)
    except ValueError as e:  # each part compiled on its own, so the whole should too
        raise SchemaError(f"Invalid lowered jq program: {e}") from None
    return Compiled(rule_set=rule_set, program=program, reads_root=references_root(rule_set))


class SchemaCache:
    """Compiled schema objects, by identity.

    Each entry keeps its schema object alive, so its `id()` cannot be reused by another object
    while the entry exists; the size bound keeps that from growing without limit. A schema
    object changed in place after its first use keeps its first compilation.
    """

    def __init__(self, maxsize: int = 4096) -> None:
        self._maxsize = maxsize
        self._entries: OrderedDict[int, tuple[Mapping[str, Any], Compiled]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, schema: Mapping[str, Any]) -> Compiled:
        key = id(schema)
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None and entry[0] is schema:
                self._entries.move_to_end(key)
                return entry[1]
        compiled = compile_schema(schema)
        with self._lock:
            self._entries[key] = (schema, compiled)
            self._entries.move_to_end(key)
            while len(self._entries) > self._maxsize:
                self._entries.popitem(last=False)
        return compiled

    def __len__(self) -> int:
        return len(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


cache = SchemaCache()
