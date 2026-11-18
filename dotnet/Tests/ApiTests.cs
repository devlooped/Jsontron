using System.Text.Json;
using Json.Schema;

namespace Jsontron.Tests;

/// <summary>
/// .NET-specific surface: registration, the dialect, exception types and the shape of the
/// reported errors. Jsontron semantics are covered by <see cref="ConformanceSuite"/>.
/// </summary>
public class ApiTests
{
    static ApiTests() => MetaSchemas.Register();

    static JsonElement Json(string json) => JsonDocument.Parse(json).RootElement;

    [Fact]
    public void Register_is_idempotent_and_loads_meta_schema()
    {
        MetaSchemas.Register();
        MetaSchemas.Register();

        Assert.NotNull(MetaSchemas.Jsontron);
        Assert.False(JsonSchema.FromText("""{ "assert": "false" }""").Evaluate(Json("{}")).IsValid);
    }

    [Fact]
    public void Jsontron_dialect_is_selected_by_schema_uri()
    {
        var schema = JsonSchema.FromText(
            $$"""
            {
              "$schema": "{{Dialect.Id}}",
              "assert": { "test": ".a", "message": "a required" }
            }
            """);

        var result = schema.Evaluate(Json("{}"));

        Assert.False(result.IsValid);
    }

    [Theory]
    [InlineData("""{ "assert": 42 }""")]
    [InlineData("""{ "assert": ".a |" }""")]
    [InlineData("""{ "let": { "root": "." } }""")]
    public void Build_errors_are_JsonSchemaException(string schema)
        => Assert.ThrowsAny<JsonSchemaException>(() => JsonSchema.FromText(schema));

    [Fact]
    public void Each_failure_is_its_own_error_at_the_instance_location()
    {
        var schema = JsonSchema.FromText(
            """
            {
              "properties": {
                "order": {
                  "rules": [
                    {
                      "context": ".lines[]",
                      "asserts": [ { "test": ". > 0", "message": "line \\(.) must be positive" } ]
                    }
                  ]
                }
              }
            }
            """);

        var result = schema.Evaluate(Json("""{ "order": { "lines": [ -1, 2, -3 ] } }"""),
            new EvaluationOptions { OutputFormat = OutputFormat.List });

        Assert.False(result.IsValid);
        var errors = result.Details!.Where(x => x.Errors?.ContainsKey("rules") == true).ToList();
        Assert.Equal(["line -1 must be positive", "line -3 must be positive"], errors.Select(x => x.Errors!["rules"]));
        Assert.All(errors, x =>
        {
            Assert.Equal("/order", x.InstanceLocation.ToString());
            Assert.Equal("/properties/order/rules", x.EvaluationPath.ToString());
        });
    }

    [Fact]
    public void Evaluation_error_is_one_error()
    {
        var schema = JsonSchema.FromText("""{ "assert": [ ".a.b", ".c.d" ] }""");

        var result = schema.Evaluate(Json("""{ "a": 1, "c": 1 }"""),
            new EvaluationOptions { OutputFormat = OutputFormat.List });

        Assert.False(result.IsValid);
        Assert.Single(result.Details!, x => x.Errors?.ContainsKey("assert") == true);
    }

    [Fact]
    public void Flag_output_reports_invalid()
    {
        var schema = JsonSchema.FromText("""{ "assert": ".a" }""");

        var result = schema.Evaluate(Json("{}"), new EvaluationOptions { OutputFormat = OutputFormat.Flag });

        Assert.False(result.IsValid);
    }
}
