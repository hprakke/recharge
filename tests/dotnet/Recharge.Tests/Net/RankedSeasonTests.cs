using Recharge.Core.Json;
using Recharge.Net;

namespace Recharge.Tests.Net;

public class RankedPlacementTests
{
    [Theory]
    [InlineData(0, 2)]
    [InlineData(4, 2)]
    [InlineData(5, 1)]
    [InlineData(50, 1)]
    public void First_Five_Weigh_Double(int played, int weight) => Assert.Equal(weight, RankMath.Weight(played));

    [Fact]
    public void Fifth_Match_Still_Doubles_Sixth_Does_Not()
    {
        var fifth = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 1, 2 }, new[] { 4, 10 })[0];
        var sixth = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 1, 2 }, new[] { 5, 10 })[0];
        Assert.Equal(sixth * 2, fifth);
    }

    [Fact]
    public void Placement_Loss_Also_Doubles()
    {
        var placing = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 2, 1 }, new[] { 2, 10 })[0];
        var settled = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 2, 1 }, new[] { 20, 10 })[0];
        Assert.Equal(settled * 2, placing);
    }
}

public class RankSeasonTests
{
    private static long At(int y, int m, int d) => new DateTimeOffset(y, m, d, 12, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds();

    [Fact]
    public void Season_Per_Quarter()
    {
        Assert.Equal(1, RankSeason.Of(At(2026, 1, 1)));
        Assert.Equal(1, RankSeason.Of(At(2026, 3, 31)));
        Assert.Equal(2, RankSeason.Of(At(2026, 4, 1)));
        Assert.Equal(4, RankSeason.Of(At(2026, 12, 11)));
        Assert.Equal(5, RankSeason.Of(At(2027, 1, 1)));
        Assert.Equal(1, RankSeason.Of(At(2020, 6, 1))); // before the first season: season 1
        Assert.Equal("Season 5 (2027 Q1)", RankSeason.Label(5));
    }

    [Theory]
    [InlineData(2000, 1600)]
    [InlineData(400, 800)]
    [InlineData(1200, 1200)]
    [InlineData(1201, 1201)] // 1200.5 rounds away from zero
    public void Soft_Reset_Halves_Distance_To_Middle(int before, int after) => Assert.Equal(after, RankSeason.SoftReset(before));

    [Fact]
    public void New_Season_Resets_Once_And_Restarts_Placements()
    {
        var p = new RankedProfile();
        p.Record(RankedMode.Tag, 1, 2, 800, At(2026, 11, 1)); // rating 1800, season 4
        var rec = p.Get(RankedMode.Tag);
        for (int i = 0; i < 6; i++) p.Record(RankedMode.Tag, 1, 2, 0, At(2026, 11, 2));
        Assert.Equal(4, p.Season);
        Assert.Equal(7, rec.Matches);

        var notes = p.Maintain(At(2027, 1, 2));
        Assert.Single(notes);
        Assert.Equal(1500, rec.Rating);
        Assert.Equal(0, rec.Matches);
        Assert.Equal(0, rec.Wins);
        Assert.Equal(0, rec.Streak);
        Assert.Equal(1500, rec.Peak);
        Assert.Equal(5, p.Season);
        Assert.True(rec.Rank.Tier < 0); // placements again
        Assert.Equal(2, RankMath.Weight(rec.Matches));

        Assert.Empty(p.Maintain(At(2027, 1, 3))); // idempotent
        Assert.Equal(1500, rec.Rating);
    }

    [Fact]
    public void Missed_Seasons_Each_Pull_Toward_Middle()
    {
        var p = new RankedProfile();
        p.Record(RankedMode.BattleRoyale, 1, 2, 1000, At(2026, 2, 1)); // 2000, season 1
        p.Maintain(At(2026, 8, 1)); // season 3: two resets
        Assert.Equal(1400, p.Get(RankedMode.BattleRoyale).Rating);
    }

    [Fact]
    public void Unplayed_Modes_Are_Untouched()
    {
        var p = new RankedProfile();
        p.Get(RankedMode.HideAndSeek); // exists, never played
        p.Season = 1;
        p.Maintain(At(2026, 8, 1));
        Assert.Equal(RankMath.StartRating, p.Get(RankedMode.HideAndSeek).Rating);
    }

    [Fact]
    public void Fresh_Profile_Gets_Stamped_Not_Reset()
    {
        var p = new RankedProfile();
        p.Get(RankedMode.Tag).Rating = 1900;
        p.Get(RankedMode.Tag).Matches = 10;
        Assert.Empty(p.Maintain(At(2026, 12, 1)));
        Assert.Equal(4, p.Season);
        Assert.Equal(1900, p.Get(RankedMode.Tag).Rating);
    }

    [Fact]
    public void Season_And_Decay_State_Round_Trip()
    {
        var p = new RankedProfile { Season = 4 };
        p.Record(RankedMode.Tag, 1, 2, 20, 1_790_000_000);
        p.Get(RankedMode.Tag).DecayWeeks = 3;
        var back = RankedProfile.FromJson(JsonReader.Parse(JsonWriter.Write(p.ToJson())) as JsonObject);
        Assert.Equal(4, back.Season);
        Assert.Equal(1_790_000_000, back.Get(RankedMode.Tag).LastPlayed);
        Assert.Equal(3, back.Get(RankedMode.Tag).DecayWeeks);
    }
}

public class RankDecayTests
{
    private const long Day = 86400;
    private const long T0 = 1_786_000_000;

