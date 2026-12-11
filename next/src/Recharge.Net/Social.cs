using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// The emote wheel's emotes and its pick rule. Holding the wheel key shows <see cref="All"/> in a circle, the first at
    /// the top and the rest clockwise; the pointer's direction from the centre picks one (inside the dead zone: none).
    /// The pick is sent as a game message carrying its index, so every client shows the same text.
    /// </summary>
    public static class Emotes
    {
        /// <summary>ASCII only: the in-game font has no emoji.</summary>
        public static readonly IReadOnlyList<string> All = new[] { "Hi!", "GG", "Nice!", "LOL", "Oops", "Follow me", "Wait!", "?" };

        public const double Cooldown = 1.5;   // seconds between two emotes from one player
        public const double ShowFor = 3.0;    // seconds an emote stays over the head

        public static string? Text(int index) => index >= 0 && index < All.Count ? All[index] : null;

        /// <summary>
        /// The emote under a pointer at (<paramref name="dx"/>, <paramref name="dy"/>) from the wheel's centre (y up), or -1
        /// inside <paramref name="deadZone"/>. Slot 0 is straight up, then clockwise; each slot covers an equal slice.
        /// </summary>
        public static int Pick(double dx, double dy, double deadZone, int count)
        {
            if (count < 1 || dx * dx + dy * dy < deadZone * deadZone) return -1;
            double angle = Math.Atan2(dx, dy); // clockwise from up, -pi..pi
            if (angle < 0) angle += 2 * Math.PI;
            double slice = 2 * Math.PI / count;
            return (int)Math.Floor((angle + slice / 2) / slice) % count;
        }

        /// <summary>Where slot <paramref name="index"/> sits on a wheel of <paramref name="radius"/> (y up).</summary>
        public static (double x, double y) SlotPosition(int index, int count, double radius)
        {
            double a = 2 * Math.PI * index / Math.Max(1, count);
            return (Math.Sin(a) * radius, Math.Cos(a) * radius);
        }
    }

    /// <summary>The emotes currently showing over players' heads, with a per-player cooldown against spam.</summary>
    public sealed class EmoteBoard
    {
        private readonly Dictionary<int, (int emote, double at)> _shown = new Dictionary<int, (int, double)>();

        /// <summary>Shows <paramref name="emote"/> over <paramref name="player"/>; false for an unknown emote or one too soon after the last.</summary>
        public bool Show(int player, int emote, double now)
        {
            if (Emotes.Text(emote) == null) return false;
            if (_shown.TryGetValue(player, out var last) && now - last.at < Emotes.Cooldown) return false;
            _shown[player] = (emote, now);
            return true;
        }

        /// <summary>Whether the local player may send one now (the same cooldown the receivers apply).</summary>
        public bool CanSend(int player, double now) => !_shown.TryGetValue(player, out var last) || now - last.at >= Emotes.Cooldown;

        /// <summary>The emote showing over a player and how far through its time it is (0..1), or null.</summary>
        public (string text, double progress)? Current(int player, double now)
        {
            if (!_shown.TryGetValue(player, out var s)) return null;
            double age = now - s.at;
            if (age < 0 || age >= Emotes.ShowFor) return null;
            return (Emotes.All[s.emote], age / Emotes.ShowFor);
        }

        public IEnumerable<int> Players(double now) => _shown.Where(kv => now - kv.Value.at < Emotes.ShowFor).Select(kv => kv.Key).ToList();

        public void Clear() => _shown.Clear();
    }

    /// <summary>
    /// When each chat line arrived, for the chat box's optional timestamps. The chat is a list of strings that grows at
    /// the end and drops lines from the front past its cap (or is cleared on a new lobby), so <see cref="Sync"/> lines the
    /// new list up with the last one it saw: the longest run of old lines that the new list starts with keeps its times,
    /// and everything after it is new.
    /// </summary>
    public sealed class ChatStamps
    {
        private readonly List<(string line, DateTime at)> _seen = new List<(string, DateTime)>();

        /// <summary>Takes the chat as it is now; true when it changed since the last call.</summary>
        public bool Sync(IReadOnlyList<string> lines, DateTime now)
        {
            // Lines are compared by reference: every chat line is its own string object, so two lines that read the same
            // are still told apart.
            int drop = _seen.Count, keep = 0;
            for (int start = 0; start < _seen.Count; start++)
            {
                int n = _seen.Count - start;
                if (n > lines.Count) continue;
                bool match = true;
                for (int i = 0; i < n && match; i++) match = ReferenceEquals(_seen[start + i].line, lines[i]);
                if (match) { drop = start; keep = n; break; }
            }
            bool changed = drop != 0 || keep != lines.Count;
            _seen.RemoveRange(0, drop);
            for (int i = keep; i < lines.Count; i++) _seen.Add((lines[i], now));
            return changed;
        }

        public int Count => _seen.Count;

        public DateTime? At(int index) => index >= 0 && index < _seen.Count ? _seen[index].at : (DateTime?)null;

        /// <summary>"14:05", 24-hour, the way a chat stamp reads.</summary>
        public static string Format(DateTime at) => at.ToString("HH:mm", CultureInfo.InvariantCulture);
    }

    /// <summary>One row of the Tab player list.</summary>
    public sealed class PlayerListRow
    {
        public int Id;
        public string Name = "";
        public bool Local;
        public int? PingMs;
        /// <summary>Rank badge markup or label; empty when unranked.</summary>
        public string Rank = "";
        /// <summary>The mode's score for ordering (higher is better); null outside a round.</summary>
        public double? Score;
        /// <summary>How the score reads ("42s", "3/5 cp", "alive"); empty for none.</summary>
        public string ScoreText = "";
        /// <summary>Out of the round (eliminated, spectating).</summary>
        public bool Out;
    }

    public static class PlayerList
    {
        /// <summary>Highest score first; players still in before those out; then by name, then id. Stable for equal rows.</summary>
        public static List<PlayerListRow> Order(IEnumerable<PlayerListRow> rows) =>
            rows.OrderBy(r => r.Out)
                .ThenByDescending(r => r.Score ?? double.NegativeInfinity)
                .ThenBy(r => r.Name, StringComparer.OrdinalIgnoreCase)
                .ThenBy(r => r.Id)
                .ToList();

        /// <summary>The header line: "4 players · avg 57 ms" (ping left out when nobody has one).</summary>
        public static string Header(IReadOnlyCollection<PlayerListRow> rows)
        {
            var pings = rows.Where(r => !r.Local && r.PingMs.HasValue).Select(r => r.PingMs!.Value).ToList();
            string head = rows.Count + (rows.Count == 1 ? " player" : " players");
            return pings.Count == 0 ? head : head + " · avg " + (int)Math.Round(pings.Average()) + " ms";
        }
    }
}
