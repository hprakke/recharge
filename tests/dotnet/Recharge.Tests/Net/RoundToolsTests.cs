using Recharge.Net;

namespace Recharge.Tests.Net;

public class EmoteTests
{
    [Fact]
    public void Pick_Goes_Clockwise_From_Up()
    {
        int n = Emotes.All.Count; // 8
        Assert.Equal(0, Emotes.Pick(0, 100, 20, n));
        Assert.Equal(2, Emotes.Pick(100, 0, 20, n));
        Assert.Equal(4, Emotes.Pick(0, -100, 20, n));
        Assert.Equal(6, Emotes.Pick(-100, 0, 20, n));
        Assert.Equal(1, Emotes.Pick(70, 70, 20, n));
        Assert.Equal(7, Emotes.Pick(-70, 70, 20, n));
        Assert.Equal(0, Emotes.Pick(-5, 100, 20, n)); // a little left of up is still slot 0
    }

    [Fact]
    public void Pick_Inside_Dead_Zone_Is_None()
    {
        Assert.Equal(-1, Emotes.Pick(3, 4, 10, 8));
        Assert.Equal(-1, Emotes.Pick(0, 100, 10, 0));
    }

    [Fact]
    public void Slot_Positions_Match_Pick()
    {
        for (int i = 0; i < 8; i++)
        {
            var (x, y) = Emotes.SlotPosition(i, 8, 200);
            Assert.Equal(i, Emotes.Pick(x, y, 20, 8));
        }
    }

    [Fact]
    public void Board_Shows_For_A_While_With_Cooldown()
    {
        var b = new EmoteBoard();
        Assert.True(b.Show(3, 1, 10));
        Assert.Equal("GG", b.Current(3, 11)!.Value.text);
        Assert.False(b.Show(3, 2, 10.5));            // too soon
        Assert.False(b.CanSend(3, 10.5));
        Assert.Equal("GG", b.Current(3, 11)!.Value.text);
        Assert.True(b.Show(3, 2, 10 + Emotes.Cooldown));
        Assert.Null(b.Current(3, 10 + Emotes.Cooldown + Emotes.ShowFor));
        Assert.False(b.Show(4, 99, 0));              // unknown emote
        Assert.False(b.Show(4, -1, 0));
        Assert.Empty(b.Players(100));
    }
}

public class ChatStampsTests
{
    private static readonly DateTime T0 = new DateTime(2026, 1, 1, 14, 5, 0);

    private static string L(string s) => new string(s.ToCharArray()); // its own object, like a real chat line

    [Fact]
    public void New_Lines_Get_Now_Old_Keep_Theirs()
    {
        var s = new ChatStamps();
        var lines = new List<string> { L("a"), L("b") };
        Assert.True(s.Sync(lines, T0));
        Assert.False(s.Sync(lines, T0.AddMinutes(1)));
        lines.Add(L("c"));
        Assert.True(s.Sync(lines, T0.AddMinutes(2)));
        Assert.Equal(T0, s.At(0));
        Assert.Equal(T0.AddMinutes(2), s.At(2));
    }

    [Fact]
    public void A_Full_Chat_That_Drops_Its_Oldest_Still_Counts_As_Changed()
    {
        var s = new ChatStamps();
        var lines = new List<string> { L("a"), L("b"), L("c") };
        s.Sync(lines, T0);
        lines.Add(L("d"));
        lines.RemoveAt(0); // same count as before
        Assert.True(s.Sync(lines, T0.AddMinutes(5)));
        Assert.Equal(3, s.Count);
        Assert.Equal(T0, s.At(0));                 // b
        Assert.Equal(T0.AddMinutes(5), s.At(2));   // d
    }

    [Fact]
    public void Same_Text_Lines_Are_Told_Apart()
    {
        var s = new ChatStamps();
        var lines = new List<string> { L("gg"), L("gg") };
        s.Sync(lines, T0);
        lines.Add(L("gg"));
        lines.RemoveAt(0);
        Assert.True(s.Sync(lines, T0.AddMinutes(1)));
        Assert.Equal(T0.AddMinutes(1), s.At(1));
    }

