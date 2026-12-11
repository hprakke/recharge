using System;
using System.Collections.Generic;
using System.Linq;
using Recharge.Core.Json;

namespace Recharge.Net
{
    /// <summary>
    /// Round-trip times to the other players in the lobby. Each client broadcasts a ping carrying its own clock; every
    /// peer echoes it back addressed to the sender, who measures the time it took (through the relay, both ways).
    /// Samples are smoothed; a peer not heard from for <see cref="StaleAfter"/> seconds drops out.
    /// </summary>
    public sealed class PingTracker
    {
        public const double Interval = 2.0;      // seconds between pings
        public const double StaleAfter = 10.0;
        public const double Smoothing = 0.3;     // weight of a new sample
        public const double MaxRttMs = 10000;

        private readonly Dictionary<int, (double ms, double at)> _peers = new Dictionary<int, (double, double)>();
        private double _lastSent = double.NegativeInfinity;

        /// <summary>Whether it's time to send the next ping; marks it sent when it is.</summary>
        public bool Due(double now)
        {
            if (now - _lastSent < Interval) return false;
            _lastSent = now;
            return true;
        }

        /// <summary>An echo came back: <paramref name="sentAt"/> is the clock the ping carried. False for nonsense.</summary>
        public bool Echo(int peer, double sentAt, double now)
        {
            double ms = (now - sentAt) * 1000;
            if (double.IsNaN(ms) || ms < 0 || ms > MaxRttMs) return false;
            _peers[peer] = _peers.TryGetValue(peer, out var old) ? (old.ms + (ms - old.ms) * Smoothing, now) : (ms, now);
            return true;
        }

        public void Forget(int peer) => _peers.Remove(peer);

        /// <summary>Smoothed round trip to a peer in whole ms, or null when unknown or stale.</summary>
        public int? Ms(int peer, double now) =>
            _peers.TryGetValue(peer, out var p) && now - p.at <= StaleAfter ? (int)Math.Round(p.ms) : (int?)null;

        /// <summary>The mean over every fresh peer, or null with none.</summary>
        public int? Average(double now)
        {
            var fresh = _peers.Values.Where(p => now - p.at <= StaleAfter).ToList();
            return fresh.Count == 0 ? (int?)null : (int)Math.Round(fresh.Average(p => p.ms));
        }

        /// <summary>Lobby-panel text for a ping: "42 ms", or "-" when unknown.</summary>
        public static string Label(int? ms) => ms.HasValue ? ms.Value + " ms" : "-";

        /// <summary>Colour for a ping: green under 80 ms, yellow under 160, red above, grey unknown.</summary>
        public static string Color(int? ms) => !ms.HasValue ? "#9aa4ad" : ms.Value < 80 ? "#5bf08f" : ms.Value < 160 ? "#ffd166" : "#ff6b6b";
    }

    /// <summary>Frames per second over a short window, for the corner readout.</summary>
    public sealed class FrameRateMeter
    {
        public const double Window = 0.5;
        private double _acc;
        private int _frames;
        public double Fps { get; private set; }

        public void Frame(double dt)
        {
            if (dt <= 0) return;
            _acc += dt;
            _frames++;
            if (_acc >= Window)
            {
                Fps = _frames / _acc;
                _acc = 0;
                _frames = 0;
            }
        }
    }

    /// <summary>
    /// The speedrun timer: one run per map. Loading a map starts its timer; leaving it (or loading another) ends the run
    /// and records that map's split, keeping the best per map. Times are seconds.
    /// </summary>
    public sealed class SpeedrunSplits
    {
        public sealed class Split
        {
            public string Map = "";
            public double Time;
            public double? PreviousBest;
            public bool IsBest => !PreviousBest.HasValue || Time < PreviousBest.Value;
            public double? Delta => PreviousBest.HasValue ? Time - PreviousBest.Value : (double?)null;
        }

        public const double MinRun = 1.0; // shorter visits (a scene bouncing through) aren't runs
        public const int HistoryCap = 20;

        private readonly Dictionary<string, double> _best = new Dictionary<string, double>(StringComparer.Ordinal);
        private double _start;

        public string? CurrentMap { get; private set; }
        public List<Split> Recent { get; } = new List<Split>();

        public double? Best(string map) => _best.TryGetValue(map, out var b) ? b : (double?)null;

        public double Elapsed(double now) => CurrentMap == null ? 0 : Math.Max(0, now - _start);

        /// <summary>A map loaded: ends the run on the previous map (returned, or null) and starts this one.</summary>
        public Split? Begin(string map, double now)
        {
            if (string.IsNullOrEmpty(map)) throw new ArgumentException("map", nameof(map));
            var done = CurrentMap == map ? null : End(now);
            if (CurrentMap != map) { CurrentMap = map; _start = now; }
            return done;
        }

        /// <summary>The current map's run ends now: the split, or null when no run (or one too short to count).</summary>
        public Split? End(double now)
        {
            if (CurrentMap == null) return null;
            string map = CurrentMap;
            double t = now - _start;
            CurrentMap = null;
            if (t < MinRun) return null;
            var split = new Split { Map = map, Time = t, PreviousBest = Best(map) };
            if (split.IsBest) _best[map] = t;
            Recent.Insert(0, split);
            if (Recent.Count > HistoryCap) Recent.RemoveRange(HistoryCap, Recent.Count - HistoryCap);
            return split;
        }

