using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Recharge.Net
{
    /// <summary>
    /// The Recharge in-game keys (M8), read from a small text file when the game loads: one <c>action = Key</c> per line,
    /// <c>#</c> comments, key names as the Unity Input System spells them (B, Tab, F4, LeftAlt, Digit1 ...), <c>none</c> to
    /// unbind. Lines <c>phrase1</c> .. <c>phrase8</c> set the quick-chat phrases (M4).
    /// <para>Clashes are resolved here: the keys the file sets are applied first (in the order of <see cref="Actions"/>);
    /// a later action asking for a key already taken keeps its default if that is free, else is left unbound. Actions the
    /// file doesn't mention then get their defaults, unless that key is taken, in which case they are unbound too. Every
    /// fix-up is listed in <see cref="Problems"/>, so the game can say what it did.</para>
    /// </summary>
    public sealed class KeyBindings
    {
        public sealed class Action
        {
            public string Name { get; }
            public string Default { get; }
            public string Help { get; }
            public Action(string name, string def, string help) { Name = name; Default = def; Help = help; }
        }

        public const string None = "None";
        public const int PhraseCount = 8;

        /// <summary>Every rebindable action, with the keys DOTnet used before this file existed as defaults.</summary>
        public static readonly IReadOnlyList<Action> Actions = new[]
        {
            new Action("emote", "B", "hold: emote wheel (multiplayer)"),
            new Action("playerList", "Tab", "hold: player list (multiplayer)"),
            new Action("spectate", "V", "spectator camera, Shift for back (multiplayer)"),
            new Action("readyYes", "Y", "ready check: ready"),
            new Action("readyNo", "N", "ready check: not ready"),
            new Action("lobbyPanel", "F4", "in the pause menu: lobby panel"),
            new Action("ranks", "F6", "ranks panel"),
            new Action("practiceSave", "F5", "practice: save position (single player only)"),
            new Action("practiceLoad", "F9", "practice: load position (single player only)"),
            new Action("speedrunTimer", "F7", "speedrun timer, Ctrl to restart"),
            new Action("fpsReadout", "F8", "FPS / ping readout"),
            new Action("nameTags", "F1", "name tags: fade with distance / always / hidden"),
            new Action("pbTable", "F2", "course personal bests table"),
            new Action("inputDisplay", "F3", "input display"),
            new Action("quickChat", "LeftAlt", "hold + 1-8: quick chat phrase (multiplayer)"),
        };

        public static readonly IReadOnlyList<string> DefaultPhrases = new[]
        {
            "Good game!", "Nice!", "Follow me!", "Wait for me!", "Ready!", "One more?", "Oops!", "Thanks!",
        };

        public const int MaxPhraseLength = 80;

        private readonly Dictionary<string, string> _keys = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly string[] _phrases = DefaultPhrases.ToArray();

        public List<string> Problems { get; } = new List<string>();
        public IReadOnlyList<string> Phrases => _phrases;

        /// <summary>The key bound to <paramref name="action"/>, or <see cref="None"/>.</summary>
        public string KeyOf(string action) => _keys.TryGetValue(action, out var k) ? k : None;
        public bool IsBound(string action) => KeyOf(action) != None;

        public static KeyBindings Defaults() => Parse(null, k => k);

        /// <param name="text">the file's text; null or empty gives the defaults</param>
        /// <param name="normalize">the canonical spelling of a key name, or null when it isn't a key</param>
        public static KeyBindings Parse(string? text, Func<string, string?> normalize)
        {
            var b = new KeyBindings();
            var asked = new Dictionary<string, string>(StringComparer.Ordinal);
            var byLower = Actions.ToDictionary(a => a.Name.ToLowerInvariant(), a => a.Name);
            int lineNo = 0;
            foreach (var raw in (text ?? "").Split('\n'))
            {
                lineNo++;
                var line = raw.Trim();
                if (line.Length == 0 || line[0] == '#') continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) { b.Problems.Add("line " + lineNo + ": expected name = key"); continue; }
                var name = line.Substring(0, eq).Trim();
                var value = line.Substring(eq + 1).Trim();
                var lower = name.ToLowerInvariant();
                if (lower.StartsWith("phrase", StringComparison.Ordinal)
                    && int.TryParse(lower.Substring(6), NumberStyles.None, CultureInfo.InvariantCulture, out var n))
                {
                    if (n < 1 || n > PhraseCount) { b.Problems.Add("line " + lineNo + ": phrases go from 1 to " + PhraseCount); continue; }
                    if (value.Length > MaxPhraseLength) value = value.Substring(0, MaxPhraseLength);
                    if (value.Length > 0) b._phrases[n - 1] = value;
                    continue;
                }
                if (!byLower.TryGetValue(lower, out var action)) { b.Problems.Add("line " + lineNo + ": unknown action '" + name + "'"); continue; }
                int hash = value.IndexOf('#'); // a key line may end in a comment (phrases may not: they can hold '#')
                if (hash >= 0) value = value.Substring(0, hash).Trim();
                if (value.Equals("none", StringComparison.OrdinalIgnoreCase) || value.Length == 0) { asked[action] = None; continue; }
                var key = normalize(value);
                if (key == null) { b.Problems.Add(action + ": unknown key '" + value + "', using " + Find(action).Default); continue; }
                asked[action] = key;
            }

            var taken = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); // key -> action
            foreach (var a in Actions)
            {
                if (!asked.TryGetValue(a.Name, out var key)) continue;
                if (key == None) { b._keys[a.Name] = None; continue; }
                if (taken.TryGetValue(key, out var owner))
                {
                    var fallback = normalize(a.Default) ?? a.Default;
                    bool free = !taken.ContainsKey(fallback) && !asked.Values.Contains(fallback, StringComparer.OrdinalIgnoreCase);
                    b.Problems.Add(a.Name + ": " + key + " is already " + owner + "'s, " + (free ? "using " + fallback : "left unbound"));
                    key = free ? fallback : None;
                }
                b._keys[a.Name] = key;
                if (key != None) taken[key] = a.Name;
            }
            foreach (var a in Actions)
            {
                if (b._keys.ContainsKey(a.Name)) continue;
                var key = normalize(a.Default) ?? a.Default;
                if (taken.TryGetValue(key, out var owner))
                {
                    b.Problems.Add(a.Name + ": its key " + key + " is now " + owner + "'s, left unbound");
                    key = None;
                }
                b._keys[a.Name] = key;
                if (key != None) taken[key] = a.Name;
            }
            return b;
        }

        private static Action Find(string name) => Actions.First(a => a.Name == name);

        /// <summary>The actions whose key the game (or another feature, like the chat key) also uses.</summary>
        public List<(string action, string key)> ClashesWith(IEnumerable<string> otherKeys)
        {
            var set = new HashSet<string>(otherKeys.Where(k => !string.IsNullOrEmpty(k)), StringComparer.OrdinalIgnoreCase);
            return Actions.Where(a => IsBound(a.Name) && set.Contains(KeyOf(a.Name))).Select(a => (a.Name, KeyOf(a.Name))).ToList();
        }

        /// <summary>The file as written when there is none yet: every action with its default, and the phrases.</summary>
        public static string DefaultFile()
        {
            var sb = new StringBuilder();
            sb.Append("# Recharge in-game keys. One \"action = Key\" per line; read when the game starts.\n");
            sb.Append("# Key names as Unity's Input System spells them: A-Z, Digit0-Digit9, F1-F12, Tab, Space, LeftAlt, RightCtrl ...\n");
            sb.Append("# \"none\" unbinds an action. If two actions ask for one key, the later one falls back to its default (or none).\n\n");
            foreach (var a in Actions) sb.Append(a.Name).Append(" = ").Append(a.Default).Append("    # ").Append(a.Help).Append('\n');
            sb.Append("\n# Quick chat phrases: hold the quickChat key and press 1-").Append(PhraseCount).Append(".\n");
            for (int i = 0; i < PhraseCount; i++) sb.Append("phrase").Append(i + 1).Append(" = ").Append(DefaultPhrases[i]).Append('\n');
            return sb.ToString();
        }
    }

    /// <summary>Quick chat (M4): a phrase per number key, rate limited so holding the modifier can't flood the chat.</summary>
    public sealed class QuickChat
    {
        public const double Cooldown = 1.5;
        public const int Burst = 3;          // at most this many ...
        public const double BurstWindow = 10; // ... in this many seconds
        private readonly List<double> _sent = new List<double>();

        public IReadOnlyList<string> Phrases { get; }

        public QuickChat(IReadOnlyList<string> phrases) { Phrases = phrases; }

        /// <summary>The phrase for number key <paramref name="index"/> (0-based) if it may be sent now (and records it), else null.</summary>
        public string? Send(int index, double now)
        {
            if (index < 0 || index >= Phrases.Count || string.IsNullOrWhiteSpace(Phrases[index])) return null;
            if (!CanSend(now)) return null;
            _sent.Add(now);
            return Phrases[index];
        }

        public bool CanSend(double now)
        {
            _sent.RemoveAll(t => now - t >= BurstWindow);
            if (_sent.Count >= Burst) return false;
            return _sent.Count == 0 || now - _sent[_sent.Count - 1] >= Cooldown;
        }

        /// <summary>The hint shown while the modifier is held: "1 Good game!  2 Nice! ..".</summary>
        public string Hint() => string.Join("   ", Phrases.Select((p, i) => (i + 1) + " " + p));
    }

    /// <summary>Name tags over other players (M3): fade out with distance, always shown, or hidden.</summary>
    public enum NameTagMode { Fade, Always, Hidden }

    public static class NameTags
    {
        /// <summary>In player heights: full strength up to <see cref="Near"/>, gone past <see cref="Far"/>.</summary>
        public const double Near = 10, Far = 30;
        public const double MinAlpha = 0.0;

        public static NameTagMode Next(NameTagMode m) => m == NameTagMode.Fade ? NameTagMode.Always : m == NameTagMode.Always ? NameTagMode.Hidden : NameTagMode.Fade;

        public static string Label(NameTagMode m) => m == NameTagMode.Fade ? "Name tags fade with distance" : m == NameTagMode.Always ? "Name tags always shown" : "Name tags hidden";

        /// <summary>0..1: how strongly to draw a name <paramref name="distance"/> world units away.</summary>
        public static double Alpha(NameTagMode mode, double distance, double playerHeight)
        {
            if (mode == NameTagMode.Hidden) return 0;
            if (mode == NameTagMode.Always || double.IsNaN(distance)) return 1;
            double h = playerHeight > 0 ? playerHeight : 1;
            double d = Math.Abs(distance) / h;
            if (d <= Near) return 1;
            if (d >= Far) return MinAlpha;
            double t = (d - Near) / (Far - Near);
            return 1 - t * t * (3 - 2 * t) * (1 - MinAlpha); // smoothstep down
        }
    }

    /// <summary>One course as the game reports it, for the personal bests table (M2).</summary>
    public readonly struct CourseTime
    {
        public readonly int Area, Number;
        public readonly double Best;      // the game's best; 0 or less (or absurd) when never finished
        public readonly bool Running;
        public readonly double Current;   // the run in progress, when Running

        public CourseTime(int area, int number, double best, bool running = false, double current = 0)
        {
            Area = area; Number = number; Best = best; Running = running; Current = current;
        }
    }

    public static class CoursePbTable
    {
        public const double NoTime = 1e7; // seconds; anything this large (or 0 / negative / NaN) means "never finished"
        public const int MaxRows = 18;

        public static double? BestOf(double best) => double.IsNaN(best) || double.IsInfinity(best) || best <= 0 || best >= NoTime ? (double?)null : best;

        /// <summary>The table's text: a row per course (sorted by area then number, duplicates merged keeping the best),
        /// the running course marked with its clock and pace, and the sum of bests over finished courses.</summary>
        public static string Render(IEnumerable<CourseTime> courses)
        {
            var merged = new Dictionary<(int, int), CourseTime>();
            foreach (var c in courses)
            {
                var key = (c.Area, c.Number);
                if (!merged.TryGetValue(key, out var have)) { merged[key] = c; continue; }
                double? a = BestOf(have.Best), b = BestOf(c.Best);
                double best = a.HasValue && b.HasValue ? Math.Min(a.Value, b.Value) : a ?? b ?? 0;
                bool running = have.Running || c.Running;
                merged[key] = new CourseTime(c.Area, c.Number, best, running, have.Running ? have.Current : c.Current);
            }
            var rows = merged.Values.OrderBy(c => c.Area).ThenBy(c => c.Number).ToList();
            var sb = new StringBuilder("<color=#ffd166>PERSONAL BESTS</color>");
            if (rows.Count == 0) return sb.Append("\n<size=80%><color=#ffffffaa>No courses here</color></size>").ToString();
            bool areas = rows.Select(r => r.Area).Distinct().Count() > 1;
            double sum = 0;
            int done = 0;
            foreach (var r in rows.Take(MaxRows))
            {
                var best = BestOf(r.Best);
                if (best.HasValue) { sum += best.Value; done++; }
                string label = (areas ? "Area " + r.Area + " · " : "") + "Course " + r.Number;
                sb.Append('\n');
                if (r.Running) sb.Append("<color=#ffd166>> ");
                sb.Append(label).Append("<pos=62%>").Append(best.HasValue ? RaceMath.Format(best.Value) : "<color=#ffffff66>-</color>");
                if (r.Running)
                {
                    sb.Append("</color>");
                    var pace = SplitPace.Delta(r.Current, best);
                    sb.Append("  <size=80%><color=").Append(SplitPace.Color(pace)).Append('>').Append(RaceMath.Format(r.Current)).Append("</color></size>");
                }
            }
            if (rows.Count > MaxRows) sb.Append("\n<size=80%><color=#ffffff88>+").Append(rows.Count - MaxRows).Append(" more</color></size>");
            sb.Append("\n<size=80%><color=#ffffffaa>Sum of bests (").Append(done).Append('/').Append(rows.Count).Append(")<pos=62%>")
                .Append(done > 0 ? RaceMath.Format(sum) : "-").Append("</color></size>");
            return sb.ToString();
        }
    }

    /// <summary>What the input display (M7) shows: the movement directions and the action buttons held this frame.</summary>
    public readonly struct InputState
    {
        public readonly bool Up, Down, Left, Right, Jump, Dash, Reset;
        public InputState(bool up, bool down, bool left, bool right, bool jump, bool dash, bool reset)
        {
            Up = up; Down = down; Left = left; Right = right; Jump = jump; Dash = dash; Reset = reset;
        }

        /// <summary>From a move stick / WASD vector: a direction counts past <paramref name="dead"/>.</summary>
        public static InputState From(double moveX, double moveY, bool jump, bool dash, bool reset, double dead = 0.35) =>
            new InputState(moveY > dead, moveY < -dead, moveX < -dead, moveX > dead, jump, dash, reset);

        public bool Any => Up || Down || Left || Right || Jump || Dash || Reset;
    }

    public static class InputDisplay
    {
        public const string On = "#ffd166", Off = "#ffffff40";

        private static string Cap(string text, bool on) => "<color=" + (on ? On : Off) + ">" + text + "</color>";

        /// <summary>Three lines: the up arrow; left, down, right; then the jump / dash / reset buttons.</summary>
        public static string Render(InputState s) =>
            "    " + Cap("[^]", s.Up) + "\n"
            + Cap("[<]", s.Left) + " " + Cap("[v]", s.Down) + " " + Cap("[>]", s.Right) + "\n"
            + "<size=70%>" + Cap("JUMP", s.Jump) + "  " + Cap("DASH", s.Dash) + "  " + Cap("RESET", s.Reset) + "</size>";

        /// <summary>Counts presses (a button going down) per second over the last second, for the corner of the display.</summary>
        public sealed class PressRate
        {
            private readonly Queue<double> _presses = new Queue<double>();
            private InputState _last;

            public void Frame(InputState s, double now)
            {
                int downs = (s.Up && !_last.Up ? 1 : 0) + (s.Down && !_last.Down ? 1 : 0) + (s.Left && !_last.Left ? 1 : 0)
                    + (s.Right && !_last.Right ? 1 : 0) + (s.Jump && !_last.Jump ? 1 : 0) + (s.Dash && !_last.Dash ? 1 : 0)
                    + (s.Reset && !_last.Reset ? 1 : 0);
                for (int i = 0; i < downs; i++) _presses.Enqueue(now);
                _last = s;
                while (_presses.Count > 0 && now - _presses.Peek() > 1.0) _presses.Dequeue();
            }

            public int PerSecond => _presses.Count;
        }
    }

    /// <summary>A round's MVP (M6): who, for what, and the number that earned it.</summary>
    public sealed class MvpPick
    {
        public int Id { get; }
        public string Award { get; }
        public string Stat { get; }
        public MvpPick(int id, string award, string stat) { Id = id; Award = award; Stat = stat; }

        /// <summary>"MVP · Most tags: Ana (7 tags)".</summary>
        public string Line(string name) => "MVP · " + Award + ": " + name + " (" + Stat + ")";
    }

    /// <summary>The MVP rule per mode (M6). Ties go to the better place, then the lower id; nobody when no one scored.</summary>
    public static class RoundMvp
    {
        public static MvpPick? MostCount(IReadOnlyDictionary<int, int> counts, string award, string one, string many,
            IReadOnlyDictionary<int, int>? places = null)
        {
            var best = counts.Where(kv => kv.Value > 0)
                .OrderByDescending(kv => kv.Value)
                .ThenBy(kv => places != null && places.TryGetValue(kv.Key, out var p) ? p : int.MaxValue)
                .ThenBy(kv => kv.Key)
                .Select(kv => (KeyValuePair<int, int>?)kv).FirstOrDefault();
            if (best == null) return null;
            int n = best.Value.Value;
            return new MvpPick(best.Value.Key, award, n + " " + (n == 1 ? one : many));
        }

        /// <summary>Tag: most tags (passing "it" on).</summary>
        public static MvpPick? Tag(IReadOnlyDictionary<int, int> tags, IReadOnlyDictionary<int, int>? places = null) =>
            MostCount(tags, "Most tags", "tag", "tags", places);

        public static MvpPick? Infection(IReadOnlyDictionary<int, int> infections, IReadOnlyDictionary<int, int>? places = null) =>
            MostCount(infections, "Most infections", "infection", "infections", places);

        public static MvpPick? HideAndSeek(IReadOnlyDictionary<int, int> catches, IReadOnlyDictionary<int, int>? places = null) =>
            MostCount(catches, "Most catches", "catch", "catches", places);

        public static MvpPick? BattleRoyale(IReadOnlyDictionary<int, int> kills, IReadOnlyDictionary<int, int>? places = null) =>
            MostCount(kills, "Most eliminations", "elimination", "eliminations", places);

        /// <summary>King of the Hill: the longest time on the hill (at least a second).</summary>
        public static MvpPick? Hill(IReadOnlyDictionary<int, double> seconds)
        {
            var best = seconds.Where(kv => kv.Value >= 1).OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key)
                .Select(kv => (KeyValuePair<int, double>?)kv).FirstOrDefault();
            return best == null ? null : new MvpPick(best.Value.Key, "Longest on the hill", RaceMath.Format(best.Value.Value) + "s");
        }

        /// <summary>A racer's completed lap times from their checkpoint times (gates × laps checkpoints, in order).</summary>
        public static List<double> LapTimes(IReadOnlyList<double> checkpointTimes, int gates, int laps)
        {
            var result = new List<double>();
            if (gates < 1) return result;
            double start = 0;
            for (int lap = 1; lap <= Math.Max(1, laps); lap++)
            {
                int end = lap * gates - 1;
                if (end >= checkpointTimes.Count) break;
                result.Add(checkpointTimes[end] - start);
                start = checkpointTimes[end];
            }
            return result;
        }

        /// <summary>Race: the fastest completed lap (the whole run for a one-lap race).</summary>
        public static MvpPick? FastestLap(IReadOnlyDictionary<int, IReadOnlyList<double>> times, int gates, int laps)
        {
            int bestId = -1, bestLap = 0;
            double best = double.MaxValue;
            foreach (var kv in times.OrderBy(kv => kv.Key))
            {
                var lapTimes = LapTimes(kv.Value, gates, laps);
                for (int i = 0; i < lapTimes.Count; i++)
                    if (lapTimes[i] < best) { best = lapTimes[i]; bestId = kv.Key; bestLap = i + 1; }
            }
            if (bestId < 0) return null;
            return new MvpPick(bestId, laps > 1 ? "Fastest lap" : "Fastest run", RaceMath.Format(best) + (laps > 1 ? ", lap " + bestLap : ""));
        }
    }
}
