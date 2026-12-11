using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;

namespace Recharge.Server
{
    /// <summary>
    /// E6: scheduled events in a server. Any member can add one; its author or a moderator can cancel it. Members answer
    /// going / maybe (or take the answer back). Upcoming events ride along in the server view, so every change is a server push.
    /// </summary>
    public sealed partial class SocialService
    {
        public const int MaxEventsPerServer = 50;
        private const int EventTitleChars = 100;
        private const int EventDescriptionChars = 500;
        /// <summary>An event stays listed this long after it started.</summary>
        private const long EventShownAfterStartMs = 6L * 3600 * 1000;
        private const long EventMaxAheadMs = 366L * 24 * 3600 * 1000;

        private IEnumerable<EventRec> UpcomingEvents(string serverId)
        {
            long since = Now() - EventShownAfterStartMs;
            return _events.Items.Values.Where(e => e.ServerId == serverId && e.Start >= since).OrderBy(e => e.Start).ThenBy(e => e.Created);
        }

        private List<object> EventsView(ServerRec s, string me) =>
            UpcomingEvents(s.Id).Select(e => EventView(e, me)).ToList();

        private object EventView(EventRec e, string me)
        {
            Dictionary<string, string> rsvp = e.Rsvp ?? new Dictionary<string, string>();
            List<string> Who(string answer) => rsvp.Where(kv => kv.Value == answer).Select(kv => Display(kv.Key))
                .OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList();
            return new
            {
                id = e.Id, title = e.Title, description = e.Description, start = e.Start, by = Display(e.By), created = e.Created,
                going = Who("going"), maybe = Who("maybe"), mine = rsvp.TryGetValue(me, out string? m) ? m : "",
            };
        }

        private EventRec EventFor(ServerRec s, string eventId)
        {
            if (!_events.TryGet(eventId, out EventRec? e) || e.ServerId != s.Id) throw new SocialException(404, "That event was not found.");
            return e;
        }

        public object Events(string meName, string serverId)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, serverId);
                return new { events = EventsView(s, me) };
            }
        }

        /// <summary>Adds an event starting at <paramref name="start"/> (unix ms, from an hour ago up to a year ahead).</summary>
        public object CreateEvent(string meName, string serverId, string? title, string? description, long start)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, serverId);
                string name = CleanText(title).Replace('\n', ' ').Replace('\t', ' ').Trim();
                if (name.Length == 0) throw new SocialException(400, "An event needs a title.");
                if (name.Length > EventTitleChars) throw new SocialException(400, "An event title is " + EventTitleChars + " characters at most.");
                string about = CleanText(description);
                if (about.Length > EventDescriptionChars) throw new SocialException(400, "An event description is " + EventDescriptionChars + " characters at most.");
                long now = Now();
                if (start < now - 3600 * 1000L) throw new SocialException(400, "That time has already passed.");
                if (start > now + EventMaxAheadMs) throw new SocialException(400, "Events can be planned up to a year ahead.");
                if (UpcomingEvents(s.Id).Count() >= MaxEventsPerServer) throw new SocialException(403, "This server has too many upcoming events.");
                _messageLimit.Hit(me, "You are doing that too fast.");
                var e = new EventRec
                {
                    Id = "ev:" + Convert.ToHexString(RandomNumberGenerator.GetBytes(6)).ToLowerInvariant(),
                    ServerId = s.Id, Title = name, Description = about, Start = start, By = me, Created = now,
                    Rsvp = new Dictionary<string, string> { [me] = "going" },
                };
                _events.Put(e.Id, e);
                PushServer(s);
                return EventView(e, me);
            }
        }

        /// <summary>Answers "going" or "maybe"; anything else ("none", "") takes the answer back.</summary>
        public object Rsvp(string meName, string serverId, string eventId, string? answer)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, serverId);
                EventRec e = EventFor(s, eventId);
                e.Rsvp ??= new Dictionary<string, string>();
                if (answer == "going" || answer == "maybe") e.Rsvp[me] = answer;
                else if (answer == "none" || string.IsNullOrEmpty(answer)) e.Rsvp.Remove(me);
                else throw new SocialException(400, "Answer going, maybe or none.");
                _events.Put(e.Id, e);
                PushServer(s);
                return EventView(e, me);
            }
        }

        public object DeleteEvent(string meName, string serverId, string eventId)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, serverId);
                EventRec e = EventFor(s, eventId);
                if (e.By != me && !IsModerator(s, me)) throw new SocialException(403, "Only the event's author or a moderator can cancel it.");
                _events.Remove(e.Id);
                PushServer(s);
                return new { status = "deleted" };
            }
        }
    }
}