    [Fact]
    public void Cleared_Chat_Starts_Over()
    {
        var s = new ChatStamps();
        s.Sync(new List<string> { L("a") }, T0);
        Assert.True(s.Sync(new List<string>(), T0));
        Assert.Equal(0, s.Count);
        Assert.True(s.Sync(new List<string> { L("x") }, T0.AddHours(1)));
        Assert.Equal(T0.AddHours(1), s.At(0));
        Assert.Null(s.At(5));
    }

    [Fact]
    public void Format_Is_24_Hour() => Assert.Equal("14:05", ChatStamps.Format(T0));
}

public class PlayerListTests
{
    [Fact]
    public void Orders_By_Score_Then_Name_With_Out_Players_Last()
    {
        var rows = new[]
        {
            new PlayerListRow { Id = 1, Name = "bob", Score = 10 },
            new PlayerListRow { Id = 2, Name = "Amy", Score = 10 },
            new PlayerListRow { Id = 3, Name = "cat", Score = 50, Out = true },
            new PlayerListRow { Id = 4, Name = "dan", Score = 20 },
            new PlayerListRow { Id = 5, Name = "eve" },
        };
        Assert.Equal(new[] { 4, 2, 1, 5, 3 }, PlayerList.Order(rows).Select(r => r.Id));
    }

    [Fact]
    public void Header_Counts_And_Averages_Peer_Pings()
    {
        var rows = new[]
        {
            new PlayerListRow { Id = 1, Local = true, PingMs = 0 },
            new PlayerListRow { Id = 2, PingMs = 40 },
            new PlayerListRow { Id = 3, PingMs = 62 },
        };
        Assert.Equal("3 players · avg 51 ms", PlayerList.Header(rows));
        Assert.Equal("1 player", PlayerList.Header(new[] { new PlayerListRow { Local = true } }));
    }
}

public class EventFeedTests
{
    [Fact]
    public void Newest_First_Capped_And_Expiring()
    {
        var f = new EventFeed();
        for (int i = 0; i < EventFeed.Cap + 2; i++) f.Add("e" + i, i);
        var v = f.Visible(EventFeed.Cap + 1);
        Assert.Equal(EventFeed.Cap, v.Count);
        Assert.Equal("e" + (EventFeed.Cap + 1), v[0]);
        Assert.Empty(f.Visible(100));
        f.Add("", 100);
        Assert.Empty(f.Visible(100));
    }

    [Fact]
    public void Texts_Name_Both_Sides()
    {
        Assert.Contains("ann", EventFeed.Kill("ann", "ben"));
        Assert.Contains("ben", EventFeed.Kill("ann", "ben"));
        Assert.Contains("infected", EventFeed.Infected("ann", "ben"));
        Assert.Contains("took the hill", EventFeed.TookHill("ann"));
    }

    [Fact]
    public void Hill_Watcher_Reports_Changes_Only()
    {
        var w = new HillWatcher();
        Assert.Equal((HillWatcher.Change.None, -1), w.Update(-1, false));
        Assert.Equal((HillWatcher.Change.Took, 3), w.Update(3, false));
        Assert.Equal((HillWatcher.Change.None, -1), w.Update(3, false));
        Assert.Equal((HillWatcher.Change.Contested, -1), w.Update(-1, true));
        Assert.Equal((HillWatcher.Change.None, -1), w.Update(-1, true));
        Assert.Equal((HillWatcher.Change.Took, 3), w.Update(3, false)); // won it back
        Assert.Equal((HillWatcher.Change.Lost, 3), w.Update(-1, false));
        Assert.Equal((HillWatcher.Change.Took, 5), w.Update(5, false));
        Assert.Equal((HillWatcher.Change.Took, 6), w.Update(6, false)); // straight swap
    }
}

