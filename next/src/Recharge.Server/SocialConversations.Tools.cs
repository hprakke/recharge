using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Server
{
    /// <summary>Conversation helpers: history search, typing pings, mark-everything-read, and the health counts.</summary>
    public sealed partial class SocialService
    {
        public const int SearchQueryChars = 100;
        public const int MaxSearchResults = 50;

        /// <summary>
        /// Messages in one conversation whose text holds every word of <paramref name="query"/> (ignoring case), newest
        /// first. <paramref name="before"/> pages further back (a message id; 0 is the newest).
        /// </summary>
        public object Search(string meName, string convId, string? query, long before, int limit)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ConversationRec c = ConvFor(me, convId);
                if (c.Kind == "dm" && IsBlocked(me, OtherOf(c, me))) throw new SocialException(404, "That conversation was not found.");
                string q = CleanText(query).Replace('\n', ' ').Trim();
                if (q.Length == 0) throw new SocialException(400, "Type something to search for.");
                if (q.Length > SearchQueryChars) throw new SocialException(400, "That search is too long (" + SearchQueryChars + " characters at most).");
                string[] terms = q.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                limit = Math.Clamp(limit, 1, MaxSearchResults);
                IReadOnlyList<MessageRec> all = ListOf(c.Id);
                var hits = new List<MessageRec>();
                bool more = false;
                for (int i = all.Count - 1; i >= 0; i--)
                {
                    MessageRec m = all[i];
                    if (before > 0 && m.Id >= before) continue;
                    if (m.DeletedAt > 0) continue;
                    string hay = m.Text + (m.Card is null ? "" : " " + m.Card.Name);
                    if (!terms.All(t => hay.Contains(t, StringComparison.OrdinalIgnoreCase))) continue;
                    if (hits.Count == limit) { more = true; break; }
                    hits.Add(m);
                }
                return new { convId = c.Id, query = q, results = hits.Select(Project).ToList(), hasMore = more };
            }
        }

        /// <summary>Tell the other members `me` is typing here. Nothing is stored; the client repeats it while typing.</summary>
        public object Typing(string meName, string convId)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ConversationRec c = ConvFor(me, convId);
                if (c.Kind == "dm" && IsBlocked(me, OtherOf(c, me))) return new { status = "ok" };
                var payload = new { type = "typing", convId = c.Id, username = Display(me) };
                foreach (string member in c.Members.Distinct())
                    if (member != me && !(c.Kind == "dm" && IsBlocked(member, me))) Notify(member, payload);
                return new { status = "ok" };
            }
        }

        /// <summary>Mark every conversation and server channel read up to its newest message.</summary>
        public object MarkAllRead(string meName)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                var ids = _convs.Items.Values.Where(c => c.Members.Contains(me)).Select(c => c.Id).ToList();
                foreach (ServerRec s in _servers.Items.Values.Where(s => s.Members.Contains(me)))
                    ids.AddRange(ChannelsOf(s.Id).Where(ch => ch.Kind != "voice").Select(ch => ch.Id));
                int marked = 0;
                foreach (string id in ids.Distinct())
                {
                    IReadOnlyList<MessageRec> list = ListOf(id);
                    if (list.Count == 0) continue;
                    long top = list[list.Count - 1].Id;
                    if (top <= ReadUpTo(me, id)) continue;
                    _reads.Put(me + "|" + id, new ReadRec { UpTo = top });
                    marked++;
                    if (id.StartsWith("dm:", StringComparison.Ordinal) && _convs.TryGet(id, out ConversationRec? dm))
                    {
                        string o = OtherOf(dm, me);
                        if (!IsBlocked(me, o)) Notify(o, new { type = "seen", convId = id, username = Display(me), upTo = top });
                    }
                }
                Notify(me, new { type = "read-all" });
                return new { status = "ok", marked };
            }
        }

        /// <summary>Counts for the health endpoint (no names, nothing private).</summary>
        public object Stats()
        {
            lock (_gate)
            {
                return new
                {
                    users = _users.Items.Count,
                    online = _live.Count,
                    conversations = _convs.Items.Count,
                    servers = _servers.Items.Count,
                    channels = _channels.Items.Count,
                    messages = _messages.Items.Count,
                };
            }
        }
    }
}
