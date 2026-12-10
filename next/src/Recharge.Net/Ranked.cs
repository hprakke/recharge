using System;
using System.Collections.Generic;
using System.Linq;
using Recharge.Core.Json;

namespace Recharge.Net
{
    /// <summary>The DOTnet modes that count for ranked: each has its own rating.</summary>
    public enum RankedMode { BattleRoyale, Tag, HideAndSeek }

    /// <summary>A rank as shown to players: tier, division, how far to the next division, and its colours.</summary>
    public sealed class Rank
    {
        public int Tier;            // index into RankLadder.Tiers; -1 = unranked (still in placement matches)
        public string TierName = "";
        public int Division;        // 4 (lowest) .. 1 (highest); 0 for tiers without divisions and for unranked
        public double Progress;     // 0..1 towards the next division (or next tier)
        public string Color = "#9aa4ad";
        public string Accent = "#ffffff";
        public int PlacementsLeft;  // matches still needed before the first rank
        public string Label => Tier < 0 ? "Unranked" : Division > 0 ? TierName + " " + Roman(Division) : TierName;
        public bool SameRung(Rank o) => o != null && o.Tier == Tier && o.Division == Division;
        public bool Above(Rank o) => o == null || Tier > o.Tier || (Tier == o.Tier && Division > 0 && o.Division > 0 && Division < o.Division);
        private static string Roman(int d) => d switch { 1 => "I", 2 => "II", 3 => "III", _ => "IV" };
    }

    /// <summary>The ladder: rating floors per tier. Iron to Diamond have four divisions each; the top three are open-ended.</summary>
    public static class RankLadder
    {
        public sealed class TierDef
        {
            public string Name; public int Floor; public string Color; public string Accent; public bool Divisions;
            public TierDef(string name, int floor, string color, string accent, bool divisions) { Name = name; Floor = floor; Color = color; Accent = accent; Divisions = divisions; }
        }

        public static readonly TierDef[] Tiers =
        {
            new TierDef("Iron", 0, "#6b6f75", "#b9bec5", true),
            new TierDef("Bronze", 800, "#a0643a", "#f0b27a", true),
            new TierDef("Silver", 1000, "#9fb0bf", "#eef4fa", true),
            new TierDef("Gold", 1200, "#d9a521", "#ffe27a", true),
            new TierDef("Platinum", 1400, "#36b5a8", "#a6fff2", true),
            new TierDef("Diamond", 1600, "#4d8dff", "#bcd6ff", true),
            new TierDef("Master", 1800, "#9a5cff", "#e0c8ff", false),
            new TierDef("Grandmaster", 2050, "#ff4d6d", "#ffc2cd", false),
            new TierDef("Legend", 2300, "#ffb800", "#fff3b0", false),
        };

        public static Rank Of(int rating, int matches)
        {
            int left = Math.Max(0, RankMath.PlacementMatches - matches);
            if (left > 0) return new Rank { Tier = -1, PlacementsLeft = left, Progress = (double)matches / RankMath.PlacementMatches };
            int t = 0;
            for (int i = 0; i < Tiers.Length; i++) if (rating >= Tiers[i].Floor) t = i;
            var def = Tiers[t];
            var r = new Rank { Tier = t, TierName = def.Name, Color = def.Color, Accent = def.Accent };
            int next = t + 1 < Tiers.Length ? Tiers[t + 1].Floor : def.Floor + 250;
            if (def.Divisions)
            {
                double width = (next - def.Floor) / 4.0;
                int step = Math.Min(3, (int)((rating - def.Floor) / width));
                r.Division = 4 - step;
                r.Progress = Math.Clamp((rating - def.Floor - step * width) / width, 0, 1);
            }
            else r.Progress = Math.Clamp((double)(rating - def.Floor) / (next - def.Floor), 0, 1);
            return r;
        }
    }

    /// <summary>
    /// Placement Elo for free-for-all rounds: every pair of players is scored as a match (better placement wins, equal
    /// placement draws), each player's pair results are averaged against their expected score, and K scales the sum.
    /// Placement matches move a rating twice as fast. A win streak adds a little, capped.
    /// </summary>
    public static class RankMath
    {
        public const int StartRating = 1000;
        public const int PlacementMatches = 5;
        public const double K = 40;

        public static double Expected(int a, int b) => 1.0 / (1.0 + Math.Pow(10, (b - a) / 400.0));

        /// <param name="placements">1 = winner; equal numbers are a tie.</param>
        /// <param name="matches">matches already played by each player (placement matches count double).</param>
        /// <param name="streaks">current win streak of each player, or null.</param>
        public static int[] Deltas(int[] ratings, int[] placements, int[] matches, int[]? streaks = null)
        {
            int n = ratings.Length;
            if (placements.Length != n || matches.Length != n) throw new ArgumentException("ratings, placements and matches must be the same length");
            var d = new int[n];
            if (n < 2) return d;
            for (int i = 0; i < n; i++)
            {
                double actual = 0, expected = 0;
                for (int j = 0; j < n; j++)
                {
                    if (i == j) continue;
                    actual += placements[i] < placements[j] ? 1 : placements[i] == placements[j] ? 0.5 : 0;
                    expected += Expected(ratings[i], ratings[j]);
                }
                double k = K * (matches[i] < PlacementMatches ? 2 : 1);
                double delta = k * (actual - expected) / (n - 1) * Math.Sqrt(n - 1);
                if (placements[i] == 1 && streaks != null && streaks[i] > 0) delta += Math.Min(3, streaks[i]) * 2;
                int rounded = (int)Math.Round(delta, MidpointRounding.AwayFromZero);
                if (placements[i] == 1 && rounded < 1) rounded = 1;    // a win never costs rating
                if (ratings[i] + rounded < 0) rounded = -ratings[i];
                d[i] = rounded;
            }
            return d;
        }
    }

