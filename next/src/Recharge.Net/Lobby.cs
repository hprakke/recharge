using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// A map vote: a fixed list of options, one vote per player (a new vote replaces the old one). The tally is run by
    /// the host. Tie-break: among the options with the most votes, the one that reached that count first wins (votes are
    /// numbered in the order the host received them); with no votes at all, a pick seeded by <c>seed</c> (the round id),
    /// so a re-run of the same vote gives the same map.
    /// </summary>
    public sealed class MapVote
    {
        private readonly List<string> _options;
        private readonly Dictionary<int, (int option, long seq)> _votes = new Dictionary<int, (int, long)>();
        private long _seq;

        public MapVote(IEnumerable<string> options)
        {
            _options = options.ToList();
            if (_options.Count == 0) throw new ArgumentException("a vote needs at least one option", nameof(options));
        }

        public IReadOnlyList<string> Options => _options;
        public int VoteCount => _votes.Count;

        /// <summary>Records <paramref name="voter"/>'s choice (0-based); false for an option that doesn't exist.</summary>
        public bool Cast(int voter, int option)
        {
            if (option < 0 || option >= _options.Count) return false;
            if (_votes.TryGetValue(voter, out var old) && old.option == option) return true; // same vote again: keep its place
            _votes[voter] = (option, ++_seq);
            return true;
        }

        public void Withdraw(int voter) => _votes.Remove(voter);

        public int[] Tally()
        {
            var counts = new int[_options.Count];
            foreach (var v in _votes.Values) counts[v.option]++;
            return counts;
        }

        /// <summary>The winning option's index.</summary>
        public int Winner(int seed)
        {
            var counts = Tally();
            int top = counts.Max();
            if (top == 0) return (int)((uint)Mix(seed) % (uint)_options.Count);
            var tied = Enumerable.Range(0, counts.Length).Where(i => counts[i] == top).ToList();
            if (tied.Count == 1) return tied[0];
            // The option whose top-th vote came first.
            int best = tied[0];
            long bestSeq = long.MaxValue;
            foreach (var o in tied)
            {
                long reached = _votes.Values.Where(v => v.option == o).Select(v => v.seq).OrderBy(s => s).ElementAt(top - 1);
                if (reached < bestSeq) { bestSeq = reached; best = o; }
            }
            return best;
        }

        private static int Mix(int x)
        {
            unchecked
            {
                uint h = (uint)x;
                h ^= h >> 16; h *= 0x7feb352d; h ^= h >> 15; h *= 0x846ca68b; h ^= h >> 16;
                return (int)h;
            }
        }
    }

    /// <summary>
    /// Splits players into teams with total ratings as even as possible. Team sizes differ by at most one. Greedy by
    /// rating (strongest to the weakest team that still has room), then pairwise swaps while they narrow the gap.
    /// Deterministic: equal ratings are ordered by id.
    /// </summary>
    public static class TeamBalancer
    {
        public static List<List<int>> Split(IReadOnlyDictionary<int, int> ratings, int teams = 2)
        {
            if (teams < 1) throw new ArgumentOutOfRangeException(nameof(teams));
            var result = Enumerable.Range(0, teams).Select(_ => new List<int>()).ToList();
            var order = ratings.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key).Select(kv => kv.Key).ToList();
            int cap = (order.Count + teams - 1) / teams;
            var sums = new long[teams];
            foreach (var id in order)
            {
                int pick = -1;
                for (int t = 0; t < teams; t++)
                    if (result[t].Count < cap && (pick < 0 || sums[t] < sums[pick] || (sums[t] == sums[pick] && result[t].Count < result[pick].Count))) pick = t;
                result[pick].Add(id);
                sums[pick] += ratings[id];
            }
            // Swap pairs between teams while that narrows the spread.
            for (int pass = 0; pass < 50; pass++)
            {
                bool improved = false;
                for (int a = 0; a < teams; a++)
                    for (int b = a + 1; b < teams; b++)
                        for (int i = 0; i < result[a].Count; i++)
                            for (int j = 0; j < result[b].Count; j++)
                            {
                                long before = Spread(sums);
                                int ra = ratings[result[a][i]], rb = ratings[result[b][j]];
                                sums[a] += rb - ra; sums[b] += ra - rb;
                                if (Spread(sums) < before)
                                {
                                    (result[a][i], result[b][j]) = (result[b][j], result[a][i]);
                                    improved = true;
                                }
                                else { sums[a] -= rb - ra; sums[b] -= ra - rb; }
                            }
                if (!improved) break;
            }
            return result;
        }

        private static long Spread(long[] sums) => sums.Max() - sums.Min();

        /// <summary>The gap between the strongest and the weakest team's total rating.</summary>
        public static long Gap(IReadOnlyDictionary<int, int> ratings, IEnumerable<IEnumerable<int>> teams)
        {
            var sums = teams.Select(t => t.Sum(id => (long)ratings[id])).ToArray();
            return sums.Length == 0 ? 0 : Spread(sums);
        }
    }

    /// <summary>
    /// Who plays next when a round has a player cap. Players who arrive while a round runs wait in a queue, in arrival
    /// order; a player who already sat out a round goes ahead of anyone who hasn't (so nobody waits twice while a
    /// newcomer jumps in). Leaving the lobby drops a player from the queue.
    /// </summary>
    public sealed class SpectatorQueue
    {
        private readonly List<(int id, long arrived, int skipped)> _queue = new List<(int, long, int)>();
        private long _clock;

        public int Count => _queue.Count;
        public bool Contains(int id) => _queue.Any(q => q.id == id);

        /// <summary>Adds a player (no-op when already queued).</summary>
        public void Enqueue(int id)
        {
            if (!Contains(id)) _queue.Add((id, ++_clock, 0));
        }

        public void Remove(int id) => _queue.RemoveAll(q => q.id == id);

        /// <summary>The queue in the order players will get in.</summary>
        public List<int> Order() =>
            _queue.OrderByDescending(q => q.skipped).ThenBy(q => q.arrived).Select(q => q.id).ToList();

        /// <summary>1-based place in line, or 0 when not queued.</summary>
        public int PositionOf(int id)
        {
            int i = Order().IndexOf(id);
            return i < 0 ? 0 : i + 1;
        }

        /// <summary>Takes up to <paramref name="slots"/> players off the front; everyone left behind has now skipped one more round.</summary>
        public List<int> Take(int slots)
        {
            var order = Order();
            var taken = order.Take(Math.Max(0, slots)).ToList();
            _queue.RemoveAll(q => taken.Contains(q.id));
            for (int i = 0; i < _queue.Count; i++) _queue[i] = (_queue[i].id, _queue[i].arrived, _queue[i].skipped + 1);
            return taken;
        }
    }
}
