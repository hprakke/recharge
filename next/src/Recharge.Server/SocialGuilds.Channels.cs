using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;

namespace Recharge.Server
{
    /// <summary>
    /// Channel rules for server text channels: announcement channels (only moderators post), slow mode (seconds between a
    /// member's messages), a per-server word filter (block or mask) and pinned messages. Moderators are exempt from slow
    /// mode; the word filter applies to everyone.
    /// </summary>
    public sealed partial class SocialService
    {
        public const int MaxSlowModeSeconds = 6 * 60 * 60;
        public const int MaxPins = 50;
        public const int MaxFilterWords = 200;
        private const int FilterWordChars = 40;

        private static string FilterModeOf(ServerRec s) => s.FilterMode == "mask" ? "mask" : "block";

        /// <summary>The text channel and server behind a conversation id, or nulls for DMs, groups and unknown ids.</summary>
        private (ServerRec? Server, ChannelRec? Channel) ChannelContext(string convId)
        {
            if (!convId.StartsWith("ch:", StringComparison.Ordinal) || !_channels.TryGet(convId, out ChannelRec? c)) return (null, null);
            return _servers.TryGet(c.ServerId, out ServerRec? s) ? (s, c) : (null, null);
        }

        /// <summary>
        /// Called under _gate before a new message is stored: announcement and slow-mode checks, then the word filter.
        /// Returns the text to store (masked when the server masks).
        /// </summary>
        private string ApplyChannelRules(string me, string convId, string body)
        {
            (ServerRec? s, ChannelRec? c) = ChannelContext(convId);
            if (s is null || c is null) return body;
            bool mod = IsModerator(s, me);
            if (c.Announce && !mod) throw new SocialException(403, "Only moderators can post in this announcement channel.");
            if (c.SlowModeSeconds > 0 && !mod)
            {
                long last = LastSentAt(me, convId);
                long wait = last + c.SlowModeSeconds * 1000L - Now();
                if (last > 0 && wait > 0)
                {
                    long secs = (wait + 999) / 1000;
                    throw new SocialException(429, "Slow mode is on in this channel: you can send again in " + secs + " s.", secs);
                }
            }
            return FilterText(s, body);
        }

        /// <summary>When `me` last sent in this conversation (looks back over the newest 500 messages), or 0.</summary>
        private long LastSentAt(string me, string convId)
        {
            IReadOnlyList<MessageRec> list = ListOf(convId);
            for (int i = list.Count - 1, seen = 0; i >= 0 && seen < 500; i--, seen++)
                if (list[i].From == me) return list[i].Ts;
            return 0;
        }

        /// <summary>The word filter: throws in block mode, stars matches out in mask mode. Matches whole words, ignoring case.</summary>
        private static string FilterText(ServerRec s, string body)
        {
            string[] words = s.FilterWords ?? Array.Empty<string>();
            if (words.Length == 0 || body.Length == 0) return body;
            Regex re = FilterRegex(words);
            if (!re.IsMatch(body)) return body;
            if (FilterModeOf(s) == "block") throw new SocialException(400, "That message contains a word this server doesn't allow.");
            return re.Replace(body, m => new string('*', m.Value.Length));
        }

        private static readonly Dictionary<string, Regex> FilterCache = new Dictionary<string, Regex>(StringComparer.Ordinal);

        private static Regex FilterRegex(string[] words)
        {
            string key = string.Join("\n", words);
            lock (FilterCache)
            {
                if (FilterCache.TryGetValue(key, out Regex? cached)) return cached;
                if (FilterCache.Count > 256) FilterCache.Clear();
                string alt = string.Join("|", words.OrderByDescending(w => w.Length).Select(Regex.Escape));
                var re = new Regex(@"(?<![\p{L}\p{N}_])(?:" + alt + @")(?![\p{L}\p{N}_])",
                    RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(200));
                FilterCache[key] = re;
                return re;
            }
        }

