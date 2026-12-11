using Recharge.Net;

namespace Recharge.Tests.Net;

public class KothTests
{
    [Fact]
    public void Sole_Player_On_Hill_Scores()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 10, timeLimit: 100);
        k.Tick(2, new[] { 1 });
        Assert.Equal(2, k.ScoreOf(1));
        Assert.Equal(0, k.ScoreOf(2));
        Assert.Equal(1, k.King);
        Assert.False(k.Contested);
    }

    [Fact]
    public void Contested_Hill_Scores_Nobody()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 10, timeLimit: 100);
        k.Tick(3, new[] { 1, 2 });
        Assert.Equal(0, k.ScoreOf(1));
        Assert.Equal(0, k.ScoreOf(2));
        Assert.True(k.Contested);
        Assert.Equal(-1, k.King);
    }

    [Fact]
    public void Empty_Hill_Scores_Nobody_But_Time_Runs()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 10, timeLimit: 100);
        k.Tick(5, new int[0]);
        Assert.Equal(5, k.Elapsed);
        Assert.Equal(-1, k.King);
        Assert.False(k.Contested);
    }

    [Fact]
    public void Reaching_Target_Wins_Immediately()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 10, timeLimit: 100);
        k.Tick(6, new[] { 2 });
        k.Tick(6, new[] { 2 });
        Assert.True(k.Over);
        Assert.Equal(2, k.Winner);
        Assert.Equal(10, k.ScoreOf(2)); // capped at the target
        k.Tick(5, new[] { 1 });          // nothing after the end
        Assert.Equal(0, k.ScoreOf(1));
    }

    [Fact]
    public void Time_Limit_Highest_Score_Wins()
    {
        var k = new KothRules(new[] { 1, 2, 3 }, target: 100, timeLimit: 10);
        k.Tick(4, new[] { 1 });
        k.Tick(5, new[] { 3 });
        k.Tick(5, new[] { 3 }); // only 1 s of this counts: the limit is reached
        Assert.True(k.Over);
        Assert.Equal(3, k.Winner);
        Assert.Equal(6, k.ScoreOf(3));
        var p = k.Placements();
        Assert.Equal(1, p[3]);
        Assert.Equal(2, p[1]);
        Assert.Equal(3, p[2]);
    }

    [Fact]
    public void Tied_At_Time_Limit_Has_No_Winner_And_Shares_Place()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 100, timeLimit: 10);
        k.Tick(5, new[] { 1 });
        k.Tick(5, new[] { 2 });
        Assert.True(k.Over);
        Assert.Equal(-1, k.Winner);
        var p = k.Placements();
        Assert.Equal(1, p[1]);
        Assert.Equal(1, p[2]);
    }

    [Fact]
    public void Late_Joiner_On_Hill_Is_Counted()
    {
        var k = new KothRules(new[] { 1 }, target: 100, timeLimit: 100);
        k.Tick(2, new[] { 9 });
        Assert.Equal(2, k.ScoreOf(9));
    }

    [Fact]
    public void Client_Applies_Host_Board()
    {
        var k = new KothRules(new[] { 1, 2 }, target: 10, timeLimit: 100);
        k.Apply(new Dictionary<int, double> { [1] = 4, [2] = 50 }, 30, 1, false, false);
        Assert.Equal(4, k.ScoreOf(1));
        Assert.Equal(10, k.ScoreOf(2)); // clamped to the target
        Assert.Equal(1, k.King);
        k.Apply(new Dictionary<int, double> { [1] = 4, [2] = 10 }, 31, -1, false, true);
        Assert.True(k.Over);
        Assert.Equal(2, k.Winner);
    }

    [Fact]
    public void OnHill_Is_A_Circle()
    {
        Assert.True(KothRules.OnHill(3, 4, 0, 0, 5));
        Assert.False(KothRules.OnHill(3, 4.01, 0, 0, 5));
    }
}

public class RaceTests
{
    [Fact]
    public void Checkpoints_Count_Only_In_Order()
    {
        var r = new RaceTracker(3);
        Assert.False(r.Reach(1, 5));   // skipped the first
        Assert.True(r.Reach(0, 4));
        Assert.False(r.Reach(0, 6));   // already taken
        Assert.True(r.Reach(1, 9));
        Assert.False(r.Finished);
        Assert.True(r.Reach(2, 15.5));
        Assert.True(r.Finished);
        Assert.Equal(15.5, r.Total);
        Assert.False(r.Reach(3, 20));
    }

    [Fact]
    public void Splits_Are_Differences()
    {
        var r = new RaceTracker(3);
        r.Reach(0, 4); r.Reach(1, 9); r.Reach(2, 15.5);
        Assert.Equal(new[] { 4.0, 5.0, 6.5 }, r.Splits());
    }

