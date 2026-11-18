"""Runs the language-neutral conformance suite (`../tests/*.json`) as `tests/readme.md` says."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema.exceptions import SchemaError

from jsontron import JsontronValidator

SUITE = Path(__file__).resolve().parents[2] / "tests"
JSONTRON = {"rules", "assert", "report"}

# Groups where the suite and the specification disagree, reported rather than worked around.
# Strict: once the suite or the specification is corrected, the pass shows up as a failure here.
DISCREPANCIES = {
    "locations: under properties and items, . is the nested value and $root the document": (
        'spec section 4 escapes every " of a plain-text message, also inside \\(...), and '
        'jq 1.8.2 rejects \\" there: "\\(.id // \\"?\\")" is a build error, not a valid schema'
    ),
}


def _files() -> list[Path]:
    files = sorted(p for p in SUITE.glob("*.json") if p.name != "schema.json")
    assert files, f"no suite files under {SUITE}"
    return files


def _cases() -> tuple[list[Any], list[Any]]:
    builds, tests = [], []
    for path in _files():
        for group in json.loads(path.read_text(encoding="utf-8")):
            name = f"{path.stem}: {group['description']}"
            if group.get("buildError"):
                builds.append(pytest.param(group["schema"], id=name))
                continue
            for test in group["tests"]:
                test_id = f"{name}: {test['description']}"
                reason = DISCREPANCIES.get(name)
                marks = [pytest.mark.xfail(reason=reason, strict=True)] if reason else []
                tests.append(pytest.param(group["schema"], test, id=test_id, marks=marks))
    return builds, tests


BUILD_ERRORS, TESTS = _cases()


def _jsontron_messages(errors: list[Any]) -> list[str]:
    """Messages of the errors the Jsontron keywords raised, at any depth."""
    messages: list[str] = []
    pending = list(errors)
    while pending:
        error = pending.pop()
        if error.validator in JSONTRON:
            messages.append(error.message)
        pending.extend(error.context)
    return messages


@pytest.mark.parametrize("schema", BUILD_ERRORS)
def test_build_error(schema: Any) -> None:
    with pytest.raises(SchemaError):
        JsontronValidator.check_schema(schema)


@pytest.mark.parametrize("schema", BUILD_ERRORS)
def test_build_error_without_check_schema(schema: Any) -> None:
    with pytest.raises(SchemaError):
        list(JsontronValidator(schema).iter_errors({}))


@pytest.mark.parametrize(("schema", "test"), TESTS)
def test_case(schema: Any, test: Any) -> None:
    JsontronValidator.check_schema(schema)
    errors = list(JsontronValidator(schema).iter_errors(test["data"]))
    assert (not errors) == test["valid"], [e.message for e in errors]
    if "errors" in test:
        assert sorted(_jsontron_messages(errors)) == sorted(test["errors"])
