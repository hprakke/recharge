using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;

namespace Recharge.Server
{
    /// <summary>
    /// Server invite codes. Moderators make them with an expiry (from a fixed menu, or never) and an optional use limit;
    /// anyone signed in can look one up and join with it, unless they are banned there. Expired and used-up codes stop
    /// working and drop out of the list.
    /// </summary>
    public sealed partial class SocialService
    {
        /// <summary>The expiry choices, in seconds; 0 never expires.</summary>
        public static readonly long[] InviteExpiryChoices = { 0, 30 * 60, 60 * 60, 6 * 60 * 60, 12 * 60 * 60, 24 * 60 * 60, 7 * 24 * 60 * 60 };
        /// <summary>The use-limit choices; 0 is unlimited.</summary>
        public static readonly int[] InviteUseChoices = { 0, 1, 5, 10, 25, 50, 100 };
        public const int MaxInvitesPerServer = 50;
        private const string InviteAlphabet = "abcdefghjkmnpqrstuvwxyz23456789";

        public static bool IsInviteCode(string? code) =>
            code is not null && code.Length == 8 && code.All(ch => InviteAlphabet.IndexOf(ch) >= 0);

        private bool InviteLive(InviteRec i) =>
            (i.Expires == 0 || i.Expires > Now()) && (i.MaxUses == 0 || i.Uses < i.MaxUses) && _servers.Items.ContainsKey(i.ServerId);

        private object InviteView(InviteRec i) => new
        {
            code = i.Code, serverId = i.ServerId, by = Display(i.By), created = i.Created,
            expires = i.Expires, maxUses = i.MaxUses, uses = i.Uses,
        };

        private static string NewInviteCode()
        {
            byte[] b = RandomNumberGenerator.GetBytes(8);
            var c = new char[8];
            for (int i = 0; i < 8; i++) c[i] = InviteAlphabet[b[i] % InviteAlphabet.Length];
            return new string(c);
        }

        /// <summary>Drop dead invites for one server (caller holds _gate).</summary>
        private void SweepInvites(string serverId)
        {
            foreach (InviteRec i in _invites.Items.Values.Where(x => x.ServerId == serverId && !InviteLive(x)).ToList())
                _invites.Remove(i.Code);
        }

        public object CreateInvite(string meName, string id, long expiresInSeconds, int maxUses)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can make invites.");
                if (!InviteExpiryChoices.Contains(expiresInSeconds)) throw new SocialException(400, "Pick an expiry from the list.");
                if (!InviteUseChoices.Contains(maxUses)) throw new SocialException(400, "Pick a use limit from the list.");
                SweepInvites(s.Id);
                if (_invites.Items.Values.Count(x => x.ServerId == s.Id) >= MaxInvitesPerServer)
                    throw new SocialException(400, "This server has " + MaxInvitesPerServer + " invites already. Revoke some first.");
                string code;
                do code = NewInviteCode(); while (_invites.Items.ContainsKey(code));
                var inv = new InviteRec
                {
                    Code = code, ServerId = s.Id, By = me, Created = Now(),
                    Expires = expiresInSeconds == 0 ? 0 : Now() + expiresInSeconds * 1000, MaxUses = maxUses,
                };
                _invites.Put(code, inv);
                return InviteView(inv);
            }
        }

        public object Invites(string meName, string id)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can see invites.");
                SweepInvites(s.Id);
                return new { invites = _invites.Items.Values.Where(i => i.ServerId == s.Id).OrderByDescending(i => i.Created).Select(InviteView).ToList() };
            }
        }

        public object RevokeInvite(string meName, string id, string code)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (!IsModerator(s, me)) throw new SocialException(403, "Only moderators can revoke invites.");
                if (!_invites.TryGet(code, out InviteRec? i) || i.ServerId != s.Id) throw new SocialException(404, "That invite was not found.");
                _invites.Remove(code);
                return new { status = "revoked", code };
            }
        }

        private InviteRec LiveInvite(string code)
        {
            string c = (code ?? "").Trim().ToLowerInvariant();
            if (!IsInviteCode(c) || !_invites.TryGet(c, out InviteRec? i)) throw new SocialException(404, "That invite is not valid.");
            if (!InviteLive(i))
            {
                _invites.Remove(c);
                throw new SocialException(410, "That invite has expired or been used up.");
            }
            return i;
        }

        /// <summary>What an invite leads to, for the join prompt.</summary>
        public object InvitePreview(string meName, string code)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                InviteRec i = LiveInvite(code);
                ServerRec s = _servers.Items[i.ServerId];
                return new { code = i.Code, serverId = s.Id, name = s.Name, memberCount = s.Members.Length, member = s.Members.Contains(me), expires = i.Expires };
            }
        }

        /// <summary>Join a server with an invite code. Already a member: nothing is used up.</summary>
        public object JoinByInvite(string meName, string code)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                InviteRec i = LiveInvite(code);
                ServerRec s = _servers.Items[i.ServerId];
                if (s.Members.Contains(me)) return ServerView(s, me);
                if (IsBanned(s.Id, me)) throw new SocialException(403, "You are banned from this server.");
                i.Uses++;
                if (i.MaxUses > 0 && i.Uses >= i.MaxUses) _invites.Remove(i.Code);
                else _invites.Put(i.Code, i);
                s.Members = s.Members.Append(me).ToArray();
                MarkJoined(s, me);
                _servers.Put(s.Id, s);
                GrantServerEmojis(me, s.Id);
                PushServer(s);
                return ServerView(s, me);
            }
        }

        // ---- K7 welcome message ----

        public const int WelcomeChars = 1000;

        /// <summary>Note when someone joins (caller holds _gate), so their app shows the welcome message once.</summary>
        private void MarkJoined(ServerRec s, string who)
        {
            s.JoinedAt ??= new Dictionary<string, long>();
            s.JoinedAt[who] = Now();
        }

        /// <summary>The owner sets the message new members see when they join; empty clears it.</summary>
        public object SetWelcome(string meName, string id, string? text)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ServerRec s = ServerFor(me, id);
                if (s.OwnerId != me) throw new SocialException(403, "Only the server's owner can set the welcome message.");
                string clean = CleanText(text);
                if (clean.Length > WelcomeChars) throw new SocialException(400, "A welcome message is " + WelcomeChars + " characters at most.");
                s.Welcome = clean;
                _servers.Put(s.Id, s);
                PushServer(s);
                return new { id = s.Id, welcome = s.Welcome };
            }
        }
    }
}
