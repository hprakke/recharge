using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// The round's event feed (Battle Royale kills, Infection catches, who took the King of the Hill hill): the newest
    /// first, at most <see cref="Cap"/> lines, each shown for <see cref="Lifetime"/> seconds. Text is built by the
    /// helpers below from names the caller has already made rich-text safe.
    /// </summary>
    public sealed class EventFeed
    {
        public const int Cap = 5;
        public const double Lifetime = 6;

        private readonly List<(string text, double until)> _lines = new List<(string, double)>();

        public void Add(string text, double now)
        {
            if (string.IsNullOrEmpty(text)) return;
            _lines.Insert(0, (text, now + Lifetime));
            if (_lines.Count > Cap) _lines.RemoveRange(Cap, _lines.Count - Cap);
        }

        /// <summary>The lines still showing, newest first.</summary>
        public IReadOnlyList<string> Visible(double now) => _lines.Where(l => l.until > now).Select(l => l.text).ToList();

        public void Clear() => _lines.Clear();

        public static string Kill(string killer, string victim) => killer + " <color=#ff6b6b>×</color> " + victim;
        public static string Zone(string victim) => victim + " <color=#c77dff>fell to the zone</color>";
        public static string Left(string who) => who + " <color=#ffffff88>left</color>";
        public static string Infected(string by, string target) => by + " <color=#7dff7d>infected</color> " + target;
        public static string TookHill(string king) => king + " <color=#ffd166>took the hill</color>";
        public static string Contested() => "<color=#ff6b6b>The hill is contested</color>";
        public static string HillFree(string lost) => lost + " <color=#ffffff88>lost the hill</color>";
    }

    /// <summary>
    /// Turns King of the Hill's board, as it updates, into feed events. Every client sees the host's king and contested
    /// flag; this reports only the changes: a new king, the hill becoming contested, a king leaving an empty hill.
    /// </summary>
    public sealed class HillWatcher
    {
        public enum Change { None, Took, Contested, Lost }

        private int _king = -1;
        private bool _contested;

        /// <summary>The board now: what changed since the last call, and who (the new king, or the one who lost it).</summary>
        public (Change change, int who) Update(int king, bool contested)
        {
            int was = _king;
            bool wasContested = _contested;
            _king = king;
            _contested = contested;
            if (contested) return wasContested ? (Change.None, -1) : (Change.Contested, -1);
            if (king >= 0 && king != was) return (Change.Took, king);
            if (king < 0 && was >= 0) return (Change.Lost, was);
            return (Change.None, -1);
        }
    }

    /// <summary>
    /// The host's round settings, sent with each round start: the round time (chase modes' seek phase and King of the
    /// Hill's limit), Battle Royale's zone speed, the King of the Hill target and the race's laps. Set in chat with
    /// <c>/set &lt;name&gt; &lt;value&gt;</c>; every value is clamped to a sane range.
    /// </summary>
    public sealed class RoundSettings
    {
        public const double MinRoundTime = 30, MaxRoundTime = 900, DefaultRoundTime = 120;
        public const double MinZoneSpeed = 0.25, MaxZoneSpeed = 4, DefaultZoneSpeed = 1;
        public const double MinKothTarget = 10, MaxKothTarget = 600;
        public const int MinLaps = 1, MaxLaps = 10;

        /// <summary>Seconds; the chase modes' seek phase and King of the Hill's time limit.</summary>
        public double RoundTime = DefaultRoundTime;
        public double ZoneSpeed = DefaultZoneSpeed;
        public double KothTarget = KothRules.DefaultTarget;
        public int Laps = MinLaps;
        /// <summary>Start runs a ready check first.</summary>
        public bool ReadyCheck;

        public static readonly IReadOnlyList<string> Names = new[] { "time", "zone", "target", "laps", "check" };

        /// <summary>KotH's time limit: the round time, but never shorter than the target (it could not be reached).</summary>
        public double KothTimeLimit => Math.Max(RoundTime, KothTarget);

        /// <summary>
        /// Applies "<paramref name="name"/> <paramref name="value"/>" from chat. Returns the confirmation text, or null with
        /// <paramref name="error"/> set. Times take "90", "90s" or "1:30".
        /// </summary>
        public string? TrySet(string name, string value, out string error)
        {
            error = "";
            switch ((name ?? "").Trim().ToLowerInvariant())
            {
                case "time":
                case "round":
                    if (!TryParseSeconds(value, out var t)) { error = "time takes seconds or m:ss, e.g. /set time 3:00"; return null; }
                    RoundTime = Clamp(t, MinRoundTime, MaxRoundTime);
                    return "Round time " + FormatTime(RoundTime);
                case "zone":
                case "speed":
                    if (!TryParseNumber((value ?? "").TrimEnd('x', 'X'), out var z) || z <= 0) { error = "zone takes a speed, e.g. /set zone 1.5"; return null; }
                    ZoneSpeed = Clamp(z, MinZoneSpeed, MaxZoneSpeed);
                    return "Zone speed " + ZoneSpeed.ToString("0.##", CultureInfo.InvariantCulture) + "x";
                case "target":
                case "koth":
                    if (!TryParseSeconds(value, out var k)) { error = "target takes seconds, e.g. /set target 90"; return null; }
                    KothTarget = Clamp(k, MinKothTarget, MaxKothTarget);
                    return "Hill target " + FormatTime(KothTarget);
                case "laps":
                case "lap":
                    if (!int.TryParse((value ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var l)) { error = "laps takes a whole number, e.g. /set laps 3"; return null; }
                    Laps = Math.Max(MinLaps, Math.Min(MaxLaps, l));
                    return "Race laps " + Laps;
                case "check":
                case "readycheck":
                    var v = (value ?? "").Trim().ToLowerInvariant();
                    if (v == "on" || v == "1" || v == "yes" || v == "true") ReadyCheck = true;
                    else if (v == "off" || v == "0" || v == "no" || v == "false") ReadyCheck = false;
                    else { error = "check takes on or off"; return null; }
                    return "Ready check before rounds " + (ReadyCheck ? "on" : "off");
                default:
                    error = "unknown setting; try " + string.Join(", ", Names);
                    return null;
            }
        }

        /// <summary>The /settings line.</summary>
        public string Describe() =>
            "time " + FormatTime(RoundTime) + " · zone " + ZoneSpeed.ToString("0.##", CultureInfo.InvariantCulture) + "x · target "
            + FormatTime(KothTarget) + " · laps " + Laps + " · check " + (ReadyCheck ? "on" : "off");

        /// <summary>A copy with every value clamped, for values that came over the wire.</summary>
        public static RoundSettings From(double roundTime, double zoneSpeed, double kothTarget, int laps) => new RoundSettings
        {
            RoundTime = double.IsNaN(roundTime) ? DefaultRoundTime : Clamp(roundTime, MinRoundTime, MaxRoundTime),
            ZoneSpeed = double.IsNaN(zoneSpeed) || zoneSpeed <= 0 ? DefaultZoneSpeed : Clamp(zoneSpeed, MinZoneSpeed, MaxZoneSpeed),
            KothTarget = double.IsNaN(kothTarget) ? KothRules.DefaultTarget : Clamp(kothTarget, MinKothTarget, MaxKothTarget),
            Laps = Math.Max(MinLaps, Math.Min(MaxLaps, laps)),
        };

        public static string FormatTime(double seconds)
        {
            int s = (int)Math.Round(seconds);
            return s >= 60 ? s / 60 + ":" + (s % 60).ToString("00", CultureInfo.InvariantCulture) : s + "s";
        }

        public static bool TryParseSeconds(string? text, out double seconds)
        {
            seconds = 0;
            var t = (text ?? "").Trim().TrimEnd('s', 'S');
            int colon = t.IndexOf(':');
            if (colon > 0)
            {
                if (!int.TryParse(t.Substring(0, colon), NumberStyles.Integer, CultureInfo.InvariantCulture, out var m)
                    || !int.TryParse(t.Substring(colon + 1), NumberStyles.Integer, CultureInfo.InvariantCulture, out var s)
                    || m < 0 || s < 0 || s >= 60) return false;
                seconds = m * 60 + s;
                return true;
            }
            return TryParseNumber(t, out seconds) && seconds > 0;
        }

        private static bool TryParseNumber(string text, out double v) =>
            double.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out v) && !double.IsNaN(v) && !double.IsInfinity(v);

        private static double Clamp(double v, double lo, double hi) => Math.Max(lo, Math.Min(hi, v));
    }

    /// <summary>
    /// The spectator camera's target: cycles through the players still in play, then back to yourself (off). A target who
    /// leaves or is knocked out moves the camera on to the next one in the same direction.
    /// </summary>
    public sealed class SpectateCycle
    {
        /// <summary>The player being watched, or -1 for none (the camera follows you).</summary>
        public int Target { get; private set; } = -1;

        /// <summary>Who may use it: anyone outside a round, and in a round those not (or no longer) playing it.</summary>
        public static bool Allowed(bool roundActive, bool localPlaying) => !roundActive || !localPlaying;

        /// <summary>Steps to the next (or previous) live player by id order; past the end returns to none.</summary>
        public int Step(IEnumerable<int> live, bool forward = true)
        {
            var ids = live.Distinct().OrderBy(i => i).ToList();
            if (ids.Count == 0) return Target = -1;
            if (Target < 0) return Target = forward ? ids[0] : ids[ids.Count - 1];
            if (forward)
            {
                var next = ids.Where(i => i > Target).ToList();
                return Target = next.Count > 0 ? next[0] : -1;
            }
            var prev = ids.Where(i => i < Target).ToList();
            return Target = prev.Count > 0 ? prev[prev.Count - 1] : -1;
        }

        /// <summary>The live set changed: a target no longer in it moves on to the next one (or none).</summary>
        public int Refresh(IEnumerable<int> live)
        {
            if (Target < 0) return -1;
            var ids = live.Distinct().OrderBy(i => i).ToList();
            if (ids.Contains(Target)) return Target;
            var next = ids.Where(i => i > Target).ToList();
            return Target = next.Count > 0 ? next[0] : ids.Count > 0 ? ids[0] : -1;
        }

        public void Stop() => Target = -1;
    }

    /// <summary>
    /// A ready check before a round: the host asks everyone in the lobby; each answers ready or not. It passes once all
    /// are ready, fails on the first "not ready", and times out after its time with whoever hadn't answered.
    /// </summary>
    public sealed class ReadyCheck
    {
        public enum State { Pending, Passed, Declined, TimedOut }

        public const double DefaultSeconds = 15;

        private readonly Dictionary<int, bool?> _answers;
        public int Id { get; }
        public double Deadline { get; }
        public State Result { get; private set; } = State.Pending;

        public ReadyCheck(int id, IEnumerable<int> players, double now, double seconds = DefaultSeconds)
        {
            Id = id;
            _answers = players.Distinct().ToDictionary(p => p, p => (bool?)null);
            if (_answers.Count == 0) throw new ArgumentException("a ready check needs players", nameof(players));
            Deadline = now + Math.Max(1, seconds);
        }

        public IReadOnlyCollection<int> Players => _answers.Keys;
        public bool? AnswerOf(int id) => _answers.TryGetValue(id, out var a) ? a : null;
        public IEnumerable<int> Waiting => _answers.Where(kv => kv.Value == null).Select(kv => kv.Key).OrderBy(i => i);
        public IEnumerable<int> Declined => _answers.Where(kv => kv.Value == false).Select(kv => kv.Key).OrderBy(i => i);
        public int ReadyCount => _answers.Values.Count(a => a == true);

        /// <summary>Records an answer; false when the check is over or the player isn't in it.</summary>
        public bool Answer(int id, bool ready)
        {
            if (Result != State.Pending || !_answers.ContainsKey(id)) return false;
            _answers[id] = ready;
            if (!ready) Result = State.Declined;
            else if (_answers.Values.All(a => a == true)) Result = State.Passed;
            return true;
        }

        /// <summary>A player left: they no longer hold the check up.</summary>
        public void Leave(int id)
        {
            if (Result != State.Pending || !_answers.Remove(id)) return;
            if (_answers.Count > 0 && _answers.Values.All(a => a == true)) Result = State.Passed;
        }

        public State Tick(double now)
        {
            if (Result == State.Pending && now >= Deadline) Result = State.TimedOut;
            return Result;
        }

        public double SecondsLeft(double now) => Math.Max(0, Deadline - now);
    }
}
