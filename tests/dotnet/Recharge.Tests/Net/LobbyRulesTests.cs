using Recharge.Net;

namespace Recharge.Tests.Net;

public class MapVoteTests
{
    [Fact]
    public void Most_Votes_Wins()
    {
        var v = new MapVote(new[] { "a", "b", "c" });
        v.Cast(1, 1); v.Cast(2, 1); v.Cast(3, 2);
        Assert.Equal(new[] { 0, 2, 1 }, v.Tally());
        Assert.Equal(1, v.Winner(0));
    }

    [Fact]
    public void New_Vote_Replaces_Old()
    {
        var v = new MapVote(new[] { "a", "b" });
        v.Cast(1, 0);
        v.Cast(1, 1);
        Assert.Equal(new[] { 0, 1 }, v.Tally());
        Assert.Equal(1, v.VoteCount);
    }

    [Fact]
    public void Invalid_Option_Rejected()
    {
        var v = new MapVote(new[] { "a" });
        Assert.False(v.Cast(1, 3));
        Assert.False(v.Cast(1, -1));
        Assert.Equal(0, v.VoteCount);
    }

    [Fact]
    public void Tie_Goes_To_Option_That_Reached_Count_First()
    {
        var v = new MapVote(new[] { "a", "b", "c" });
        v.Cast(1, 2); v.Cast(2, 0); v.Cast(3, 0); v.Cast(4, 2);
        // a reached 2 votes with the 3rd vote, c with the 4th
        Assert.Equal(0, v.Winner(123));
    }

    [Fact]
    public void Revote_Moves_To_The_Back()
    {
        var v = new MapVote(new[] { "a", "b" });
        v.Cast(1, 0); v.Cast(2, 1);
        v.Cast(1, 1); v.Cast(1, 0); // 1 changed their mind twice: their a-vote is now the newest
        Assert.Equal(1, v.Winner(0));
    }

    [Fact]
    public void Same_Vote_Again_Keeps_Its_Place()
    {
        var v = new MapVote(new[] { "a", "b" });
        v.Cast(1, 0); v.Cast(2, 1); v.Cast(1, 0);
        Assert.Equal(0, v.Winner(0));
    }

    [Fact]
    public void No_Votes_Seeded_Pick_Is_Stable()
    {
        var v = new MapVote(new[] { "a", "b", "c", "d" });
        int w = v.Winner(42);
        Assert.InRange(w, 0, 3);
        Assert.Equal(w, new MapVote(new[] { "a", "b", "c", "d" }).Winner(42));
        var picks = Enumerable.Range(0, 40).Select(s => v.Winner(s)).Distinct().Count();
        Assert.True(picks > 1);
    }

    [Fact]
    public void Withdraw_Removes_Vote()
    {
        var v = new MapVote(new[] { "a", "b" });
        v.Cast(1, 0); v.Cast(2, 1); v.Cast(3, 1);
        v.Withdraw(2); v.Withdraw(3);
        Assert.Equal(0, v.Winner(0));
    }
}

public class TeamBalancerTests
{
    [Fact]
    public void Even_Split_Of_Four()
    {
        var r = new Dictionary<int, int> { [1] = 1800, [2] = 1200, [3] = 1000, [4] = 1600 };
        var t = TeamBalancer.Split(r);
        Assert.Equal(2, t.Count);
        Assert.Equal(2, t[0].Count);
        Assert.Equal(2, t[1].Count);
        Assert.Equal(0, TeamBalancer.Gap(r, t)); // 1800+1000 vs 1600+1200
    }

    [Fact]
    public void Swaps_Fix_What_Greedy_Misses()
    {
        // Greedy alone ends {100,50,40} vs {90,60,0}: a gap of 40. No 3-3 split hits 170/170; the best gap is 20.
        var r = new Dictionary<int, int> { [1] = 100, [2] = 90, [3] = 60, [4] = 50, [5] = 40, [6] = 0 };
        var t = TeamBalancer.Split(r);
        Assert.Equal(3, t[0].Count);
        Assert.Equal(3, t[1].Count);
        Assert.Equal(20, TeamBalancer.Gap(r, t));
    }

