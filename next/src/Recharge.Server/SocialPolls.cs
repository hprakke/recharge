using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Recharge.Server
{
    /// <summary>
    /// E5: polls on messages in groups and server channels. Stored on the message; each member has one vote, which they can
    /// change or take back. Every change pushes the new counts to the conversation's members, each with their own pick.
    /// </summary>
    public sealed partial class SocialService
    {
        public const int MaxPollOptions = 10;
        private const int PollQuestionChars = 200;
        private const int PollOptionChars = 80;
        /// <summary>Voter names listed per option (for the hover); the count is always exact.</summary>
        private const int PollVotersListed = 20;

        /// <summary>A cleaned copy of a requested poll, or a 400 explaining what is wrong with it.</summary>
        private static PollRec CleanPoll(PollRec raw)
        {
            string question = CleanText(raw.Question).Replace('\n', ' ').Replace('\t', ' ').Trim();
            if (question.Length == 0) throw new SocialException(400, "A poll needs a question.");
            if (question.Length > PollQuestionChars) throw new SocialException(400, "A poll question is " + PollQuestionChars + " characters at most.");
            var options = new List<string>();
            foreach (string o in raw.Options ?? new List<string>())
            {
                string t = CleanText(o).Replace('\n', ' ').Replace('\t', ' ').Trim();
                if (t.Length == 0) continue;
                if (t.Length > PollOptionChars) throw new SocialException(400, "A poll option is " + PollOptionChars + " characters at most.");
                if (options.Any(x => string.Equals(x, t, StringComparison.OrdinalIgnoreCase))) throw new SocialException(400, "Poll options must differ.");
                options.Add(t);
            }
            if (options.Count < 2) throw new SocialException(400, "A poll needs at least two options.");
            if (options.Count > MaxPollOptions) throw new SocialException(400, "A poll has " + MaxPollOptions + " options at most.");
            return new PollRec { Question = question, Options = options, Votes = new Dictionary<string, int>() };
        }

        /// <summary>Counts per option, a few voter names, and <paramref name="viewer"/>'s own pick (-1 for none).</summary>
        private object PollView(PollRec p, string viewer)
        {
            Dictionary<string, int> votes = p.Votes ?? new Dictionary<string, int>();
            var options = p.Options.Select((text, i) =>
            {
                List<string> who = votes.Where(kv => kv.Value == i).Select(kv => kv.Key).OrderBy(k => k, StringComparer.Ordinal).ToList();
                return (object)new { text, votes = who.Count, voters = who.Take(PollVotersListed).Select(Display).ToList() };
            }).ToList();
            int mine = viewer.Length > 0 && votes.TryGetValue(viewer, out int v) ? v : -1;
            return new { question = p.Question, options, total = votes.Count, mine };
        }

        /// <summary>Vote for option <paramref name="option"/> (0-based); -1 takes the vote back. Voting again moves the vote.</summary>
        public object Vote(string meName, string convId, long messageId, int option)
        {
            lock (_gate)
            {
                string me = Norm(meName);
                ConversationRec c = ConvFor(me, convId);
                MessageRec? m = ListOf(convId).FirstOrDefault(x => x.Id == messageId);
                if (m is null || m.DeletedAt > 0 || m.Poll is null) throw new SocialException(404, "That poll was not found.");
                if (option < -1 || option >= m.Poll.Options.Count) throw new SocialException(400, "That option isn't on the poll.");
                _messageLimit.Hit(me, "You are voting too fast.");
                m.Poll.Votes ??= new Dictionary<string, int>();
                if (option < 0) m.Poll.Votes.Remove(me);
                else m.Poll.Votes[me] = option;
                _messages.Put(m.Id.ToString(CultureInfo.InvariantCulture), m);
                foreach (string member in c.Members.Distinct())
                    Notify(member, new { type = "poll", convId, messageId = m.Id, poll = PollView(m.Poll, member) });
                return new { convId, messageId = m.Id, poll = PollView(m.Poll, me) };
            }
        }
    }
}
