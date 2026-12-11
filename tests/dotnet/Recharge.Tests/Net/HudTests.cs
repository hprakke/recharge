using Recharge.Core.Json;
using Recharge.Net;

namespace Recharge.Tests.Net;

public class PingTrackerTests
{
    [Fact]
    public void Echo_Measures_Round_Trip_And_Smooths()
    {
        var p = new PingTracker();
        Assert.True(p.Echo(7, 10.0, 10.1));
        Assert.Equal(100, p.Ms(7, 10.1));
        p.Echo(7, 11.0, 11.2); // 200 ms: 100 + 0.3 * 100
        Assert.Equal(130, p.Ms(7, 11.2));
    }

    [Fact]
    public void Nonsense_Echoes_Ignored()
    {
        var p = new PingTracker();
        Assert.False(p.Echo(7, 10, 9));     // from the future
        Assert.False(p.Echo(7, 0, 100));    // 100 s
        Assert.Null(p.Ms(7, 10));
    }

    [Fact]
    public void Stale_Peers_Drop_Out()
    {
        var p = new PingTracker();
        p.Echo(1, 0, 0.05);
        p.Echo(2, 0, 0.15);
        Assert.Equal(100, p.Average(1));
        Assert.Null(p.Ms(1, 0.05 + PingTracker.StaleAfter + 1));
        Assert.Null(p.Average(20));
        p.Forget(2);
        Assert.Null(p.Ms(2, 1));
    }

    [Fact]
    public void Due_Every_Interval()
    {
        var p = new PingTracker();
        Assert.True(p.Due(0));
        Assert.False(p.Due(1));
        Assert.True(p.Due(2));
    }

    [Fact]
    public void Labels_And_Colours()
    {
        Assert.Equal("-", PingTracker.Label(null));
        Assert.Equal("42 ms", PingTracker.Label(42));
        Assert.Equal("#5bf08f", PingTracker.Color(40));
        Assert.Equal("#ffd166", PingTracker.Color(120));
        Assert.Equal("#ff6b6b", PingTracker.Color(300));
        Assert.Equal("#9aa4ad", PingTracker.Color(null));
    }
}

public class FrameRateMeterTests
{
    [Fact]
    public void Averages_Over_Window()
    {
        var m = new FrameRateMeter();
        for (int i = 0; i < 31; i++) m.Frame(1.0 / 60);
        Assert.Equal(60, m.Fps, 3);
        m.Frame(0); m.Frame(-1); // ignored
        Assert.Equal(60, m.Fps, 3);
    }
}

public class SpeedrunSplitsTests
{
    [Fact]
    public void Split_Per_Map_Keeps_Best()
    {
        var s = new SpeedrunSplits();
        Assert.Null(s.Begin("A", 0));
        Assert.Equal(5, s.Elapsed(5));
        var a = s.Begin("B", 30);
        Assert.NotNull(a);
        Assert.Equal("A", a!.Map);
        Assert.Equal(30, a.Time);
        Assert.True(a.IsBest);
        Assert.Null(a.Delta);
        var b = s.End(50);
        Assert.Equal(20, b!.Time);
        s.Begin("A", 100);
        var a2 = s.End(135);
        Assert.False(a2!.IsBest);
        Assert.Equal(5, a2.Delta);
        Assert.Equal(30, s.Best("A"));
        s.Begin("A", 200);
        var a3 = s.End(220);
        Assert.True(a3!.IsBest);
        Assert.Equal(-10, a3.Delta);
        Assert.Equal(20, s.Best("A"));
        Assert.Equal(4, s.Recent.Count);
    }

    [Fact]
    public void Same_Map_Again_Keeps_Running()
    {
        var s = new SpeedrunSplits();
        s.Begin("A", 0);
        Assert.Null(s.Begin("A", 10));
        Assert.Equal(20, s.Elapsed(20));
    }

    [Fact]
    public void Short_Visits_Are_Not_Runs()
    {
        var s = new SpeedrunSplits();
        s.Begin("A", 0);
        Assert.Null(s.End(0.5));
        Assert.Null(s.Best("A"));
        Assert.Null(s.CurrentMap);
        Assert.Equal(0, s.Elapsed(3));
    }

    [Fact]
    public void Restart_Resets_Timer_Without_Split()
    {
        var s = new SpeedrunSplits();
        s.Begin("A", 0);
        s.Restart(40);
        Assert.Equal(2, s.Elapsed(42));
        Assert.Empty(s.Recent);
    }

    [Fact]
    public void Bests_Round_Trip()
    {
        var s = new SpeedrunSplits();
        s.Begin("Map One", 0); s.End(12.5);
        var back = SpeedrunSplits.FromJson(JsonReader.Parse(JsonWriter.Write(s.ToJson())) as JsonObject);
        Assert.Equal(12.5, back.Best("Map One"));
        Assert.Null(SpeedrunSplits.FromJson(null).Best("x"));
    }
}

public class BrZoneTests
{
    [Fact]
    public void Radius_Grace_Then_Shrink()
    {
        Assert.Equal(BrZone.StartRadius, BrZone.Radius(0));
        Assert.Equal(BrZone.StartRadius, BrZone.Radius(BrZone.GraceSeconds));
        Assert.Equal((BrZone.StartRadius + BrZone.EndRadius) / 2, BrZone.Radius(BrZone.GraceSeconds + BrZone.ShrinkSeconds / 2), 6);
        Assert.Equal(BrZone.EndRadius, BrZone.Radius(1000));
    }

    [Fact]
    public void Warning_Counts_Down_Before_Close()
    {
        Assert.True(BrZone.Warning(0, false, 100, 6).None);
        var w = BrZone.Warning(BrZone.GraceSeconds - 9.5, false, 100, 6);
        Assert.Equal("ZONE CLOSING IN 10", w.Text);
        Assert.False(w.Urgent);
        Assert.True(BrZone.Warning(BrZone.GraceSeconds - 2.1, false, 100, 6).Urgent);
        Assert.True(BrZone.Warning(BrZone.GraceSeconds + 1, false, 100, 6).None);
        Assert.Equal("FINAL ZONE IN 5", BrZone.Warning(BrZone.GraceSeconds + BrZone.ShrinkSeconds - 5, false, 100, 6).Text);
    }

    [Fact]
    public void Outside_Shows_Time_To_Live()
    {
        var w = BrZone.Warning(60, true, 40, 6);
        Assert.Equal("OUTSIDE THE ZONE - 7s to live", w.Text);
        Assert.True(w.Urgent);
    }

    [Fact]
    public void Status_Line()
    {
        Assert.Equal("Zone closes in 15s", BrZone.Status(0, false));
        Assert.Equal("Zone closing - final in 150s", BrZone.Status(BrZone.GraceSeconds, false));
        Assert.Equal("Final zone", BrZone.Status(500, false));
        Assert.Equal("Round over", BrZone.Status(5, true));
    }
}

public class PracticeRulesTests
{
    [Theory]
    [InlineData(false, "World", true)]
    [InlineData(true, "World", false)]
    [InlineData(false, "MainMenu", false)]
    [InlineData(false, null, false)]
    public void Only_Outside_Multiplayer_In_A_World(bool inLobby, string? scene, bool ok) => Assert.Equal(ok, PracticeRules.CanUse(inLobby, scene));
}