    [Fact]
    public void Time_Never_Goes_Backwards()
    {
        var r = new RaceTracker(2);
        r.Reach(0, 10);
        r.Reach(1, 8);
        Assert.Equal(10, r.Total);
        Assert.Equal(0, r.Splits()[1]);
    }

    [Fact]
    public void Board_Standings_Finishers_Then_Progress()
    {
        var b = new RaceBoard(3, new[] { 1, 2, 3, 4 });
        foreach (var (id, i, t) in new[] { (1, 0, 5.0), (1, 1, 10.0), (2, 0, 4.0), (2, 1, 9.0), (2, 2, 20.0), (3, 0, 6.0), (3, 1, 12.0), (3, 2, 18.0), (4, 0, 3.0) })
            Assert.True(b.Report(id, i, t));
        Assert.Equal(new[] { 3, 2, 1, 4 }, b.Standings());
        var p = b.Placements();
        Assert.Equal(1, p[3]); Assert.Equal(2, p[2]); Assert.Equal(3, p[1]); Assert.Equal(4, p[4]);
        Assert.False(b.AllFinished);
        Assert.Equal(18, b.Total(3));
        Assert.Null(b.Total(1));
    }

    [Fact]
    public void Board_Ignores_Repeats_And_Gaps()
    {
        var b = new RaceBoard(3, new[] { 1 });
        Assert.True(b.Report(1, 0, 2));
        Assert.False(b.Report(1, 0, 2));  // a resent message
        Assert.False(b.Report(1, 2, 9));  // a gap
        Assert.False(b.Report(1, 5, 9));  // out of range
        Assert.Equal(1, b.Taken(1));
    }

    [Fact]
    public void Board_Gap_To_Fastest_At_Checkpoint()
    {
        var b = new RaceBoard(2, new[] { 1, 2 });
        b.Report(1, 0, 5); b.Report(2, 0, 6.5);
        Assert.Equal(0, b.GapAt(1, 0));
        Assert.Equal(1.5, b.GapAt(2, 0));
        Assert.Null(b.GapAt(2, 1));
    }

    [Fact]
    public void Same_Progress_And_Time_Share_Place()
    {
        var b = new RaceBoard(2, new[] { 1, 2, 3 });
        b.Report(1, 0, 5); b.Report(2, 0, 5);
        var p = b.Placements();
        Assert.Equal(1, p[1]); Assert.Equal(1, p[2]); Assert.Equal(3, p[3]);
    }

    [Fact]
    public void All_Finished()
    {
        var b = new RaceBoard(1, new[] { 1, 2 });
        b.Report(1, 0, 5);
        Assert.False(b.AllFinished);
        b.Report(2, 0, 7);
        Assert.True(b.AllFinished);
    }

    [Theory]
    [InlineData(12.345, false, "12.35")]
    [InlineData(5.0, false, "5.00")]
    [InlineData(62.35, false, "1:02.35")]
    [InlineData(59.999, false, "1:00.00")]
    [InlineData(1.5, true, "+1.50")]
    [InlineData(-0.4, true, "-0.40")]
    public void Format(double s, bool signed, string expected) => Assert.Equal(expected, RaceMath.Format(s, signed));
}

public class InfectionTests
{
    [Fact]
    public void Infected_Stay_Infected_And_Spread()
    {
        var r = new InfectionRules(new[] { 1, 2, 3, 4, 5 }, 1);
        Assert.True(r.Infect(2, 1));
        Assert.True(r.Infect(3, 2));       // a newly infected player infects too
        Assert.True(r.IsInfected(2));
        Assert.False(r.Infect(2, 1));      // already infected
        Assert.False(r.Over);
        Assert.Equal(2, r.SurvivorCount);
    }

    [Fact]
    public void Survivor_Cannot_Infect()
    {
        var r = new InfectionRules(new[] { 1, 2, 3 }, 1);
        Assert.False(r.Infect(3, 2));
        Assert.False(r.IsInfected(3));
    }

    [Fact]
    public void Last_Survivor_Wins_And_Order_Gives_Places()
    {
        var r = new InfectionRules(new[] { 1, 2, 3, 4 }, 1);
        r.Infect(3, 1);
        r.Infect(2, 3);
        Assert.True(r.Over);
        Assert.Equal(4, r.LastSurvivor);
        var p = r.Placements();
        Assert.Equal(1, p[4]);
        Assert.Equal(2, p[2]); // infected last
        Assert.Equal(3, p[3]);
        Assert.Equal(4, p[1]); // patient zero
    }

