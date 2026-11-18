"""The jsonschema integration: root document, re-entrancy, caching, build time, errors."""

from __future__ import annotations

import contextlib
import gc
import io
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import jsonschema
import pytest
from jsonschema import Draft7Validator, Draft202012Validator, validators
from jsonschema.exceptions import SchemaError, ValidationError
from referencing import Registry, Resource

import jsontron
from jsontron import JsontronValidator, extend
from jsontron._compiler import SchemaCache, cache

ROOT_SCHEMA: dict[str, Any] = {
    "$defs": {"item": {"assert": {"test": ". <= $root.max", "message": "\\(.) > \\($root.max)"}}},
    "properties": {
        "items": {"items": {"$ref": "#/$defs/item"}},
        "nested": {
            "properties": {
                "deep": {"items": {"assert": {"test": ". <= $root.max", "message": "deep \\(.)"}}}
            }
        },
    },
}


def messages(validator: Any, document: Any) -> list[str]:
    return sorted(e.message for e in validator.iter_errors(document))


class TestRoot:
    def test_nested_properties_items_and_ref(self) -> None:
        document = {"max": 3, "items": [1, 5], "nested": {"deep": [2, 9]}}
        assert messages(JsontronValidator(ROOT_SCHEMA), document) == ["5 > 3", "deep 9"]

    @pytest.mark.parametrize(
        ("keywords", "valid", "invalid"),
        [
            ({"if": {"assert": ". == $root.k"}, "then": {"const": 1}}, "y", "x"),
            ({"not": {"report": ". == $root.k"}}, "x", "y"),
            ({"anyOf": [{"assert": ". == $root.k"}, {"const": 1}]}, "x", "y"),
            ({"contains": {"assert": ". == $root.k"}}, ["y", "x"], ["y"]),
            ({"unevaluatedItems": {"assert": ". != $root.k"}}, ["y"], ["x"]),
        ],
    )
    def test_applicators_see_the_document(self, keywords: Any, valid: Any, invalid: Any) -> None:
        # `if`, `not`, `contains` and the unevaluated keywords derive validators with evolve()
        # and call is_valid() on them, with the nested value as instance.
        validator = JsontronValidator({"properties": {"a": keywords}})
        assert validator.is_valid({"k": "x", "a": valid})
        assert not validator.is_valid({"k": "x", "a": invalid})

    def test_two_validations_interleaved(self) -> None:
        first = JsontronValidator(ROOT_SCHEMA).iter_errors({"max": 1, "items": [2, 3, 4]})
        second = JsontronValidator(ROOT_SCHEMA).iter_errors({"max": 3, "items": [2, 3, 4]})
        got = [
            next(first).message,
            next(second).message,
            next(first).message,
            *[e.message for e in second],
            *[e.message for e in first],
        ]
        assert got == ["2 > 1", "4 > 3", "3 > 1", "4 > 1"]

    def test_same_validator_interleaved(self) -> None:
        validator = JsontronValidator(ROOT_SCHEMA)
        first = validator.iter_errors({"max": 1, "items": [2, 3]})
        second = validator.iter_errors({"max": 2, "items": [2, 3]})
        got = [next(first).message, next(second).message, next(first).message]
        assert got == ["2 > 1", "3 > 2", "3 > 1"]

    def test_validation_started_inside_another(self) -> None:
        inner_schema = {
            "properties": {
                "v": {"assert": {"test": ". == $root.want", "message": "inner \\($root.want)"}}
            }
        }

        def other(
            validator: Any, value: Any, instance: Any, schema: Any
        ) -> Iterator[ValidationError]:
            # A fresh validation of another document, while the outer one is in progress.
            for error in JsontronValidator(inner_schema).iter_errors({"want": 1, "v": 2}):
                yield ValidationError(error.message)

        outer = extend(validators.extend(Draft202012Validator, {"other": other}))
        schema = {
            "properties": {
                "x": {
                    "other": True,
                    "assert": {"test": ". == $root.want", "message": "outer \\($root.want)"},
                }
            }
        }
        assert messages(outer(schema), {"want": "w", "x": "z"}) == ["inner 1", "outer w"]

    def test_root_is_not_kept_after_validation(self) -> None:
        validator = JsontronValidator(ROOT_SCHEMA)
        before = len(jsontron._validator._roots)
        assert not validator.is_valid({"max": 1, "items": [2]})
        gc.collect()
        assert len(jsontron._validator._roots) == before


class TestDialect:
    SCHEMA_2020 = "https://json-schema.org/draft/2020-12/schema"

    def test_subschema_declaring_the_same_dialect_keeps_the_keywords(self) -> None:
        schema = {
            "$schema": self.SCHEMA_2020,
            "properties": {"a": {"$schema": self.SCHEMA_2020, "assert": ". < $root.max"}},
        }
        assert messages(JsontronValidator(schema), {"max": 1, "a": 2}) == [". < $root.max"]

    def test_ref_to_a_resource_declaring_its_dialect(self) -> None:
        item = {
            "$schema": self.SCHEMA_2020,
            "$id": "urn:example:item",
            "assert": {"test": ". < $root.max", "message": "\\(.) too big"},
        }
        registry = Registry().with_resource("urn:example:item", Resource.from_contents(item))
        schema = {"properties": {"items": {"items": {"$ref": "urn:example:item"}}}}
        validator = JsontronValidator(schema, registry=registry)
        assert messages(validator, {"max": 2, "items": [1, 3]}) == ["3 too big"]


