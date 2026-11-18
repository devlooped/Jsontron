import type { Item } from "./ruleset.js";

/**
 * Turns a `message` into a jq expression (spec section 4): used as is when it starts
 * with `"` (ignoring leading whitespace), otherwise wrapped as a jq string literal.
 * Outside interpolations, `"`, newline, carriage return and tab are escaped and a
 * backslash keeps the character after it; the text of a `\(...)` interpolation is
 * copied unchanged.
 */
export function messageExpression(message: string): string {
    if (message.trimStart().startsWith('"')) return message;
    let out = '"';
    let i = 0;
    while (i < message.length) {
        const c = message[i]!;
        if (c === "\\" && i + 1 < message.length) {
            const end = message[i + 1] === "(" ? interpolationEnd(message, i + 2) : i + 2;
            out += message.slice(i, end);
            i = end;
        } else {
            out += ESCAPES[c] ?? c;
            i++;
        }
    }
    return `${out}"`;
}

const ESCAPES: Record<string, string> = { '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t" };

/** The index after the `)` that closes an interpolation whose content starts at `i`. */
function interpolationEnd(s: string, i: number): number {
    let depth = 1;
    while (i < s.length && depth > 0) {
        const c = s[i];
        if (c === '"') {
            i = stringEnd(s, i + 1);
            continue;
        }
        if (c === "(") depth++;
        else if (c === ")") depth--;
        i++;
    }
    return i;
}

/** The index after the `"` that closes a jq string literal whose content starts at `i`. */
function stringEnd(s: string, i: number): number {
    while (i < s.length) {
        const c = s[i];
        if (c === "\\" && i + 1 < s.length) {
            i = s[i + 1] === "(" ? interpolationEnd(s, i + 2) : i + 2;
            continue;
        }
        i++;
        if (c === '"') break;
    }
    return i;
}

/**
 * The prefix of a failure text (spec section 4): `[<rule id>][<item id>][flag=<flag>]`
 * and one space, or the empty string when no label is set.
 */
export function messagePrefix(ruleId: string | undefined, item: Pick<Item, "id" | "flag">): string {
    const labels = [
        ruleId === undefined ? "" : `[${ruleId}]`,
        item.id === undefined ? "" : `[${item.id}]`,
        item.flag === undefined ? "" : `[flag=${item.flag}]`,
    ].join("");
    return labels === "" ? "" : `${labels} `;
}