        /// <summary>Restarts the current map's timer without recording a split.</summary>
        public void Restart(double now) { if (CurrentMap != null) _start = now; }

        public JsonObject ToJson()
        {
            var best = new JsonObject();
            foreach (var kv in _best) best[kv.Key] = JsonNumber.From(kv.Value);
            return new JsonObject { ["best"] = best };
        }

        public static SpeedrunSplits FromJson(JsonObject? o)
        {
            var s = new SpeedrunSplits();
            if (o != null && o.TryGetValue("best", out var b) && b is JsonObject best)
                foreach (var kv in best)
                    if (kv.Value is JsonNumber n && double.TryParse(n.Raw, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var t) && t >= MinRun)
                        s._best[kv.Key] = t;
            return s;
        }
    }

    /// <summary>
    /// The Battle Royale zone: full size for a grace period, then it shrinks steadily to its end size. Sizes are in
    /// player heights. <see cref="Warning"/> gives the HUD's warning text and countdown.
    /// </summary>
    public static class BrZone
    {
        public const double GraceSeconds = 15, ShrinkSeconds = 150;
        public const double StartRadius = 70, EndRadius = 5;
        public const double WarnBefore = 10;     // seconds before the zone starts to close

        /// <param name="speed">the host's zone speed (1 = normal): the shrink takes <see cref="ShrinkSeconds"/> / speed</param>
        public static double Radius(double elapsed, double speed = 1)
        {
            double t = Math.Max(0, Math.Min(1, (elapsed - GraceSeconds) / Shrink(speed)));
            return StartRadius + (EndRadius - StartRadius) * t;
        }

        /// <summary>How long the shrink lasts at this zone speed (a speed of 0 or less counts as normal).</summary>
        public static double Shrink(double speed) => speed > 0 ? ShrinkSeconds / speed : ShrinkSeconds;

        public readonly struct Notice
        {
            public readonly string Text;
            public readonly bool Urgent;
            public Notice(string text, bool urgent) { Text = text; Urgent = urgent; }
            public bool None => string.IsNullOrEmpty(Text);
        }

        /// <param name="outside">the local player is outside the zone</param>
        /// <param name="hp">their health</param>
        /// <param name="dps">the zone's damage per second</param>
        public static Notice Warning(double elapsed, bool outside, double hp, double dps, double speed = 1)
        {
            if (outside && hp > 0 && dps > 0)
                return new Notice("OUTSIDE THE ZONE - " + (int)Math.Ceiling(hp / dps) + "s to live", true);
            double closesIn = GraceSeconds - elapsed;
            if (closesIn > 0 && closesIn <= WarnBefore)
                return new Notice("ZONE CLOSING IN " + (int)Math.Ceiling(closesIn), closesIn <= 3);
            double endsIn = GraceSeconds + Shrink(speed) - elapsed;
            if (endsIn > 0 && endsIn <= WarnBefore)
                return new Notice("FINAL ZONE IN " + (int)Math.Ceiling(endsIn), false);
            return new Notice("", false);
        }

        /// <summary>The always-on top-bar text.</summary>
        public static string Status(double elapsed, bool over, double speed = 1)
        {
            if (over) return "Round over";
            double closesIn = GraceSeconds - elapsed;
            if (closesIn > 0) return "Zone closes in " + (int)Math.Ceiling(closesIn) + "s";
            double endsIn = GraceSeconds + Shrink(speed) - elapsed;
            return endsIn > 0 ? "Zone closing - final in " + (int)Math.Ceiling(endsIn) + "s" : "Final zone";
        }
    }

    /// <summary>
    /// The speedrun timer's comparison against your best on this map: while the run is under your best you are ahead
    /// (green); past it you are behind (red). A finished split compares the same way.
    /// </summary>
    public static class SplitPace
    {
        public const string Ahead = "#5bf08f", Behind = "#ff6b6b", Even = "#ffffffaa";

        /// <summary>Time against the best (negative = ahead), or null with no best yet.</summary>
        public static double? Delta(double time, double? best) => best.HasValue ? time - best.Value : (double?)null;

        public static string Color(double? delta) => !delta.HasValue ? Even : delta.Value < 0 ? Ahead : delta.Value > 0 ? Behind : Even;

        /// <summary>"-3.20" in green, "+1.05" in red, or "" with no best: rich text for the timer.</summary>
        public static string Markup(double? delta) =>
            delta.HasValue ? "<color=" + Color(delta) + ">" + RaceMath.Format(delta.Value, true) + "</color>" : "";

        /// <summary>The share of the best used so far, 0..1 (1 once past it); 0 with no best.</summary>
        public static double Progress(double time, double? best) =>
            best.HasValue && best.Value > 0 ? Math.Max(0, Math.Min(1, time / best.Value)) : 0;
    }

    /// <summary>Practice save/load position: only outside multiplayer (a teleport would desync a race or a chase) and in a world.</summary>
    public static class PracticeRules
    {
        public static bool CanUse(bool inLobby, string? scene) => !inLobby && !string.IsNullOrEmpty(scene) && scene != "MainMenu";
    }
}
