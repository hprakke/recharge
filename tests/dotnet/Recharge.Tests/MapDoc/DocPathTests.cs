using Recharge.MapDoc;

namespace Recharge.Tests.MapDoc;

/// <summary>DocPath is a JSON pointer (RFC 6901): every map edit addresses the document through it.</summary>
public class DocPathTests
{
    [Fact]
    public void Empty_pointer_is_root()
    {
        DocPath path = DocPath.Parse("");
        Assert.True(path.IsRoot);
        Assert.Equal("", path.ToString());
        Assert.Null(path.Parent);
    }

    [Theory]
    [InlineData("/layers/0/cells", new[] { "layers", "0", "cells" })]
    [InlineData("/a~1b", new[] { "a/b" })]      // ~1 decodes to /
    [InlineData("/m~0n", new[] { "m~n" })]      // ~0 decodes to ~
    [InlineData("/~01", new[] { "~1" })]        // order matters: ~01 is "~1", not "/"
    [InlineData("/a//b", new[] { "a", "", "b" })] // empty segments are kept
    public void Parse_splits_and_unescapes(string pointer, string[] expected)
    {
        Assert.Equal(expected, DocPath.Parse(pointer).Segments);
    }

    [Theory]
    [InlineData("/layers/0/cells")]
    [InlineData("/a~1b/m~0n")]
    [InlineData("/~01")]
    public void ToString_round_trips(string pointer)
    {
        Assert.Equal(pointer, DocPath.Parse(pointer).ToString());
    }

    [Fact]
    public void Pointer_without_leading_slash_is_rejected()
    {
        Assert.Throws<ArgumentException>(() => DocPath.Parse("layers/0"));
    }

    [Fact]
    public void Parent_drops_the_last_segment()
    {
        DocPath? parent = DocPath.Parse("/layers/0/cells").Parent;
        Assert.NotNull(parent);
        Assert.Equal("/layers/0", parent!.ToString());
    }
}
