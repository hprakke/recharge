using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Server
{
    /// <summary>
    /// #27: server moderation. A role can be marked Moderator; moderators (and admins, and the owner) can kick, ban,
    /// unban, time out and delete channel messages. Nobody acts on the owner; moderators can't act on admins or other
    /// moderators. Every action goes in the server's audit log, which moderators can read.
    /// </summary>
    public sealed partial class SocialService
    {
        public const int MaxTimeoutMinutes = 7 * 24 * 60;
        private const int ModReasonChars = 300;
        private const int ModLogKeep = 200;

        private bool IsModerator(ServerRec s, string user)
        {
            if (IsAdmin(s, user)) return true;
            foreach (string rid in MemberRoleIds(s.Id, user))
                if (_roles.TryGet(rid, out RoleRec? r) && r.Moderator) return true;
            return false;
        }

        private ModStateRec? ModState(string serverId, string user) => _modStates.TryGet(serverId + "|" + user, out ModStateRec? m) ? m : null;
        private bool IsBanned(string serverId, string user) => ModState(serverId, user)?.Banned == true;
        private long MutedUntil(string serverId, string user)
        {
            long until = ModState(serverId, user)?.MutedUntil ?? 0;
            return until > Now() ? until : 0;
        }

        private string ChannelServerId(string convId) =>
            convId.StartsWith("ch:", StringComparison.Ordinal) && _channels.TryGet(convId, out ChannelRec? c) ? c.ServerId : "";

        /// <summary>Called under _gate before a message is stored: a timed-out member can't send in that server's channels.</summary>
        private void EnsureNotMuted(string me, string convId)
        {
            string sid = ChannelServerId(convId);
            if (sid.Length == 0) return;
            long until = MutedUntil(sid, me);
            if (until > 0) throw new SocialException(403, "You are timed out in this server for " + Math.Max(1, (until - Now() + 59999) / 60000) + " more minute(s).");
        }

        /// <summary>Whether `me` may delete `author`'s message in this channel conversation (under _gate).</summary>
        private bool CanModerateChannelMessage(string me, string convId, string author)
        {
            string sid = ChannelServerId(convId);
            return sid.Length > 0 && _servers.TryGet(sid, out ServerRec? s) && CanActOn(s, me, author);
        }

        /// <summary>The ranking: owner over admins over moderators over members. You act only on people below you.</summary>
        private bool CanActOn(ServerRec s, string me, string who)
        {
            if (me == who || who == s.OwnerId || !IsModerator(s, me)) return false;
            if (s.OwnerId == me) return true;
            if (IsAdmin(s, me)) return !IsAdmin(s, who);
            return !IsModerator(s, who);
        }

        private void LogModeration(string serverId, string action, string target, string by, string reason, long until)
        {
            if (serverId.Length == 0) return;
            // strictly increasing per server, so two actions in one millisecond still list in order
            long last = _modLog.Items.Values.Where(r => r.ServerId == serverId).Select(r => r.Ts).DefaultIfEmpty(0).Max();
            var rec = new ModLogRec { Id = NewId("mod:"), ServerId = serverId, Action = action, Target = target, By = by, Reason = reason, Until = until, Ts = Math.Max(Now(), last + 1) };
            _modLog.Put(rec.Id, rec);
            foreach (ModLogRec old in _modLog.Items.Values.Where(r => r.ServerId == serverId).OrderByDescending(r => r.Ts).Skip(ModLogKeep).ToList())
                _modLog.Remove(old.Id);
        }

        private static string CleanReason(string? reason)
        {
            string r = (reason ?? "").Trim();
            return r.Length <= ModReasonChars ? r : r.Substring(0, ModReasonChars);
        }

        public const int MaxPurge = 100;

        /// <summary>The newest warnings `user` was given in this server (reason + time), newest first; at most 5.</summary>
        private object[] WarningsFor(string serverId, string user) =>
            _modLog.Items.Values.Where(r => r.ServerId == serverId && r.Action == "warn" && r.Target == user)
                .OrderByDescending(r => r.Ts).Take(5).Select(r => (object)new { reason = r.Reason, ts = r.Ts }).ToArray();

        /// <summary>
        /// One moderation action: kick, ban, unban, timeout (minutes; 0 lifts it), warn (logged and shown to them) or purge
        /// (delete their newest <paramref name="count"/> messages across this server's text channels).
        /// </summary>
        public object Moderate(string meName, string id, string action, string userName, string? reason, int minutes, int count = 0)
        {
            lock (_gate)
            {
                string me = Norm(meName), who = Norm(userName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can do that.");
                string why = CleanReason(reason);
                ModStateRec state = ModState(s.Id, who) ?? new ModStateRec { ServerId = s.Id, UserId = who };
                bool member = s.Members.Contains(who);

                if (action != "unban" && !CanActOn(s, me, who))
                    throw new SocialException(403, "You can't moderate " + Display(who) + ".");

                switch (action)
                {
                    case "kick":
                        if (!member) throw new SocialException(404, "That user is not in this server.");
                        RemoveLocked(s, who);
                        LogModeration(s.Id, "kick", who, me, why, 0);
                        Notify(who, new { type = "moderated", serverId = s.Id, action, reason = why });
                        break;
                    case "ban":
                        state.Banned = true;
                        state.Reason = why;
                        _modStates.Put(s.Id + "|" + who, state);
                        if (member) RemoveLocked(s, who);
                        LogModeration(s.Id, "ban", who, me, why, 0);
                        Notify(who, new { type = "moderated", serverId = s.Id, action, reason = why });
                        break;
                    case "unban":
                        if (!state.Banned) throw new SocialException(404, Display(who) + " is not banned.");
                        state.Banned = false;
                        state.Reason = "";
                        _modStates.Put(s.Id + "|" + who, state);
                        LogModeration(s.Id, "unban", who, me, why, 0);
                        break;
                    case "timeout":
                    {
                        if (!member) throw new SocialException(404, "That user is not in this server.");
                        int m = Math.Clamp(minutes, 0, MaxTimeoutMinutes);
                        state.MutedUntil = m == 0 ? 0 : Now() + m * 60000L;
                        _modStates.Put(s.Id + "|" + who, state);
                        LogModeration(s.Id, m == 0 ? "untimeout" : "timeout", who, me, why, state.MutedUntil);
                        Notify(who, new { type = "moderated", serverId = s.Id, action, reason = why, until = state.MutedUntil });
                        break;
                    }
                    case "warn":
                        if (!member) throw new SocialException(404, "That user is not in this server.");
                        if (why.Length == 0) throw new SocialException(400, "A warning needs a reason.");
                        LogModeration(s.Id, "warn", who, me, why, 0);
                        Notify(who, new { type = "moderated", serverId = s.Id, serverName = s.Name, action, reason = why });
                        break;
                    case "purge":
                    {
                        int n = Math.Clamp(count, 1, MaxPurge);
                        int removed = PurgeLocked(s, who, n);
                        LogModeration(s.Id, "purge", who, me, removed + " message(s)" + (why.Length > 0 ? ": " + why : ""), 0);
                        if (_servers.TryGet(s.Id, out ServerRec? kept)) PushServer(kept);
                        return new { status = "ok", action, username = Display(who), removed };
                    }
                    default:
                        throw new SocialException(400, "Unknown moderation action.");
                }
                if (_servers.TryGet(s.Id, out ServerRec? still)) PushServer(still);
                return new { status = "ok", action, username = Display(who) };
            }
        }

        /// <summary>Tombstone `who`'s newest `n` live messages across the server's text channels (caller holds _gate).</summary>
        private int PurgeLocked(ServerRec s, string who, int n)
        {
            var channels = ChannelsOf(s.Id).Where(c => c.Kind != "voice").ToList();
            var victims = channels
                .SelectMany(c => ListOf(c.Id).Where(m => m.From == who && m.DeletedAt == 0))
                .OrderByDescending(m => m.Id).Take(n).ToList();
            foreach (MessageRec m in victims)
            {
                var conv = new ConversationRec { Id = m.ConvId, Kind = "channel", Members = s.Members, Owner = s.OwnerId };
                TombstoneLocked(conv, m);
            }
            return victims.Count;
        }

        /// <summary>Remove a member (caller holds _gate); the server always has its owner, who can't be removed here.</summary>
        private void RemoveLocked(ServerRec s, string who)
        {
            s.Members = s.Members.Where(k => k != who).ToArray();
            s.JoinedAt?.Remove(who);
            _memberRoles.Remove(s.Id + "|" + who);
            _servers.Put(s.Id, s);
            Notify(who, new { type = "server-left", id = s.Id });
        }

        /// <summary>The audit log (optionally only one action) and the ban list, newest first; moderators only.</summary>
        public object ModerationLog(string meName, string id, string? action = null)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can see the moderation log.");
                return new
                {
                    log = _modLog.Items.Values.Where(r => r.ServerId == s.Id && (string.IsNullOrEmpty(action) || r.Action == action)).OrderByDescending(r => r.Ts).Take(ModLogKeep)
                        .Select(r => (object)new { id = r.Id, action = r.Action, target = Display(r.Target), by = Display(r.By), reason = r.Reason, until = r.Until, ts = r.Ts }).ToList(),
                    bans = _modStates.Items.Values.Where(m => m.ServerId == s.Id && m.Banned)
                        .Select(m => (object)new { username = Display(m.UserId), reason = m.Reason }).ToList(),
                };
            }
        }
    }
}
