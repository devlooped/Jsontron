/** An assert or report item of a rule (`asserts[]` / `reports[]`). */
export interface JsontronItem {
    test: string;
    message?: string;
    id?: string;
    flag?: string;
    /** Alias of `flag`; setting both is an error. */
    role?: string;
}

/** The value of the `assert` and `report` keywords. */
export type JsontronSugar = string | JsontronItem | (string | JsontronItem)[];

/** The value of a `let` keyword: binding name to jq expression, in document order. */
export type JsontronLet = Record<string, string>;

/** A rule of the `rules` keyword. */
export interface JsontronRule {
    context: string;
    id?: string;
    let?: JsontronLet;
    asserts?: JsontronItem[];
    reports?: JsontronItem[];
}

/** The Jsontron keywords of a schema object. */
export interface JsontronKeywords {
    rules?: JsontronRule[];
    assert?: JsontronSugar;
    report?: JsontronSugar;
    let?: JsontronLet;
}

/** A keyword value that does not match the Jsontron 0.2 syntax, or a jq expression that does not compile. */
export class JsontronSchemaError extends Error {
    override name = "JsontronSchemaError";
}