        /// <summary>Normalise a moderator's word list: trimmed, lower-case, single-line, de-duplicated, length-capped.</summary>
        public static string[] CleanFilterWords(IEnumerable<string>? words)
        {
            var keep = new List<string>();
            foreach (string raw in words ?? Array.Empty<string>())
            {
                string w = CleanText(raw).Replace('\n', ' ').Replace('\t', ' ').Trim().ToLowerInvariant();
                if (w.Length == 0) continue;
                if (w.Length > FilterWordChars) throw new SocialException(400, "A filtered word is too long (" + FilterWordChars + " characters at most).");
                if (!keep.Contains(w)) keep.Add(w);
            }
            if (keep.Count > MaxFilterWords) throw new SocialException(400, "The word filter holds " + MaxFilterWords + " entries at most.");
            return keep.ToArray();
        }

        /// <summary>Moderators set the server's word list and mode ("block" or "mask"). A null field is left alone.</summary>
        public object SetWordFilter(string meName, string id, IEnumerable<string>? words, string? mode)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can change the word filter.");
                if (mode is not null)
                {
                    if (mode != "block" && mode != "mask") throw new SocialException(400, "The filter mode is block or mask.");
                    s.FilterMode = mode;
                }
                if (words is not null) s.FilterWords = CleanFilterWords(words);
                _servers.Put(s.Id, s);
                LogModeration(s.Id, "filter", "", me, (s.FilterWords ?? Array.Empty<string>()).Length + " words, " + FilterModeOf(s), 0);
                PushServer(s);
                return new { words = s.FilterWords, mode = FilterModeOf(s) };
            }
        }

        // ---- pins ----

        private (ServerRec Server, ChannelRec Channel) PinChannelFor(string me, string convId)
        {
            ConvFor(me, convId);   // membership; voice channels refused
            (ServerRec? s, ChannelRec? c) = ChannelContext(convId);
            if (s is null || c is null) throw new SocialException(400, "Only server channels have pinned messages.");
            return (s, c);
        }

        public object Pins(string meName, string convId)
        {
            lock (_gate)
            {
                (_, ChannelRec c) = PinChannelFor(Norm(meName), convId);
                IReadOnlyList<MessageRec> list = ListOf(convId);
                var pinned = (c.Pins ?? new List<long>())
                    .Select(id => list.FirstOrDefault(m => m.Id == id))
                    .Where(m => m is not null && m.DeletedAt == 0)
                    .Reverse()   // newest pin first
                    .Select(m => Project(m!)).ToList();
                return new { convId, pins = pinned };
            }
        }

        /// <summary>Moderators pin or unpin a message in a channel; the channel's pin list goes out with the server push.</summary>
        public object SetPinned(string meName, string convId, long messageId, bool pin)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                (ServerRec s, ChannelRec c) = PinChannelFor(me, convId);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can pin messages.");
                MessageRec? m = ListOf(convId).FirstOrDefault(x => x.Id == messageId);
                if (m is null || m.DeletedAt > 0) throw new SocialException(404, "That message was not found.");
                c.Pins ??= new List<long>();
                bool has = c.Pins.Contains(messageId);
                if (pin && !has)
                {
                    if (c.Pins.Count >= MaxPins) throw new SocialException(400, "A channel holds " + MaxPins + " pins at most. Unpin one first.");
                    c.Pins.Add(messageId);
                }
                else if (!pin && has) c.Pins.Remove(messageId);
                else return new { convId, messageId, pinned = pin, pins = c.Pins.ToArray() };
                _channels.Put(c.Id, c);
                LogModeration(s.Id, pin ? "pin" : "unpin", m.From, me, "message " + m.Id.ToString(CultureInfo.InvariantCulture), 0);
                PushServer(s);
                return new { convId, messageId, pinned = pin, pins = c.Pins.ToArray() };
            }
        }

        /// <summary>A deleted message leaves its channel's pins (caller holds _gate). True when it was pinned.</summary>
        private bool DropPin(string convId, long messageId)
        {
            (ServerRec? s, ChannelRec? c) = ChannelContext(convId);
            if (s is null || c is null || c.Pins is null || !c.Pins.Remove(messageId)) return false;
            _channels.Put(c.Id, c);
            return true;
        }
    }
}