    private static ModeRecord High(int rating = 1800) => new ModeRecord { Rating = rating, Matches = 20, LastPlayed = T0 };

    [Theory]
    [InlineData(0, 0)]
    [InlineData(13, 0)]
    [InlineData(14, 1)]
    [InlineData(20, 1)]
    [InlineData(21, 2)]
    [InlineData(35, 4)]
    public void Weeks_Due(int idleDays, int weeks) => Assert.Equal(weeks, RankDecay.WeeksDue(T0, T0 + idleDays * Day));

    [Fact]
    public void Grace_Then_Weekly_Steps()
    {
        var r = High();
        Assert.Equal(0, RankDecay.Apply(r, T0 + 13 * Day));
        Assert.Equal(25, RankDecay.Apply(r, T0 + 14 * Day));
        Assert.Equal(0, RankDecay.Apply(r, T0 + 15 * Day)); // already charged
        Assert.Equal(50, RankDecay.Apply(r, T0 + 28 * Day)); // weeks 2 and 3
        Assert.Equal(1800 - 75, r.Rating);
    }

    [Fact]
    public void Never_Below_Floor_And_Low_Ranks_Never_Decay()
    {
        var r = High(1610);
        Assert.Equal(10, RankDecay.Apply(r, T0 + 100 * Day));
        Assert.Equal(RankDecay.Floor, r.Rating);
        var low = High(1300);
        Assert.Equal(0, RankDecay.Apply(low, T0 + 100 * Day));
        Assert.Equal(1300, low.Rating);
    }

    [Fact]
    public void Placement_Records_Do_Not_Decay()
    {
        var r = new ModeRecord { Rating = 1900, Matches = 3, LastPlayed = T0 };
        Assert.Equal(0, RankDecay.Apply(r, T0 + 60 * Day));
        Assert.Equal(1900, r.Rating);
    }

    [Fact]
    public void Playing_Stops_Decay()
    {
        var p = new RankedProfile();
        var r = p.Get(RankedMode.Tag);
        r.Rating = 1800; r.Matches = 20; r.LastPlayed = T0;
        p.Season = RankSeason.Of(T0);
        p.Maintain(T0 + 21 * Day);
        Assert.Equal(1750, r.Rating);
        p.Record(RankedMode.Tag, 2, 2, -5, T0 + 21 * Day);
        Assert.Equal(0, r.DecayWeeks);
        Assert.Empty(p.Maintain(T0 + 30 * Day)); // a fresh grace period
        Assert.Equal(1745, r.Rating);
    }

    [Fact]
    public void Days_Until_Next()
    {
        var r = High();
        Assert.Equal(14, RankDecay.DaysUntilNext(r, T0));
        Assert.Equal(1, RankDecay.DaysUntilNext(r, T0 + 13 * Day));
        Assert.Equal(7, RankDecay.DaysUntilNext(r, T0 + 14 * Day));
        Assert.Equal(-1, RankDecay.DaysUntilNext(High(1500), T0));
    }
}