    /// <summary>One finished ranked round, as kept in the history.</summary>
    public sealed class RankedMatch
    {
        public long Time;     // unix seconds
        public RankedMode Mode;
        public int Place;
        public int Of;
        public int Delta;
        public int RatingAfter;
    }

    public sealed class ModeRecord
    {
        public int Rating = RankMath.StartRating;
        public int Matches;
        public int Wins;
        public int Streak;
        public int Peak = RankMath.StartRating;
        public Rank Rank => RankLadder.Of(Rating, Matches);
    }

    /// <summary>Your ranked state: a record per mode, recent history, and the options. Stored as JSON on this machine.</summary>
    public sealed class RankedProfile
    {
        public const int HistoryCap = 30;
        public readonly Dictionary<RankedMode, ModeRecord> Modes = new Dictionary<RankedMode, ModeRecord>();
        public readonly List<RankedMatch> History = new List<RankedMatch>();
        public bool ShowBadges = true;      // rank badges on nameplates and in the lobby panel
        public bool Animations = true;      // the post-round rank animation
        public bool ShowRatingNumbers = true;
        public RankedMode Featured = RankedMode.BattleRoyale; // the mode whose rank you show to others

        public ModeRecord Get(RankedMode mode)
        {
            if (!Modes.TryGetValue(mode, out var r)) Modes[mode] = r = new ModeRecord();
            return r;
        }

        /// <summary>Applies a finished round and returns the match written to the history.</summary>
        public RankedMatch Record(RankedMode mode, int place, int of, int delta, long now)
        {
            var r = Get(mode);
            r.Rating = Math.Max(0, r.Rating + delta);
            r.Matches++;
            if (place == 1) { r.Wins++; r.Streak++; } else r.Streak = 0;
            if (r.Matches >= RankMath.PlacementMatches) r.Peak = Math.Max(r.Peak, r.Rating);
            var m = new RankedMatch { Time = now, Mode = mode, Place = place, Of = of, Delta = delta, RatingAfter = r.Rating };
            History.Insert(0, m);
            if (History.Count > HistoryCap) History.RemoveRange(HistoryCap, History.Count - HistoryCap);
            return m;
        }

        public JsonObject ToJson()
        {
            var o = new JsonObject();
            var modes = new JsonObject();
            foreach (var kv in Modes)
                modes[kv.Key.ToString()] = new JsonObject
                {
                    ["rating"] = J.N(kv.Value.Rating), ["matches"] = J.N(kv.Value.Matches), ["wins"] = J.N(kv.Value.Wins),
                    ["streak"] = J.N(kv.Value.Streak), ["peak"] = J.N(kv.Value.Peak),
                };
            o["modes"] = modes;
            var hist = new JsonArray();
            foreach (var m in History)
                hist.Add(new JsonObject
                {
                    ["t"] = JsonNumber.From(m.Time), ["mode"] = J.S(m.Mode.ToString()), ["place"] = J.N(m.Place), ["of"] = J.N(m.Of),
                    ["delta"] = J.N(m.Delta), ["after"] = J.N(m.RatingAfter),
                });
            o["history"] = hist;
            o["showBadges"] = J.B(ShowBadges);
            o["animations"] = J.B(Animations);
            o["showNumbers"] = J.B(ShowRatingNumbers);
            o["featured"] = J.S(Featured.ToString());
            return o;
        }

        /// <summary>Reads a stored profile; anything missing or malformed falls back to the defaults (it's a file on disk).</summary>
        public static RankedProfile FromJson(JsonObject? o)
        {
            var p = new RankedProfile();
            if (o == null) return p;
            if (o.TryGetValue("modes", out var mn) && mn is JsonObject modes)
                foreach (var kv in modes)
                    if (Enum.TryParse<RankedMode>(kv.Key, out var mode) && kv.Value is JsonObject r)
                    {
                        var rec = p.Get(mode);
                        rec.Rating = Math.Max(0, J.Int(r, "rating", RankMath.StartRating));
                        rec.Matches = Math.Max(0, J.Int(r, "matches"));
                        rec.Wins = Math.Max(0, J.Int(r, "wins"));
                        rec.Streak = Math.Max(0, J.Int(r, "streak"));
                        rec.Peak = Math.Max(rec.Rating, J.Int(r, "peak", rec.Rating));
                    }
            if (o.TryGetValue("history", out var hn) && hn is JsonArray hist)
                foreach (var e in hist.OfType<JsonObject>().Take(HistoryCap))
                    if (Enum.TryParse<RankedMode>(J.Str(e, "mode"), out var mode))
                        p.History.Add(new RankedMatch
                        {
                            Time = (long)J.Num(e, "t"), Mode = mode, Place = J.Int(e, "place"), Of = J.Int(e, "of"),
                            Delta = J.Int(e, "delta"), RatingAfter = J.Int(e, "after"),
                        });
            p.ShowBadges = J.Bool(o, "showBadges", true);
            p.Animations = J.Bool(o, "animations", true);
            p.ShowRatingNumbers = J.Bool(o, "showNumbers", true);
            if (Enum.TryParse<RankedMode>(J.Str(o, "featured"), out var f)) p.Featured = f;
            return p;
        }
    }
}
