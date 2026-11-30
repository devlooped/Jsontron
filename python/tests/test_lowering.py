"""Normalization, merge, message preparation and the lowering, without a validator."""

from __future__ import annotations

import jqlite
import pytest

from jsontron._lowering import (
    Item,
    Rule,
    RuleSet,
    ShapeError,
    expressions,
    lower,
    message_expression,
    normalize,
    prefix,
    references_root,
)


def run(schema: dict, node: object, root: object = None) -> list[str]:
    rule_set = normalize(schema)
    assert rule_set is not None
    return jqlite.parse(lower(rule_set)).evaluate({"root": root, "node": node})[0]


class TestNormalize:
    def test_no_rule_set_without_rules_assert_report(self) -> None:
        assert normalize({"let": {"x": "1"}}) is None
        assert normalize({"type": "object"}) is None

    def test_sugar_forms(self) -> None:
        rule_set = normalize({"assert": ".a", "report": [".b", {"test": ".c", "message": "m"}]})
        assert rule_set == RuleSet(
            rules=(
                Rule(
                    context=".",
                    asserts=(Item(test=".a"),),
                    reports=(Item(test=".b"), Item(test=".c", message="m")),
                ),
            )
        )

    def test_sugar_appends_to_first_dot_rule(self) -> None:
        rule_set = normalize(
            {
                "rules": [
                    {"context": ".x", "asserts": [{"test": "1"}]},
                    {"id": "r", "context": ".", "let": {"v": "2"}, "reports": [{"test": "3"}]},
                    {"context": ".", "asserts": [{"test": "4"}]},
                ],
                "assert": "5",
                "report": "6",
            }
        )
        assert rule_set is not None
        assert [r.context for r in rule_set.rules] == [".x", ".", "."]
        merged = rule_set.rules[1]
        assert merged.id == "r"
        assert merged.lets == (("v", "2"),)
        assert merged.asserts == (Item(test="5"),)
        assert merged.reports == (Item(test="3"), Item(test="6"))
        assert rule_set.rules[2].asserts == (Item(test="4"),)

    def test_context_must_be_exactly_dot(self) -> None:
        rule_set = normalize(
            {"rules": [{"context": " .", "asserts": [{"test": "1"}]}], "assert": "2"}
        )
        assert rule_set is not None
        assert [r.context for r in rule_set.rules] == [" .", "."]
        assert rule_set.rules[1] == Rule(context=".", asserts=(Item(test="2"),))

    def test_schema_let_is_kept_in_order(self) -> None:
        rule_set = normalize({"let": {"b": "1", "a": "2"}, "assert": "true"})
        assert rule_set is not None
        assert rule_set.lets == (("b", "1"), ("a", "2"))

    def test_labels_are_trimmed_and_role_is_flag(self) -> None:
        rule_set = normalize({"assert": {"test": "1", "id": " a ", "role": "\twarn "}})
        assert rule_set is not None
        assert rule_set.rules[0].asserts == (Item(test="1", id="a", flag="warn"),)

    @pytest.mark.parametrize(
        "item",
        [
            {"test": "1", "flag": "a", "role": "b"},
            {"test": "1", "id": "  "},
            {"test": "1", "flag": " "},
        ],
    )
    def test_invalid_items(self, item: dict) -> None:
        with pytest.raises(ShapeError):
            normalize({"assert": item})

    def test_blank_rule_id(self) -> None:
        with pytest.raises(ShapeError):
            normalize({"rules": [{"context": ".", "id": " ", "asserts": [{"test": "1"}]}]})


