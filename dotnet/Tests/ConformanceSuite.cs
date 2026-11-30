using System.Reflection;
using System.Text.Json;
using Json.Schema;

namespace Jsontron.Tests;

/// <summary>
/// Runs the language-neutral conformance suite in the repository's <c>tests/</c> folder,
/// one test case per group (build errors) or per test (validations). See <c>tests/readme.md</c>.
/// </summary>
public class ConformanceSuite
{
    static ConformanceSuite() => MetaSchemas.Register();

    static readonly HashSet<string> JsontronKeywords = ["rules", "assert", "report"];

    public static string SuiteDirectory { get; } = typeof(ConformanceSuite).Assembly
        .GetCustomAttributes<AssemblyMetadataAttribute>()
        .Single(x => x.Key == "SuiteDirectory").Value!;

    public static IEnumerable<object[]> Cases()
    {
        foreach (var file in SuiteFiles())
        {
            using var document = JsonDocument.Parse(File.ReadAllText(file));
            var name = Path.GetFileName(file);
            var groupIndex = 0;
            foreach (var group in document.RootElement.EnumerateArray())
            {
                var groupDescription = group.GetProperty("description").GetString()!;
                if (group.TryGetProperty("tests", out var tests))
                {
                    var testIndex = 0;
                    foreach (var test in tests.EnumerateArray())
                    {
                        yield return [$"{name}: {groupDescription} / {test.GetProperty("description").GetString()}", name, groupIndex, testIndex];
                        testIndex++;
                    }
                }
                else
                {
                    yield return [$"{name}: {groupDescription}", name, groupIndex, -1];
                }

                groupIndex++;
            }
        }
    }

    static string[] SuiteFiles() => Directory.Exists(SuiteDirectory)
        ? [.. Directory.GetFiles(SuiteDirectory, "*.json")
            .Where(x => !Path.GetFileName(x).Equals("schema.json", StringComparison.OrdinalIgnoreCase))
            .Order(StringComparer.Ordinal)]
        : [];

    [Fact]
    public void Suite_is_present()
    {
        Assert.True(Directory.Exists(SuiteDirectory), $"Conformance suite not found at {SuiteDirectory}.");
        Assert.NotEmpty(SuiteFiles());
        Assert.NotEmpty(Cases());
    }

    [Theory]
    [MemberData(nameof(Cases))]
    public void Run(string description, string file, int groupIndex, int testIndex)
    {
        _ = description;

        using var document = JsonDocument.Parse(File.ReadAllText(Path.Combine(SuiteDirectory, file)));
        var group = document.RootElement[groupIndex];
        var schemaElement = group.GetProperty("schema");

        if (testIndex < 0)
        {
            Assert.True(group.GetProperty("buildError").GetBoolean());
            Assert.ThrowsAny<Exception>(() => JsonSchema.Build(schemaElement));
            return;
        }

        var schema = JsonSchema.Build(schemaElement);
        var test = group.GetProperty("tests")[testIndex];
        var results = schema.Evaluate(test.GetProperty("data"), new EvaluationOptions { OutputFormat = OutputFormat.Hierarchical });

        var errors = new List<string>();
        CollectErrors(results, errors);

        Assert.True(test.GetProperty("valid").GetBoolean() == results.IsValid,
            $"Expected valid={test.GetProperty("valid").GetBoolean()}, got {results.IsValid}. Jsontron errors: [{string.Join(", ", errors)}]");

        if (test.TryGetProperty("errors", out var expectedErrors))
        {
            var expected = expectedErrors.EnumerateArray().Select(x => x.GetString()!).Order(StringComparer.Ordinal).ToArray();
            Assert.Equal(expected, errors.Order(StringComparer.Ordinal).ToArray());
        }
    }

    static void CollectErrors(EvaluationResults result, List<string> errors)
    {
        if (result.Errors is not null)
            errors.AddRange(result.Errors.Where(x => JsontronKeywords.Contains(x.Key)).Select(x => x.Value));

        foreach (var detail in result.Details ?? [])
            CollectErrors(detail, errors);
    }
}
