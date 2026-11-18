import type { Item } from "./ruleset.js";

/**
 * Turns a `message` into a jq expression (spec section 4): used as is when it starts
 * with `"` (ignoring leading whitespace), otherwise wrapped as a jq string literal with
 * `"`, newline, carriage return and tab escaped. Backslashes are kept, so `\(...)`
 * interpolation works in plain text.
 */
export function messageExpression(message: string): string {
    if (message.trimStart().startsWith('"')) return message;
    const escaped = message.replace(/["\n\r\t]/g, (c) => ESCAPES[c] ?? c);
    return `"${escaped}"`;
}

const ESCAPES: Record<string, string> = { '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t" };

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
