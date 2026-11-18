"""Jsontron: Schematron-style business rules in JSON Schema, with jq expressions.

`JsontronValidator` is `jsonschema.Draft202012Validator` with the Jsontron keywords `rules`,
`assert`, `report` and `let`; `extend` adds them to another validator class.
"""

from ._compiler import meta_schema
from ._validator import JsontronValidator, check_jsontron, extend

SPEC_VERSION = "0.2"
"""The version of the Jsontron specification this package implements."""

__all__ = ["SPEC_VERSION", "JsontronValidator", "check_jsontron", "extend", "meta_schema"]
