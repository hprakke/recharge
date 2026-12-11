using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>What happened in a round, for the summary: an actor scored a point against a target (a kill, a tag, an
    /// infection), or was taken out themselves.</summary>
    public enum MatchEventKind { Score, Out }

    public readonly struct MatchEvent
    {
        public readonly double Time;
        public readonly MatchEventKind Kind;
        public readonly int Actor;   // who scored (Score) or who went out (Out)
        public readonly int Target;  // who was scored against (Score); -1 when none

        public MatchEvent(double time, MatchEventKind kind, int actor, int target = -1)
        {
            Time = time; Kind = kind; Actor = actor; Target = target;
        }

        public static MatchEvent Scored(double time, int actor, int target) => new MatchEvent(time, MatchEventKind.Score, actor, target);
        public static MatchEvent WentOut(double time, int player) => new MatchEvent(time, MatchEventKind.Out, player);
    }

    public sealed class PlayerLine
    {
        public int Id;
        public int Place;
        public int Scores;
        public int LongestStreak;   // most scores in a row without going out
        public int Points;          // what MVP is decided on
    }

    /// <summary>
    /// The match summary: a line per player, the MVP and the longest streak.
    /// <para>A streak is the scores a player makes without going out in between (being scored against counts as going
    /// out). MVP points: 100 per score, plus a placement bonus (1st 150, 2nd 75, 3rd 25), plus 20 per step of their
    /// longest streak beyond the first. Ties go to the better place, then to the lower id.</para>
    /// </summary>
    public sealed class MatchSummary
    {
        public const int PointsPerScore = 100;
        public const int StreakBonus = 20;
        private static readonly int[] PlaceBonus = { 150, 75, 25 };

        public List<PlayerLine> Lines { get; } = new List<PlayerLine>();
        /// <summary>-1 when nobody played.</summary>
        public int Mvp { get; private set; } = -1;
        /// <summary>The longest streak's holder (-1 when no one scored) and its length.</summary>
        public int StreakHolder { get; private set; } = -1;
        public int LongestStreak { get; private set; }

        public PlayerLine? Line(int id) => Lines.FirstOrDefault(l => l.Id == id);

        public static MatchSummary Build(IReadOnlyDictionary<int, int> placements, IEnumerable<MatchEvent> events)
        {
            var s = new MatchSummary();
            var lines = placements.ToDictionary(kv => kv.Key, kv => new PlayerLine { Id = kv.Key, Place = kv.Value });
            var current = new Dictionary<int, int>();
            PlayerLine Get(int id)
            {
                if (!lines.TryGetValue(id, out var l)) lines[id] = l = new PlayerLine { Id = id, Place = int.MaxValue };
                return l;
            }
            foreach (var e in events.OrderBy(e => e.Time))
            {
                if (e.Kind == MatchEventKind.Score)
                {
                    var l = Get(e.Actor);
                    l.Scores++;
                    current[e.Actor] = (current.TryGetValue(e.Actor, out var c) ? c : 0) + 1;
                    l.LongestStreak = Math.Max(l.LongestStreak, current[e.Actor]);
                    if (e.Target >= 0) { Get(e.Target); current[e.Target] = 0; }
                }
                else
                {
                    Get(e.Actor);
                    current[e.Actor] = 0;
                }
            }
            foreach (var l in lines.Values)
            {
                int bonus = l.Place >= 1 && l.Place <= PlaceBonus.Length ? PlaceBonus[l.Place - 1] : 0;
                l.Points = l.Scores * PointsPerScore + bonus + Math.Max(0, l.LongestStreak - 1) * StreakBonus;
            }
            s.Lines.AddRange(lines.Values.OrderBy(l => l.Place).ThenByDescending(l => l.Points).ThenBy(l => l.Id));
            var mvp = lines.Values.OrderByDescending(l => l.Points).ThenBy(l => l.Place).ThenBy(l => l.Id).FirstOrDefault();
            s.Mvp = mvp?.Id ?? -1;
            var streak = lines.Values.Where(l => l.LongestStreak > 0)
                .OrderByDescending(l => l.LongestStreak).ThenBy(l => l.Place).ThenBy(l => l.Id).FirstOrDefault();
            if (streak != null) { s.StreakHolder = streak.Id; s.LongestStreak = streak.LongestStreak; }
            return s;
        }
    }
}