    [Fact]
    public void Odd_Count_Sizes_Differ_By_One()
    {
        var r = new Dictionary<int, int> { [1] = 1500, [2] = 1400, [3] = 1300, [4] = 1200, [5] = 1100 };
        var t = TeamBalancer.Split(r);
        Assert.Equal(1, Math.Abs(t[0].Count - t[1].Count));
        Assert.Equal(5, t.Sum(x => x.Count));
    }

    [Fact]
    public void Every_Player_Placed_Once()
    {
        var r = Enumerable.Range(1, 9).ToDictionary(i => i, i => 1000 + i * 37 % 300);
        var t = TeamBalancer.Split(r, 3);
        Assert.Equal(r.Keys.OrderBy(x => x), t.SelectMany(x => x).OrderBy(x => x));
        Assert.All(t, team => Assert.Equal(3, team.Count));
    }

    [Fact]
    public void Deterministic()
    {
        var r = new Dictionary<int, int> { [4] = 1000, [2] = 1000, [3] = 1000, [1] = 1000 };
        var a = TeamBalancer.Split(r);
        var b = TeamBalancer.Split(new Dictionary<int, int>(r.Reverse()));
        Assert.Equal(a[0], b[0]);
        Assert.Equal(a[1], b[1]);
    }

    [Fact]
    public void Empty_And_Single()
    {
        Assert.All(TeamBalancer.Split(new Dictionary<int, int>()), t => Assert.Empty(t));
        var one = TeamBalancer.Split(new Dictionary<int, int> { [1] = 1000 });
        Assert.Single(one[0]);
        Assert.Empty(one[1]);
    }
}

public class SpectatorQueueTests
{
    [Fact]
    public void First_Come_First_Served()
    {
        var q = new SpectatorQueue();
        q.Enqueue(5); q.Enqueue(3); q.Enqueue(9);
        Assert.Equal(new[] { 5, 3, 9 }, q.Order());
        Assert.Equal(2, q.PositionOf(3));
        Assert.Equal(0, q.PositionOf(42));
    }

    [Fact]
    public void Enqueue_Twice_Keeps_Place()
    {
        var q = new SpectatorQueue();
        q.Enqueue(5); q.Enqueue(3); q.Enqueue(5);
        Assert.Equal(new[] { 5, 3 }, q.Order());
    }

    [Fact]
    public void Take_Removes_Front_And_Waiters_Go_Ahead_Of_Newcomers()
    {
        var q = new SpectatorQueue();
        q.Enqueue(1); q.Enqueue(2); q.Enqueue(3);
        Assert.Equal(new[] { 1 }, q.Take(1));
        q.Enqueue(4); // arrives after 2 and 3 sat out a round
        Assert.Equal(new[] { 2, 3, 4 }, q.Order());
        // 2 and 3 have now skipped one round; 4 none. Even if 4 had arrived first in a new queue it would wait.
        Assert.Equal(new[] { 2, 3 }, q.Take(2));
        Assert.Equal(new[] { 4 }, q.Order());
    }

    [Fact]
    public void Skipped_Round_Beats_Earlier_Arrival()
    {
        var q = new SpectatorQueue();
        q.Enqueue(1); q.Enqueue(2);
        q.Take(0);         // a round started with no room: both skipped one
        q.Remove(1);       // 1 left
        q.Enqueue(1);      // and came back: they start over
        Assert.Equal(new[] { 2, 1 }, q.Order());
    }

    [Fact]
    public void Leaving_Drops_From_Queue()
    {
        var q = new SpectatorQueue();
        q.Enqueue(1); q.Enqueue(2);
        q.Remove(1);
        Assert.Equal(new[] { 2 }, q.Order());
        Assert.Equal(1, q.Count);
        Assert.False(q.Contains(1));
    }
}
