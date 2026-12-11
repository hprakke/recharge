using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// King of the Hill scoring. A hill is a circle; every tick the players standing in it are counted:
    /// <list type="bullet">
    /// <item>exactly one player on the hill is the king and scores the tick's time;</item>
    /// <item>two or more on the hill contest it and nobody scores;</item>
    /// <item>the first to <see cref="Target"/> seconds wins at once; otherwise, when the time limit runs out, the highest
    /// score wins.</item>
    /// </list>
    /// Places go by score, highest first; scores within <see cref="TieWindow"/> share a place. The host runs this and
    /// broadcasts the scores, so every client shows the same numbers.
    /// </summary>
    public sealed class KothRules
    {
        public const double DefaultTarget = 60;
        public const double DefaultTimeLimit = 180;
        public const double TieWindow = 0.25;

        public double Target { get; }
        public double TimeLimit { get; }
        public double Elapsed { get; private set; }
        public bool Over { get; private set; }
        /// <summary>The player holding the hill alone right now, or -1 (empty or contested).</summary>
        public int King { get; private set; } = -1;
        public bool Contested { get; private set; }
        /// <summary>The winner once over: -1 when the top score is shared (or nobody scored).</summary>
        public int Winner { get; private set; } = -1;

        private readonly Dictionary<int, double> _scores = new Dictionary<int, double>();

        public KothRules(IEnumerable<int> players, double target = DefaultTarget, double timeLimit = DefaultTimeLimit)
        {
            if (target <= 0) throw new ArgumentOutOfRangeException(nameof(target));
            if (timeLimit <= 0) throw new ArgumentOutOfRangeException(nameof(timeLimit));
            Target = target;
            TimeLimit = timeLimit;
            foreach (var id in players) _scores[id] = 0;
        }

        public IReadOnlyDictionary<int, double> Scores => _scores;

        public double ScoreOf(int id) => _scores.TryGetValue(id, out var s) ? s : 0;

        public double TimeLeft => Math.Max(0, TimeLimit - Elapsed);

        /// <summary>Advances the round by <paramref name="dt"/> seconds with these players on the hill.</summary>
        public void Tick(double dt, IEnumerable<int> onHill)
        {
            if (Over || dt <= 0) return;
            var on = onHill.Distinct().ToList();
            foreach (var id in on) if (!_scores.ContainsKey(id)) _scores[id] = 0; // a late joiner
            Contested = on.Count > 1;
            King = on.Count == 1 ? on[0] : -1;
            double step = Math.Min(dt, TimeLimit - Elapsed);
            Elapsed += step;
            if (King >= 0)
            {
                _scores[King] += step;
                if (_scores[King] >= Target) { _scores[King] = Target; Finish(King); return; }
            }
            if (Elapsed >= TimeLimit) Finish(Leader());
        }

        /// <summary>The host's scores, applied on a client (which then shows the same board).</summary>
        public void Apply(IReadOnlyDictionary<int, double> scores, double elapsed, int king, bool contested, bool over)
        {
            foreach (var kv in scores) _scores[kv.Key] = Math.Max(0, Math.Min(Target, kv.Value));
            Elapsed = Math.Max(0, Math.Min(TimeLimit, elapsed));
            King = king;
            Contested = contested;
            if (over && !Over) Finish(Leader());
        }

        private int Leader()
        {
            if (_scores.Count == 0) return -1;
            var ordered = _scores.OrderByDescending(kv => kv.Value).ToList();
            if (ordered[0].Value <= 0) return -1;
            if (ordered.Count > 1 && ordered[0].Value - ordered[1].Value < TieWindow) return -1;
            return ordered[0].Key;
        }

        private void Finish(int winner)
        {
            Over = true;
            Winner = winner;
            King = -1;
        }

        /// <summary>1 = best. Equal scores (within <see cref="TieWindow"/>) share a place.</summary>
        public Dictionary<int, int> Placements()
        {
            var places = new Dictionary<int, int>();
            var ordered = _scores.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key).ToList();
            for (int i = 0; i < ordered.Count; i++)
            {
                bool tied = i > 0 && ordered[i - 1].Value - ordered[i].Value < TieWindow;
                places[ordered[i].Key] = tied ? places[ordered[i - 1].Key] : i + 1;
            }
            return places;
        }

        /// <summary>Whether a point lies on a circular hill.</summary>
        public static bool OnHill(double x, double y, double hillX, double hillY, double radius)
        {
            double dx = x - hillX, dy = y - hillY;
            return dx * dx + dy * dy <= radius * radius;
        }
    }
}