public class RoundSettingsTests
{
    [Fact]
    public void Set_Parses_And_Clamps()
    {
        var s = new RoundSettings();
        Assert.Equal("Round time 3:00", s.TrySet("time", "3:00", out _));
        Assert.Equal(180, s.RoundTime);
        Assert.NotNull(s.TrySet("time", "5", out _));
        Assert.Equal(RoundSettings.MinRoundTime, s.RoundTime);
        Assert.NotNull(s.TrySet("zone", "1.5x", out _));
        Assert.Equal(1.5, s.ZoneSpeed);
        Assert.NotNull(s.TrySet("zone", "99", out _));
        Assert.Equal(RoundSettings.MaxZoneSpeed, s.ZoneSpeed);
        Assert.NotNull(s.TrySet("target", "90s", out _));
        Assert.Equal(90, s.KothTarget);
        Assert.NotNull(s.TrySet("laps", "3", out _));
        Assert.Equal(3, s.Laps);
        Assert.NotNull(s.TrySet("laps", "50", out _));
        Assert.Equal(RoundSettings.MaxLaps, s.Laps);
        Assert.NotNull(s.TrySet("check", "on", out _));
        Assert.True(s.ReadyCheck);
    }

    [Fact]
    public void Bad_Input_Is_Refused_And_Leaves_Values()
    {
        var s = new RoundSettings();
        Assert.Null(s.TrySet("time", "soon", out var e1));
        Assert.NotEmpty(e1);
        Assert.Null(s.TrySet("zone", "-1", out _));
        Assert.Null(s.TrySet("laps", "2.5", out _));
        Assert.Null(s.TrySet("time", "1:75", out _));
        Assert.Null(s.TrySet("colour", "red", out var e2));
        Assert.Contains("laps", e2);
        Assert.Equal(RoundSettings.DefaultRoundTime, s.RoundTime);
        Assert.Equal(1, s.Laps);
    }

    [Fact]
    public void Wire_Values_Are_Clamped()
    {
        var s = RoundSettings.From(double.NaN, -3, 100000, 0);
        Assert.Equal(RoundSettings.DefaultRoundTime, s.RoundTime);
        Assert.Equal(RoundSettings.DefaultZoneSpeed, s.ZoneSpeed);
        Assert.Equal(RoundSettings.MaxKothTarget, s.KothTarget);
        Assert.Equal(1, s.Laps);
    }

    [Fact]
    public void Koth_Limit_Never_Below_Target()
    {
        var s = new RoundSettings { RoundTime = 60, KothTarget = 120 };
        Assert.Equal(120, s.KothTimeLimit);
    }

    [Fact]
    public void Faster_Zone_Shrinks_Sooner()
    {
        double mid = BrZone.GraceSeconds + BrZone.ShrinkSeconds / 4;
        Assert.True(BrZone.Radius(mid, 2) < BrZone.Radius(mid, 1));
        Assert.Equal(BrZone.EndRadius, BrZone.Radius(BrZone.GraceSeconds + BrZone.ShrinkSeconds / 2, 2));
        Assert.Equal(BrZone.Radius(mid), BrZone.Radius(mid, 0)); // nonsense speed = normal
        Assert.Equal("Final zone", BrZone.Status(BrZone.GraceSeconds + BrZone.ShrinkSeconds / 2 + 1, false, 2));
    }

    [Fact]
    public void Race_Laps_Map_Checkpoints_To_Gates()
    {
        Assert.Equal(12, RaceLaps.Total(4, 3));
        Assert.Equal(1, RaceLaps.Gate(5, 4));
        Assert.Equal(2, RaceLaps.Lap(5, 4, 3));
        Assert.Equal(3, RaceLaps.Lap(12, 4, 3)); // finished: clamped
        Assert.Equal("lap 2/3 · gate 2/4", RaceLaps.Label(5, 4, 3));
        Assert.Equal("checkpoint 2/4", RaceLaps.Label(1, 4, 1));
    }
}

