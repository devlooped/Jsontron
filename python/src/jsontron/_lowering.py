"""Normalization, message preparation and the reference lowering (spec sections 2, 4 and 7).

Everything here is pure: it takes keyword values that already match the meta-schema and
returns data or jq program text. The jq engine is not used here.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from typing import Any

KEYWORDS = ("rules", "assert", "report", "let")

_ROOT_REFERENCE = re.compile(r"\$root\b")

STR = 'if type == "string" then . elif . == null then "" else tojson end'
"""Turns the first value of a message expression into its text (spec section 4)."""


@dataclass(frozen=True)
class Item:
    """An assert or report item, with labels already trimmed."""

    test: str
    message: str | None = None
    id: str | None = None
    flag: str | None = None


@dataclass(frozen=True)
class Rule:
    context: str
    id: str | None = None
    lets: tuple[tuple[str, str], ...] = ()
    asserts: tuple[Item, ...] = ()
    reports: tuple[Item, ...] = ()


@dataclass(frozen=True)
class RuleSet:
    """The rule set of one schema object (spec section 2)."""

    rules: tuple[Rule, ...]
    lets: tuple[tuple[str, str], ...] = field(default=())


class ShapeError(ValueError):
    """A keyword value that the meta-schema accepts but section 1 does not."""


def _label(value: Any, name: str) -> str | None:
    if value is None:
        return None
    trimmed = value.strip()
    if not trimmed:
        raise ShapeError(f"'{name}' must not be empty or whitespace")
    return trimmed


def _item(value: Any) -> Item:
    if isinstance(value, str):
        return Item(test=value)
    if "flag" in value and "role" in value:
        raise ShapeError("'flag' and 'role' are mutually exclusive")
    return Item(
        test=value["test"],
        message=value.get("message"),
        id=_label(value.get("id"), "id"),
        flag=_label(value.get("flag", value.get("role")), "flag" if "flag" in value else "role"),
    )


def _items(value: Any) -> tuple[Item, ...]:
    if value is None:
        return ()
    return tuple(_item(v) for v in (value if isinstance(value, list) else [value]))


def _lets(value: Mapping[str, str] | None) -> tuple[tuple[str, str], ...]:
    return tuple(value.items()) if value else ()


def normalize(schema: Mapping[str, Any]) -> RuleSet | None:
    """Builds the rule set of a schema object, or None when it has none.

    The keyword values must already match the meta-schema; section 1 constraints the
    meta-schema cannot express (flag with role, blank labels) raise ShapeError.
    """
    rules = [
        Rule(
            context=r["context"],
            id=_label(r.get("id"), "id"),
            lets=_lets(r.get("let")),
            asserts=_items(r.get("asserts")),
            reports=_items(r.get("reports")),
        )
        for r in schema.get("rules", ())
    ]
    asserts = _items(schema.get("assert"))
    reports = _items(schema.get("report"))
    if not rules and not asserts and not reports:
        return None  # `let` alone: checked at build time, never evaluated
    if asserts or reports:
        for i, rule in enumerate(rules):
            if rule.context == ".":
                rules[i] = Rule(
                    context=rule.context,
                    id=rule.id,
                    lets=rule.lets,
                    asserts=rule.asserts + asserts,
                    reports=rule.reports + reports,
                )
                break
        else:
            rules.append(Rule(context=".", asserts=asserts, reports=reports))
    return RuleSet(rules=tuple(rules), lets=_lets(schema.get("let")))


def message_expression(message: str) -> str:
    """The jq expression of a `message` (spec section 4)."""
    if message.lstrip().startswith('"'):
        return message
    out = ['"']
    i = 0
    while i < len(message):
        c = message[i]
        if c == "\\" and i + 1 < len(message):
            # A backslash keeps the character after it; `\(...)` is copied unchanged.
            end = _interpolation_end(message, i + 2) if message[i + 1] == "(" else i + 2
            out.append(message[i:end])
            i = end
        else:
            out.append(_ESCAPES.get(c, c))
            i += 1
    out.append('"')
    return "".join(out)


_ESCAPES = {'"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def _interpolation_end(s: str, i: int) -> int:
    """The index after the `)` that closes an interpolation whose content starts at `i`."""
    depth = 1
    while i < len(s) and depth > 0:
        c = s[i]
        if c == '"':
            i = _string_end(s, i + 1)
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
        i += 1
    return i


def _string_end(s: str, i: int) -> int:
    """The index after the `"` that closes a jq string literal whose content starts at `i`."""
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            i = _interpolation_end(s, i + 2) if s[i + 1] == "(" else i + 2
            continue
        i += 1
        if c == '"':
            break
    return i


def prefix(rule: Rule, item: Item) -> str:
    """The label prefix of a failure text, with its trailing space, or the empty string."""
    labels = "".join(
        [
            f"[{rule.id}]" if rule.id else "",
            f"[{item.id}]" if item.id else "",
            f"[flag={item.flag}]" if item.flag else "",
        ]
    )
    return labels + " " if labels else ""


def _literal(text: str) -> str:
    # A JSON string literal is a jq string literal: JSON escapes every backslash, so no `\(`.
    return json.dumps(text, ensure_ascii=False)


def _expr(text: str) -> str:
    # ⟨x⟩: the text followed by two newlines, so a trailing comment cannot swallow what
    # follows, even one that a final backslash continues onto the next line.
    return f"({text}\n\n)"


def _bindings(lets: tuple[tuple[str, str], ...]) -> str:
    return "".join(f"first({_expr(expr)}, null) as ${name} | " for name, expr in lets)


def _text(rule: Rule, item: Item) -> str:
    if item.message is None:
        return _literal(prefix(rule, item) + item.test)
    message = _expr(message_expression(item.message))
    return f'({_literal(prefix(rule, item))} + (try first(({message} | {STR}), "") catch ""))'


def _truthy(item: Item) -> str:
    return f"([{_expr(item.test)}] | length > 0 and all(.[]; . != null and . != false))"


def lower(rule_set: RuleSet) -> str:
    """The jq program of a rule set (spec section 7).

    Input `{"root": <root>, "node": <instance>}`, output the array of failure texts.
    """
    rules = []
    for rule in rule_set.rules:
        items = [f"(if {_truthy(a)} then empty else {_text(rule, a)} end)" for a in rule.asserts]
        items += [f"(if {_truthy(r)} then {_text(rule, r)} else empty end)" for r in rule.reports]
        rules.append(f"({_expr(rule.context)} | {_bindings(rule.lets)}({', '.join(items)}))")
    return f".root as $root | .node | {_bindings(rule_set.lets)}[ {', '.join(rules)} ]"


def expressions(
    schema: Mapping[str, Any], rule_set: RuleSet | None
) -> Iterator[tuple[str, str, frozenset[str]]]:
    """Every jq expression of a schema object with the variables in scope (spec section 6).

    Yields `(where, expression, variables)`; `variables` always includes `root`.
    """
    scope = {"root"}
    schema_lets = _lets(schema.get("let"))
    for name, expr in schema_lets:
        yield f"let.{name}", expr, frozenset(scope)
        scope.add(name)
    if rule_set is None:
        return
    for index, rule in enumerate(rule_set.rules):
        where = f"rules[{index}]" if index < len(schema.get("rules", ())) else "assert/report"
        yield f"{where}.context", rule.context, frozenset(scope)
        rule_scope = set(scope)
        for name, expr in rule.lets:
            yield f"{where}.let.{name}", expr, frozenset(rule_scope)
            rule_scope.add(name)
        variables = frozenset(rule_scope)
        for kind, items in (("asserts", rule.asserts), ("reports", rule.reports)):
            for i, item in enumerate(items):
                yield f"{where}.{kind}[{i}].test", item.test, variables
                if item.message is not None:
                    yield (
                        f"{where}.{kind}[{i}].message",
                        message_expression(item.message),
                        variables,
                    )


def references_root(rule_set: RuleSet) -> bool:
    """Whether any expression of the rule set may read `$root` (a textual, conservative check)."""
    texts: list[str] = [expr for _, expr in rule_set.lets]
    for rule in rule_set.rules:
        texts.append(rule.context)
        texts += [expr for _, expr in rule.lets]
        for item in rule.asserts + rule.reports:
            texts.append(item.test)
            if item.message is not None:
                texts.append(item.message)
    return any(_ROOT_REFERENCE.search(text) for text in texts)
