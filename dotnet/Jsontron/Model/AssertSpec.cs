namespace Jsontron;

/// <summary>
/// Uncompiled assert specification (test and optional message source text).
/// </summary>
readonly record struct AssertSpec(string Test, string? Message, string? Id = null, string? Flag = null);