public class SpectateCycleTests
{
    [Fact]
    public void Steps_Through_Live_Players_Then_Back_To_Self()
    {
        var c = new SpectateCycle();
        var live = new[] { 7, 2, 5 };
        Assert.Equal(2, c.Step(live));
        Assert.Equal(5, c.Step(live));
        Assert.Equal(7, c.Step(live));
        Assert.Equal(-1, c.Step(live));
        Assert.Equal(7, c.Step(live, forward: false));
        Assert.Equal(5, c.Step(live, forward: false));
        Assert.Equal(-1, c.Step(new int[0]));
    }

    [Fact]
    public void Target_Knocked_Out_Moves_On()
    {
        var c = new SpectateCycle();
        c.Step(new[] { 2, 5, 7 });
        c.Step(new[] { 2, 5, 7 }); // 5
        Assert.Equal(7, c.Refresh(new[] { 2, 7 }));
        Assert.Equal(2, c.Refresh(new[] { 2 }));   // wraps
        Assert.Equal(-1, c.Refresh(new int[0]));
    }

    [Fact]
    public void Only_Players_Out_Of_The_Round_May_Spectate()
    {
        Assert.True(SpectateCycle.Allowed(roundActive: false, localPlaying: false));
        Assert.True(SpectateCycle.Allowed(roundActive: true, localPlaying: false));
        Assert.False(SpectateCycle.Allowed(roundActive: true, localPlaying: true));
    }
}

public class ReadyCheckTests
{
    [Fact]
    public void Passes_When_All_Ready()
    {
        var r = new ReadyCheck(1, new[] { 1, 2, 3 }, 0);
        Assert.True(r.Answer(1, true));
        Assert.True(r.Answer(2, true));
        Assert.Equal(ReadyCheck.State.Pending, r.Tick(1));
        Assert.Equal(new[] { 3 }, r.Waiting);
        Assert.True(r.Answer(3, true));
        Assert.Equal(ReadyCheck.State.Passed, r.Result);
        Assert.False(r.Answer(3, false)); // over
    }

    [Fact]
    public void One_Decline_Fails_It()
    {
        var r = new ReadyCheck(1, new[] { 1, 2 }, 0);
        r.Answer(1, true);
        r.Answer(2, false);
        Assert.Equal(ReadyCheck.State.Declined, r.Result);
        Assert.Equal(new[] { 2 }, r.Declined);
    }

    [Fact]
    public void Times_Out_And_Ignores_Strangers()
    {
        var r = new ReadyCheck(1, new[] { 1, 2 }, 10, 15);
        Assert.False(r.Answer(9, true));
        r.Answer(1, true);
        Assert.Equal(5, r.SecondsLeft(20));
        Assert.Equal(ReadyCheck.State.TimedOut, r.Tick(25));
        Assert.Equal(new[] { 2 }, r.Waiting);
    }

    [Fact]
    public void Leaver_No_Longer_Holds_It_Up()
    {
        var r = new ReadyCheck(1, new[] { 1, 2 }, 0);
        r.Answer(1, true);
        r.Leave(2);
        Assert.Equal(ReadyCheck.State.Passed, r.Result);
        Assert.Throws<ArgumentException>(() => new ReadyCheck(1, new int[0], 0));
    }
}

public class SplitPaceTests
{
    [Fact]
    public void Ahead_Is_Green_Behind_Is_Red()
    {
        Assert.Equal(-2, SplitPace.Delta(8, 10));
        Assert.Null(SplitPace.Delta(8, null));
        Assert.Equal(SplitPace.Ahead, SplitPace.Color(-0.5));
        Assert.Equal(SplitPace.Behind, SplitPace.Color(0.5));
        Assert.Equal(SplitPace.Even, SplitPace.Color(null));
        Assert.Equal("<color=#5bf08f>-2.00</color>", SplitPace.Markup(-2));
        Assert.Equal("<color=#ff6b6b>+1:01.00</color>", SplitPace.Markup(61));
        Assert.Equal("", SplitPace.Markup(null));
    }

    [Fact]
    public void Progress_Clamps()
    {
        Assert.Equal(0.5, SplitPace.Progress(5, 10));
        Assert.Equal(1, SplitPace.Progress(15, 10));
        Assert.Equal(0, SplitPace.Progress(5, null));
    }
}
