using Recharge.Core.Json;
using Recharge.Net;

namespace Recharge.Tests.Net;

public class RankedTests
{
    [Fact]
    public void Winner_Gains_Last_Loses_Sum_Near_Zero()
    {
        var d = RankMath.Deltas(new[] { 1000, 1000, 1000, 1000 }, new[] { 1, 2, 3, 4 }, new[] { 10, 10, 10, 10 });
        Assert.True(d[0] > 0);
        Assert.True(d[3] < 0);
        Assert.True(d[0] > d[1] && d[1] > d[2] && d[2] > d[3]);
        Assert.InRange(d.Sum(), -2, 2);
    }

    [Fact]
    public void Upset_Pays_More_Than_Expected_Win()
    {
        var upset = RankMath.Deltas(new[] { 900, 1400 }, new[] { 1, 2 }, new[] { 10, 10 })[0];
        var expected = RankMath.Deltas(new[] { 1400, 900 }, new[] { 1, 2 }, new[] { 10, 10 })[0];
        Assert.True(upset > expected);
        Assert.True(expected >= 1); // a win never costs rating
    }

    [Fact]
    public void Placement_Matches_Move_Twice_As_Fast()
    {
        var placing = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 1, 2 }, new[] { 0, 10 });
        var settled = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 1, 2 }, new[] { 10, 10 });
        Assert.Equal(settled[0] * 2, placing[0]);
    }

    [Fact]
    public void Ties_Draw()
    {
        var d = RankMath.Deltas(new[] { 1000, 1000 }, new[] { 1, 1 }, new[] { 10, 10 });
        Assert.Equal(1, d[0]); // both "won": the floor of +1 applies
    }

    [Theory]
    [InlineData(0, 10, "Iron IV")]
    [InlineData(1000, 10, "Silver IV")]
    [InlineData(1199, 10, "Silver I")]
    [InlineData(1250, 10, "Gold III")]
    [InlineData(1900, 10, "Master")]
    [InlineData(2400, 10, "Legend")]
    [InlineData(1500, 2, "Unranked")]
    public void Ladder_Labels(int rating, int matches, string label) => Assert.Equal(label, RankLadder.Of(rating, matches).Label);

    [Fact]
    public void Unranked_Counts_Placements_Left()
    {
        Assert.Equal(3, RankLadder.Of(1000, 2).PlacementsLeft);
        Assert.Equal(0, RankLadder.Of(1000, 5).PlacementsLeft);
    }

    [Fact]
    public void Profile_Records_And_RoundTrips()
    {
        var p = new RankedProfile { Animations = false, Featured = RankedMode.Tag };
        p.Record(RankedMode.BattleRoyale, 1, 4, 30, 100);
        p.Record(RankedMode.BattleRoyale, 3, 4, -12, 200);
        var back = RankedProfile.FromJson((JsonObject)JsonReader.Parse(JsonWriter.Write(p.ToJson(), 0)));
        var br = back.Get(RankedMode.BattleRoyale);
        Assert.Equal(1018, br.Rating);
        Assert.Equal(2, br.Matches);
        Assert.Equal(1, br.Wins);
        Assert.Equal(0, br.Streak);
        Assert.Equal(2, back.History.Count);
        Assert.Equal(-12, back.History[0].Delta);
        Assert.False(back.Animations);
        Assert.Equal(RankedMode.Tag, back.Featured);
    }

    [Fact]
    public void Malformed_File_Falls_Back_To_Defaults()
    {
        var back = RankedProfile.FromJson((JsonObject)JsonReader.Parse("{\"modes\":{\"Nope\":{},\"Tag\":{\"rating\":-50}},\"history\":[1,{\"mode\":\"x\"}]}"));
        Assert.Equal(0, back.Get(RankedMode.Tag).Rating);
        Assert.Empty(back.History);
        Assert.True(back.ShowBadges);
    }
}
