using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// One racer's run: checkpoints must be taken in order (0, 1, 2 ..), the last one is the finish. A checkpoint out of
    /// order, or one already taken, is ignored. Times are seconds since the race started.
    /// </summary>
    public sealed class RaceTracker
    {
        public int Checkpoints { get; }
        private readonly List<double> _times = new List<double>();

        public RaceTracker(int checkpoints)
        {
            if (checkpoints < 1) throw new ArgumentOutOfRangeException(nameof(checkpoints));
            Checkpoints = checkpoints;
        }

        /// <summary>The checkpoint to take next; equal to <see cref="Checkpoints"/> once finished.</summary>
        public int Next => _times.Count;
        public bool Finished => _times.Count == Checkpoints;
        public double? Total => Finished ? _times[_times.Count - 1] : (double?)null;
        /// <summary>The time at each checkpoint taken, from the start.</summary>
        public IReadOnlyList<double> Times => _times;

        /// <summary>Takes <paramref name="index"/> at <paramref name="time"/>; false when it isn't the next one.</summary>
        public bool Reach(int index, double time)
        {
            if (Finished || index != Next) return false;
            if (_times.Count > 0 && time < _times[_times.Count - 1]) time = _times[_times.Count - 1];
            _times.Add(Math.Max(0, time));
            return true;
        }

        /// <summary>The split for each checkpoint: the time between it and the one before (the start for the first).</summary>
        public IReadOnlyList<double> Splits() => RaceMath.Splits(_times);
    }

    /// <summary>
    /// A race of several laps over the same gates: checkpoint i is gate i % gates on lap i / gates + 1, so the tracker
    /// and board just see gates × laps checkpoints in order.
    /// </summary>
    public static class RaceLaps
    {
        public static int Total(int gates, int laps) => Math.Max(1, gates) * Math.Max(1, laps);
        public static int Gate(int checkpoint, int gates) => gates < 1 ? 0 : checkpoint % gates;
        /// <summary>1-based lap of a checkpoint (the lap after the last once finished is clamped to the last).</summary>
        public static int Lap(int checkpoint, int gates, int laps) => gates < 1 ? 1 : Math.Min(Math.Max(1, laps), checkpoint / gates + 1);

        /// <summary>"Lap 2/3 · gate 1/4", or "checkpoint 1/4" for a single lap.</summary>
        public static string Label(int checkpoint, int gates, int laps) =>
            laps <= 1 ? "checkpoint " + (Gate(checkpoint, gates) + 1) + "/" + Math.Max(1, gates)
                : "lap " + Lap(checkpoint, gates, laps) + "/" + laps + " · gate " + (Gate(checkpoint, gates) + 1) + "/" + Math.Max(1, gates);
    }

    public static class RaceMath
    {
        public static double[] Splits(IReadOnlyList<double> times)
        {
            var s = new double[times.Count];
            for (int i = 0; i < times.Count; i++) s[i] = times[i] - (i > 0 ? times[i - 1] : 0);
            return s;
        }

        /// <summary>"1:02.35", or "12.35" under a minute; negative deltas get a sign ("-0.40").</summary>
        public static string Format(double seconds, bool signed = false)
        {
            string sign = seconds < 0 ? "-" : signed ? "+" : "";
            seconds = Math.Abs(seconds);
            int mins = (int)(seconds / 60);
            double rest = seconds - mins * 60;
            // Round to hundredths without showing 60.00 seconds.
            int hundredths = (int)Math.Round(rest * 100, MidpointRounding.AwayFromZero);
            if (hundredths >= 6000) { mins++; hundredths -= 6000; }
            string secs = (hundredths / 100).ToString(mins > 0 ? "00" : "0") + "." + (hundredths % 100).ToString("00");
            return sign + (mins > 0 ? mins + ":" + secs : secs);
        }
    }

    /// <summary>
    /// Everyone's race progress, as each racer reports its checkpoints. Standings: finishers first by total time, then
    /// the rest by checkpoints taken (more is better) and the time they took the last one (earlier is better).
    /// </summary>
    public sealed class RaceBoard
    {
        public int Checkpoints { get; }
        private readonly Dictionary<int, List<double>> _progress = new Dictionary<int, List<double>>();

        public RaceBoard(int checkpoints, IEnumerable<int> racers)
        {
            if (checkpoints < 1) throw new ArgumentOutOfRangeException(nameof(checkpoints));
            Checkpoints = checkpoints;
            foreach (var id in racers) _progress[id] = new List<double>();
        }

        public IEnumerable<int> Racers => _progress.Keys;

        /// <summary>Records a racer's checkpoint. Repeats (resent messages) and gaps are ignored.</summary>
        public bool Report(int id, int index, double time)
        {
            if (!_progress.TryGetValue(id, out var list)) _progress[id] = list = new List<double>();
            if (index != list.Count || index >= Checkpoints) return false;
            list.Add(list.Count > 0 ? Math.Max(time, list[list.Count - 1]) : Math.Max(0, time));
            return true;
        }

        public void Remove(int id) => _progress.Remove(id);

        public int Taken(int id) => _progress.TryGetValue(id, out var l) ? l.Count : 0;
        public bool HasFinished(int id) => Taken(id) == Checkpoints;
        public double? Total(int id) => HasFinished(id) ? _progress[id][Checkpoints - 1] : (double?)null;
        public IReadOnlyList<double> Times(int id) => _progress.TryGetValue(id, out var l) ? (IReadOnlyList<double>)l : new double[0];
        public bool AllFinished => _progress.Count > 0 && _progress.Keys.All(HasFinished);

        public List<int> Standings() =>
            _progress.Keys
                .OrderByDescending(id => _progress[id].Count)
                .ThenBy(id => _progress[id].Count > 0 ? _progress[id][_progress[id].Count - 1] : double.MaxValue)
                .ThenBy(id => id)
                .ToList();

        /// <summary>1 = best; racers level on checkpoints and time share a place.</summary>
        public Dictionary<int, int> Placements()
        {
            var order = Standings();
            var places = new Dictionary<int, int>();
            for (int i = 0; i < order.Count; i++)
            {
                bool tied = i > 0 && Taken(order[i]) == Taken(order[i - 1]) && LastTime(order[i]) == LastTime(order[i - 1]);
                places[order[i]] = tied ? places[order[i - 1]] : i + 1;
            }
            return places;
        }

        private double LastTime(int id) => _progress[id].Count > 0 ? _progress[id][_progress[id].Count - 1] : double.MaxValue;

        /// <summary>How far behind the fastest time at that checkpoint a racer took it (0 for the fastest); null if not taken.</summary>
        public double? GapAt(int id, int index)
        {
            if (!_progress.TryGetValue(id, out var l) || index >= l.Count) return null;
            double best = _progress.Values.Where(v => v.Count > index).Min(v => v[index]);
            return l[index] - best;
        }
    }
}
