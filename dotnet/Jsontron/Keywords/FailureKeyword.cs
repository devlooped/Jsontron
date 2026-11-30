using System.Text.Json;
using System.Text.Json.Serialization;
using Json.Pointer;
using Json.Schema;
using SchemaDialect = Json.Schema.Dialect;

namespace Jsontron.Keywords;

/// <summary>
/// Reports each Jsontron failure as its own validation error.
/// </summary>
/// <remarks>
/// A <see cref="KeywordEvaluation"/> carries a single <see cref="KeywordEvaluation.Error"/>, and
/// <see cref="EvaluationResults"/> can only be created by evaluating a <see cref="JsonSchemaNode"/>.
/// So the owning keyword builds one private subschema <c>{ "&lt;keyword&gt;": null }</c> whose only
/// keyword is this handler, and evaluates it once per failure: each evaluation is one entry of
/// <see cref="KeywordEvaluation.Details"/>, at the instance location of the schema object, with the
/// failure text as its error under the Jsontron keyword name. The text travels as the
/// <see cref="EvaluationContext.Instance"/> of that evaluation.
/// </remarks>
sealed class FailureKeyword : IKeywordHandler
{
    static readonly Dictionary<string, (SchemaDialect Dialect, JsonElement Schema)> Nodes = new[] { "rules", "assert", "report" }
        .ToDictionary(name => name, name => (
            new SchemaDialect([new FailureKeyword(name)]),
            JsonDocument.Parse($$"""{ "{{name}}": null }""").RootElement));

    FailureKeyword(string name) => Name = name;

    public string Name { get; }

    /// <summary>
    /// Builds the failure subschema of <paramref name="keyword"/> as its only subschema.
    /// </summary>
    public static void Build(KeywordData keyword, BuildContext context)
    {
        var (dialect, schema) = Nodes[keyword.Handler.Name];
        var nodeContext = context;
        nodeContext.Dialect = dialect;
        nodeContext.LocalSchema = schema;
        nodeContext.RelativePath = JsonPointer.Empty;
        keyword.Subschemas = [JsonSchema.BuildNode(nodeContext)];
    }

    /// <summary>
    /// Returns the evaluation of a keyword that failed with the given texts, one error each.
    /// </summary>
    public static KeywordEvaluation Fail(KeywordData keyword, EvaluationContext context, IReadOnlyList<string> errors)
    {
        var name = keyword.Handler.Name;
        if (context.CanOptimize)
            return new KeywordEvaluation { Keyword = name, IsValid = false };

        var node = keyword.Subschemas[0];
        var details = new EvaluationResults[errors.Count];
        for (var i = 0; i < errors.Count; i++)
        {
            details[i] = node.Evaluate(context with
            {
                Instance = JsonSerializer.SerializeToElement(errors[i], FailureJsonContext.Default.String),
                EvaluationPath = context.EvaluationPath.Combine(name),
            });
        }

        return new KeywordEvaluation { Keyword = name, IsValid = false, Details = details };
    }

    public object? ValidateKeywordValue(JsonElement value) => null;

    public void BuildSubschemas(KeywordData keyword, BuildContext context)
    {
    }

    public KeywordEvaluation Evaluate(KeywordData keyword, EvaluationContext context) => new()
    {
        Keyword = Name,
        IsValid = false,
        Error = context.Instance.GetString(),
    };
}

/// <summary>
/// Serializes the failure texts without reflection, so that reporting works under trimming and Native AOT.
/// </summary>
[JsonSerializable(typeof(string))]
sealed partial class FailureJsonContext : JsonSerializerContext;
