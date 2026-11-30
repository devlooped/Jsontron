using System.Text;
using System.Text.Json;
using JQLite;
using Json.Schema;
using Jsontron.Keywords;

namespace Jsontron;

static class JqEvaluation
{
    /// <summary>
    /// Evaluates a compiled rule set against the current evaluation context.
    /// Binds <c>$root</c> to the document root and applies any schema-level / rule-level
    /// <c>let</c> bindings. Each failure, or the evaluation error, is reported as its own error.
    /// </summary>
    public static KeywordEvaluation Evaluate(KeywordData keyword, CompiledRuleSet ruleSet, EvaluationContext context)
    {
        if (ruleSet.IsDelegated || ruleSet.Rules.Count == 0)
            return KeywordEvaluation.Ignore;

        List<string>? failures = null;
        Dictionary<string, JsonElement> variables = new() { ["root"] = context.InstanceRoot };

        try
        {
            ApplyLets(ruleSet.Lets, context.Instance, variables);

            foreach (var rule in ruleSet.Rules)
            {
                foreach (var node in rule.Context.Evaluate(context.Instance, variables))
                {
                    var ruleVariables = rule.Lets.Count == 0
                        ? variables
                        : new Dictionary<string, JsonElement>(variables);
                    if (rule.Lets.Count > 0)
                        ApplyLets(rule.Lets, node, ruleVariables);

                    foreach (var assert in rule.Asserts)
                    {
                        var truthy = IsTruthy(assert.Test.Evaluate(node, ruleVariables));
                        var failed = assert.Negate ? truthy : !truthy;
                        if (!failed)
                            continue;

                        failures ??= [];
                        var message = assert.Message is null
                            ? assert.TestText
                            : EvaluateMessage(assert.Message, node, ruleVariables);
                        failures.Add(ComposePrefix(rule.Id, assert.Id, assert.Flag) + message);
                    }
                }
            }
        }
        catch (JqException ex)
        {
            return FailureKeyword.Fail(keyword, context, [ex.Message]);
        }

        return failures is null
            ? new KeywordEvaluation { Keyword = keyword.Handler.Name, IsValid = true }
            : FailureKeyword.Fail(keyword, context, failures);
    }

    /// <summary>
    /// Evaluates each let binding in order, taking the first value produced by the expression
    /// (or <c>null</c> if the stream is empty), and adds it to <paramref name="variables"/>
    /// so later bindings and asserts can reference <c>$name</c>.
    /// </summary>
    static void ApplyLets(
        IReadOnlyList<CompiledLet> lets,
        JsonElement input,
        Dictionary<string, JsonElement> variables)
    {
        if (lets.Count == 0)
            return;

        foreach (var let in lets)
        {
            JsonElement bound = default;
            var any = false;
            let.Expression.Evaluate(input, result =>
            {
                bound = result;
                any = true;
                return false;
            }, variables);

            variables[let.Name] = any ? bound : JsonNull;
        }
    }

    static readonly JsonElement JsonNull = JsonDocument.Parse("null").RootElement;

    /// <summary>
    /// Builds the bracketed prefix for a failure message: <c>[ruleId][assertId][flag=value] </c>.
    /// Returns an empty string when none of the three labels are set.
    /// </summary>
    static string ComposePrefix(string? ruleId, string? assertId, string? flag)
    {
        if (ruleId is null && assertId is null && flag is null)
            return "";

        var sb = new StringBuilder();
        if (ruleId is not null)
            sb.Append('[').Append(ruleId).Append(']');
        if (assertId is not null)
            sb.Append('[').Append(assertId).Append(']');
        if (flag is not null)
            sb.Append("[flag=").Append(flag).Append(']');
        sb.Append(' ');
        return sb.ToString();
    }

    /// <summary>
    /// jq truthiness: empty stream or any falsey value fails the assert.
    /// </summary>
    public static bool IsTruthy(IEnumerable<JsonElement> results)
    {
        var any = false;
        foreach (var result in results)
        {
            any = true;
            if (result.ValueKind is JsonValueKind.Null or JsonValueKind.False)
                return false;
        }

        return any;
    }

    public static string EvaluateMessage(
        JqExpression message,
        JsonElement node,
        IReadOnlyDictionary<string, JsonElement> variables)
    {
        var text = "";
        try
        {
            message.Evaluate(node, result =>
            {
                text = result.ValueKind switch
                {
                    JsonValueKind.String => result.GetString() ?? "",
                    JsonValueKind.Null => "",
                    _ => result.GetRawText()
                };
                return false;
            }, variables);
        }
        catch (JqException)
        {
            // Fall through to empty message on evaluation failure.
        }

        return text;
    }

    /// <summary>
    /// Prepares a message string for jq parsing. If the message does not already start with
    /// a double quote, wraps it as a jq string literal (implicit quotes).
    /// </summary>
    public static string PrepareMessageExpression(string message)
    {
        var trimmed = message.TrimStart();
        if (trimmed.Length > 0 && trimmed[0] == '"')
            return message;

        // Wrap as a jq string. Outside interpolations, escape quotes and control characters
        // and let a backslash keep the character after it; copy \(...) unchanged.
        var sb = new StringBuilder(message.Length + 2);
        sb.Append('"');
        var i = 0;
        while (i < message.Length)
        {
            var c = message[i];
            if (c == '\\' && i + 1 < message.Length)
            {
                var end = message[i + 1] == '(' ? InterpolationEnd(message, i + 2) : i + 2;
                sb.Append(message, i, end - i);
                i = end;
                continue;
            }

            switch (c)
            {
                case '"':
                    sb.Append("\\\"");
                    break;
                case '\n':
                    sb.Append("\\n");
                    break;
                case '\r':
                    sb.Append("\\r");
                    break;
                case '\t':
                    sb.Append("\\t");
                    break;
                default:
                    sb.Append(c);
                    break;
            }

            i++;
        }

        sb.Append('"');
        return sb.ToString();
    }

    /// <summary>
    /// Returns the index after the <c>)</c> that closes an interpolation whose content starts at <paramref name="i"/>.
    /// </summary>
    static int InterpolationEnd(string s, int i)
    {
        var depth = 1;
        while (i < s.Length && depth > 0)
        {
            var c = s[i];
            if (c == '"')
            {
                i = StringEnd(s, i + 1);
                continue;
            }

            if (c == '(')
                depth++;
            else if (c == ')')
                depth--;

            i++;
        }

        return i;
    }

    /// <summary>
    /// Returns the index after the <c>"</c> that closes a jq string literal whose content starts at <paramref name="i"/>.
    /// </summary>
    static int StringEnd(string s, int i)
    {
        while (i < s.Length)
        {
            var c = s[i];
            if (c == '\\' && i + 1 < s.Length)
            {
                i = s[i + 1] == '(' ? InterpolationEnd(s, i + 2) : i + 2;
                continue;
            }

            i++;
            if (c == '"')
                break;
        }

        return i;
    }

    public static JqExpression ParseExpression(string expression, string role)
    {
        try
        {
            return Jq.Parse(expression);
        }
        catch (JqException ex)
        {
            throw new JsonSchemaException($"Invalid jq {role}: {ex.Message}");
        }
    }

    public static JqExpression ParseMessage(string message)
        => ParseExpression(PrepareMessageExpression(message), "message");
}
