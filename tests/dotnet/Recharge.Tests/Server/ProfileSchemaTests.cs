using System.Text.Json;
using System.Text.RegularExpressions;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>Profile frames built from parts (m-&lt;pattern&gt;-&lt;weight&gt;[-gap][-spin]): the server's list must match the app's.</summary>
public sealed class ProfileSchemaTests
{
    private static JsonElement Profile(string frame) =>
        JsonDocument.Parse("{\"v\":1,\"avatar\":{\"frame\":\"" + frame + "\",\"frameColors\":[\"#112233\",\"#445566\"]}}").RootElement;

    [Theory]
    [InlineData("m-zigzag-thin")]
    [InlineData("m-zigzag-thick-gap-spin")]
    [InlineData("m-double-normal")]
    [InlineData("m-double-thick-gap")]
    [InlineData("m-dotted-normal-spin")]
    public void NewPatternFramesAreAccepted(string frame)
    {
        var canon = ProfileSchema.Validate(Profile(frame));
        Assert.Equal(frame, canon["avatar"]!["frame"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("m-wavy-thin")]
    [InlineData("m-zigzag")]
    [InlineData("m-double-huge")]
    [InlineData("m-double-thin-spin-gap")]
    public void UnknownOrMalformedFramesAreRefused(string frame)
    {
        var ex = Assert.Throws<SocialException>(() => ProfileSchema.Validate(Profile(frame)));
        Assert.Contains("avatar.frame", ex.Message);
    }

    [Fact]
    public void ModularIdsCoverEveryCombination()
    {
        var ids = ProfileSchema.ModularFrameIds().ToList();
        Assert.Equal(11 * 3 * 2 * 2, ids.Count);
        Assert.Equal(ids.Count, ids.Distinct().Count());
        Assert.All(ids, id => Assert.True(id.Length <= 32, id));
    }

    /// <summary>The app's pattern list (ui-src/profile/frameParts.ts) and the server's must be the same, in the same order.</summary>
    [Fact]
    public void PatternsMatchTheApp()
    {
        string? dir = AppContext.BaseDirectory;
        while (dir != null && !File.Exists(Path.Combine(dir, "next", "src", "Recharge.App", "ui-src", "profile", "frameParts.ts"))) dir = Path.GetDirectoryName(dir);
        Assert.NotNull(dir);
        string ts = File.ReadAllText(Path.Combine(dir!, "next", "src", "Recharge.App", "ui-src", "profile", "frameParts.ts"));
        int start = ts.IndexOf("FRAME_PATTERNS = [", StringComparison.Ordinal);
        int end = ts.IndexOf("] as const", start, StringComparison.Ordinal);
        var app = Regex.Matches(ts.Substring(start, end - start), "value: '([a-z]+)'").Select(m => m.Groups[1].Value).ToList();
        var server = ProfileSchema.ModularFrameIds().Where(id => id.EndsWith("-thin", StringComparison.Ordinal)).Select(id => id.Substring(2, id.Length - 7)).ToList();
        Assert.Equal(app, server);
    }
}