class TestErrors:
    def test_one_error_per_failure_at_the_instance_location(self) -> None:
        schema = {
            "properties": {
                "a": {
                    "rules": [
                        {"context": ".[]", "asserts": [{"test": ". > 0", "message": "\\(.)"}]}
                    ]
                }
            }
        }
        errors = list(JsontronValidator(schema).iter_errors({"a": [0, -1, 2]}))
        assert [(e.message, e.validator, list(e.absolute_path)) for e in errors] == [
            ("0", "rules", ["a"]),
            ("-1", "rules", ["a"]),
        ]

    @pytest.mark.parametrize(
        ("schema", "owner"),
        [
            (
                {
                    "rules": [{"context": ".", "asserts": [{"test": "false"}]}],
                    "assert": "false",
                    "report": "true",
                },
                "rules",
            ),
            ({"assert": "false", "report": "true", "let": {"x": "1"}}, "assert"),
            ({"report": "true", "let": {"x": "1"}}, "report"),
        ],
    )
    def test_owner_keyword(self, schema: dict[str, Any], owner: str) -> None:
        errors = list(JsontronValidator(schema).iter_errors({}))
        assert errors
        assert {e.validator for e in errors} == {owner}

    def test_evaluation_error_is_one_error(self) -> None:
        schema = {"assert": [".a.b", "false"]}
        errors = list(JsontronValidator(schema).iter_errors({"a": "text"}))
        assert len(errors) == 1
        assert errors[0].message.startswith("Jsontron evaluation error:")

    def test_validate_raises(self) -> None:
        with pytest.raises(ValidationError, match="too small"):
            jsonschema.validate(
                {"n": 1},
                {"assert": {"test": ".n > 1", "message": "too small"}},
                cls=JsontronValidator,
            )


class TestBuild:
    def test_check_schema_points_at_the_schema_object(self) -> None:
        schema = {"properties": {"a": {"items": {}, "prefixItems": [{}, {"assert": ".a |"}]}}}
        with pytest.raises(SchemaError) as raised:
            JsontronValidator.check_schema(schema)
        assert list(raised.value.path) == ["properties", "a", "prefixItems", 1]
        assert "/properties/a/prefixItems/1" in raised.value.message

    def test_check_schema_still_checks_standard_keywords(self) -> None:
        with pytest.raises(SchemaError):
            JsontronValidator.check_schema({"type": 5})

    def test_values_that_are_not_schemas_are_not_checked(self) -> None:
        JsontronValidator.check_schema({"const": {"assert": 5}, "examples": [{"rules": []}]})

    def test_invalid_schema_fails_on_first_use(self) -> None:
        validator = JsontronValidator({"properties": {"a": {"assert": "$nope"}}})
        assert validator.is_valid({"b": 1})  # not applied yet
        with pytest.raises(SchemaError):
            validator.is_valid({"a": 1})

    def test_id_reuse_after_collection(self) -> None:
        # Schema objects created and dropped in turn often get the same id(); each must get its
        # own compilation.
        for i in range(50):
            schema = {"assert": {"test": f". == {i}", "message": f"not {i}"}}
            assert messages(JsontronValidator(schema), -1) == [f"not {i}"]
            del schema

    def test_schema_cache_is_bounded(self) -> None:
        small = SchemaCache(maxsize=2)
        schemas = [{"assert": f". == {i}"} for i in range(3)]
        compiled = [small.get(s) for s in schemas]
        assert len(small) == 2
        assert small.get(schemas[2]) is compiled[2]
        assert small.get(schemas[0]) is not compiled[0]

    def test_check_schema_fills_the_cache(self) -> None:
        cache.clear()
        JsontronValidator.check_schema(
            {"properties": {"a": {"assert": "true"}, "b": {"report": "false"}}}
        )
        assert len(cache) == 2


class TestExtend:
    def test_other_draft(self) -> None:
        validator_class = extend(Draft7Validator)
        schema = {"properties": {"a": {"assert": {"test": ". == $root.k", "message": "no"}}}}
        validator_class.check_schema(schema)
        assert messages(validator_class(schema), {"k": 1, "a": 2}) == ["no"]
        assert validator_class(schema).is_valid({"k": 1, "a": 1})

    def test_meta_schema_is_packaged(self) -> None:
        assert jsontron.meta_schema()["$id"] == "https://www.schemastore.org/jsontron-0.2.json"
        assert jsontron.SPEC_VERSION == "0.2"


def test_readme_quick_start() -> None:
    readme = (Path(__file__).resolve().parents[1] / "readme.md").read_text(encoding="utf-8")
    code = re.search(r"```python\n(.*?)```", readme, re.S)
    assert code is not None
    printed = io.StringIO()
    with contextlib.redirect_stdout(printed):
        exec(code.group(1), {})
    expected = [
        line.strip()[2:]
        for line in code.group(1).splitlines()
        if line.startswith("# ") and not line.startswith("# O-")
    ]
    expected.append("False")
    assert printed.getvalue().splitlines() == expected