class TestMessages:
    @pytest.mark.parametrize(
        ("message", "expression"),
        [
            ("plain", '"plain"'),
            ('say "hi"', '"say \\"hi\\""'),
            ("a\nb\rc\td", '"a\\nb\\rc\\td"'),
            ("\\(.x) kept", '"\\(.x) kept"'),
            ('"already" + "jq"', '"already" + "jq"'),
            ('  "leading space"', '  "leading space"'),
        ],
    )
    def test_message_expression(self, message: str, expression: str) -> None:
        assert message_expression(message) == expression

    def test_prefix(self) -> None:
        assert prefix(Rule(context="."), Item(test="t")) == ""
        assert (
            prefix(Rule(context=".", id="r"), Item(test="t", id="i", flag="f")) == "[r][i][flag=f] "
        )
        assert prefix(Rule(context="."), Item(test="t", flag="f")) == "[flag=f] "


class TestLower:
    def test_spec_example(self) -> None:
        schema = {
            "let": {"cap": ".policy.cap"},
            "rules": [
                {
                    "id": "orders",
                    "context": ".orders[]",
                    "asserts": [{"test": ".lines <= $cap", "message": "order \\(.id) over cap"}],
                }
            ],
            "report": ".locked",
        }
        node = {"policy": {"cap": 2}, "orders": [{"id": 1, "lines": 1}, {"id": 2, "lines": 3}]}
        assert run(schema, node) == ["[orders] order 2 over cap"]
        assert run(schema, {**node, "locked": True}) == ["[orders] order 2 over cap", ".locked"]

    def test_message_text_without_message_is_literal(self) -> None:
        assert run({"assert": '"\\(.a)" == "x"'}, {"a": "y"}) == ['"\\(.a)" == "x"']

    def test_trailing_comment_does_not_swallow(self) -> None:
        schema = {
            "let": {"x": "1 # one"},
            "assert": {"test": "$x == 2 # never", "message": "m # c"},
        }
        assert run(schema, {}) == ["m # c"]

    def test_truthiness(self) -> None:
        schema = {"report": ["empty", "null", "false", "true, false", "1, 2", "0", '""']}
        assert run(schema, {}) == ["1, 2", "0", '""']

    def test_root_is_bound(self) -> None:
        assert run({"assert": ". == $root.n"}, 1, {"n": 2}) == [". == $root.n"]

    def test_runtime_error_escapes(self) -> None:
        with pytest.raises(jqlite.JqError):
            run({"assert": ".a.b"}, {"a": "text"})

    def test_message_error_is_empty(self) -> None:
        assert run({"assert": {"test": "false", "message": '"x" | error'}}, {}) == [""]


class TestExpressions:
    def test_scopes(self) -> None:
        schema = {
            "let": {"a": "1", "b": "$a"},
            "rules": [
                {
                    "context": ".",
                    "let": {"c": "$b"},
                    "asserts": [{"test": "$c", "message": "\\($c)"}],
                }
            ],
        }
        found = {
            where: (expr, sorted(scope))
            for where, expr, scope in expressions(schema, normalize(schema))
        }
        assert found == {
            "let.a": ("1", ["root"]),
            "let.b": ("$a", ["a", "root"]),
            "rules[0].context": (".", ["a", "b", "root"]),
            "rules[0].let.c": ("$b", ["a", "b", "root"]),
            "rules[0].asserts[0].test": ("$c", ["a", "b", "c", "root"]),
            "rules[0].asserts[0].message": ('"\\($c)"', ["a", "b", "c", "root"]),
        }

    def test_let_alone(self) -> None:
        assert list(expressions({"let": {"x": ".a"}}, None)) == [
            ("let.x", ".a", frozenset({"root"}))
        ]

    @pytest.mark.parametrize(
        ("schema", "reads"),
        [
            ({"assert": ". > 1"}, False),
            ({"assert": "$rootx"}, False),
            ({"assert": ". > $root.n"}, True),
            ({"let": {"r": "$root"}, "assert": "$r"}, True),
            ({"assert": {"test": "true", "message": "\\($root)"}}, True),
            ({"rules": [{"context": "$root", "asserts": [{"test": "1"}]}]}, True),
        ],
    )
    def test_references_root(self, schema: dict, reads: bool) -> None:
        rule_set = normalize(schema)
        assert rule_set is not None
        assert references_root(rule_set) is reads
