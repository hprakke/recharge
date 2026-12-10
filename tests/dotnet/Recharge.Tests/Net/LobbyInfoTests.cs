using Recharge.Core.Json;
using Recharge.Net;

namespace Recharge.Tests.Net;

// #49: the lobby list carries the host's gradient, avatar and look so the browser can style the host's name.
public class LobbyInfoTests
{
    [Fact]
    public void HostStyle_RoundTrips()
    {
        var look = (JsonObject)JsonReader.Parse("{\"k\":\"lk\",\"s\":\"squircle\",\"x\":\"shimmer,glow\",\"c\":\"#7CFFCB\"}");
        var info = new LobbyInfo { Id = 12, Name = "Flipped's lobby", HostName = "Nova", HostColor = "#7CFFCB",
            HostGradient = "#7CFFCB,#6A8CFF", HostAvatar = "/api/avatars/a.png", HostLook = look, Count = 2 };

        var back = LobbyInfo.FromJson((JsonObject)JsonReader.Parse(JsonWriter.Write(info.ToJson(), 0)));

        Assert.Equal("#7CFFCB,#6A8CFF", back.HostGradient);
        Assert.Equal("/api/avatars/a.png", back.HostAvatar);
        Assert.NotNull(back.HostLook);
        Assert.Equal("shimmer,glow", ((JsonString)back.HostLook!["x"]).Value);
    }

    [Fact]
    public void OlderRelay_WithoutHostStyle_LeavesItEmpty()
    {
        var back = LobbyInfo.FromJson((JsonObject)JsonReader.Parse(
            "{\"id\":3,\"name\":\"L\",\"hostName\":\"H\",\"hostColor\":\"#FF0000\",\"count\":1,\"hard\":false}"));

        Assert.Equal("#FF0000", back.HostColor);
        Assert.Equal("", back.HostGradient);
        Assert.Equal("", back.HostAvatar);
        Assert.Null(back.HostLook);
    }

    [Fact]
    public void HostLook_NotAnObject_IsIgnored()
    {
        var back = LobbyInfo.FromJson((JsonObject)JsonReader.Parse(
            "{\"id\":3,\"name\":\"L\",\"hostName\":\"H\",\"hostLook\":\"nope\",\"count\":1}"));

        Assert.Null(back.HostLook);
    }
}