    [Fact]
    public void Time_Up_Survivors_Share_First()
    {
        var r = new InfectionRules(new[] { 1, 2, 3, 4 }, 1);
        r.Infect(2, 1);
        r.TimeUp();
        Assert.True(r.Over);
        Assert.True(r.TimedOut);
        Assert.Equal(-1, r.LastSurvivor);
        var p = r.Placements();
        Assert.Equal(1, p[3]); Assert.Equal(1, p[4]);
        Assert.Equal(3, p[2]);
        Assert.Equal(4, p[1]);
    }

    [Fact]
    public void Simultaneous_Last_Infections_Share_First()
    {
        var r = new InfectionRules(new[] { 1, 2, 3 }, 1);
        r.InfectMany(new[] { 2, 3 }, 1);
        Assert.True(r.Over);
        var p = r.Placements();
        Assert.Equal(1, p[2]); Assert.Equal(1, p[3]); Assert.Equal(3, p[1]);
    }

    [Fact]
    public void Leaver_Drops_Out_And_Can_End_Round()
    {
        var r = new InfectionRules(new[] { 1, 2, 3 }, 1);
        r.Leave(3);
        Assert.True(r.Over);
        Assert.Equal(2, r.LastSurvivor);
        Assert.False(r.Placements().ContainsKey(3));
    }

    [Fact]
    public void Nothing_After_Over()
    {
        var r = new InfectionRules(new[] { 1, 2, 3 }, 1);
        r.Infect(2, 1);
        Assert.False(r.Infect(3, 1));
    }
}

public class MatchSummaryTests
{
    [Fact]
    public void Mvp_And_Longest_Streak()
    {
        var places = new Dictionary<int, int> { [1] = 1, [2] = 2, [3] = 3, [4] = 4 };
        var events = new[]
        {
            MatchEvent.Scored(1, 2, 4),
            MatchEvent.Scored(2, 2, 3), // 2: streak 2
            MatchEvent.Scored(3, 1, 2), // 2 goes out
            MatchEvent.Scored(4, 1, 3),
            MatchEvent.Scored(5, 1, 4), // 1: streak 3
        };
        var s = MatchSummary.Build(places, events);
        Assert.Equal(1, s.Mvp);
        Assert.Equal(1, s.StreakHolder);
        Assert.Equal(3, s.LongestStreak);
        Assert.Equal(3 * 100 + 150 + 2 * 20, s.Line(1)!.Points);
        Assert.Equal(2, s.Line(2)!.LongestStreak);
        Assert.Equal(new[] { 1, 2, 3, 4 }, s.Lines.Select(l => l.Id));
    }

    [Fact]
    public void Going_Out_Breaks_A_Streak()
    {
        var places = new Dictionary<int, int> { [1] = 2, [2] = 1 };
        var s = MatchSummary.Build(places, new[]
        {
            MatchEvent.Scored(1, 1, 2), MatchEvent.WentOut(2, 1), MatchEvent.Scored(3, 1, 2), MatchEvent.Scored(4, 1, 2),
        });
        Assert.Equal(2, s.Line(1)!.LongestStreak);
        Assert.Equal(3, s.Line(1)!.Scores);
    }

    [Fact]
    public void Events_Are_Ordered_By_Time()
    {
        var places = new Dictionary<int, int> { [1] = 1, [2] = 2 };
        var s = MatchSummary.Build(places, new[] { MatchEvent.Scored(3, 1, 2), MatchEvent.WentOut(2, 1), MatchEvent.Scored(1, 1, 2) });
        Assert.Equal(1, s.Line(1)!.LongestStreak);
    }

    [Fact]
    public void No_Scores_Mvp_Is_The_Winner()
    {
        var s = MatchSummary.Build(new Dictionary<int, int> { [5] = 2, [7] = 1 }, new MatchEvent[0]);
        Assert.Equal(7, s.Mvp);
        Assert.Equal(-1, s.StreakHolder);
        Assert.Equal(0, s.LongestStreak);
    }

    [Fact]
    public void Tie_On_Points_Goes_To_Better_Place()
    {
        var places = new Dictionary<int, int> { [1] = 2, [2] = 1 };
        var s = MatchSummary.Build(places, new[] { MatchEvent.Scored(1, 1, 3), MatchEvent.Scored(2, 2, 3) });
        // 1: 100 + 75 = 175; 2: 100 + 150 = 250
        Assert.Equal(2, s.Mvp);
        var even = MatchSummary.Build(new Dictionary<int, int> { [1] = 1, [2] = 1 }, new MatchEvent[0]);
        Assert.Equal(1, even.Mvp); // same points, same place: lower id
    }

    [Fact]
    public void Empty_Round()
    {
        var s = MatchSummary.Build(new Dictionary<int, int>(), new MatchEvent[0]);
        Assert.Equal(-1, s.Mvp);
        Assert.Empty(s.Lines);
    }
}
