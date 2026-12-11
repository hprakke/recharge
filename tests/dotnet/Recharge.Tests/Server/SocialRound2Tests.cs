using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>
/// Round 2 social features: polls (E5), server events (E6), blocking (E8) and custom status (E9), on a throwaway data folder.
/// </summary>
public sealed class SocialRound2Tests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-round2-test-" + Guid.NewGuid().ToString("N"));
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);
    private SocialService _s;
    private readonly string _server;
    private readonly string _channel;
    private readonly List<(string User, JsonElement Payload)> _pushes = new();

    public SocialRound2Tests()
    {
        _s = Open();
        foreach (string n in new[] { "owner", "mod", "member", "other", "Stranger" }) _s.Remember(n);
        JsonElement view = J(_s.CreateServer("owner", "Test"));
        _server = view.GetProperty("id").GetString()!;
        _channel = view.GetProperty("channels")[0].GetProperty("id").GetString()!;
        foreach (string n in new[] { "mod", "member", "other" }) _s.AddServerMember("owner", _server, n);
        string role = J(_s.CreateRole("owner", _server, "Mods", "", admin: false, moderator: true)).GetProperty("id").GetString()!;
        _s.SetMemberRoles("owner", _server, "mod", new[] { role });
    }

    private SocialService Open()
    {
        var s = new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));
        s.Push += (user, payload) => _pushes.Add((user, J(payload)));
        return s;
    }

    public void Dispose()
    {
        _s.Dispose();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private static JsonElement J(object o) => JsonDocument.Parse(JsonSerializer.Serialize(o)).RootElement.Clone();
    private static int Status(Action a) { try { a(); return 200; } catch (SocialException e) { return e.Status; } }
    private static PollRec Poll(string q, params string[] options) => new PollRec { Question = q, Options = options.ToList() };

    private void Befriend(string a, string b)
    {
        _s.RequestFriend(a, b);
        _s.Accept(b, a);
    }

    private JsonElement MessageIn(string who, string conv, long id) =>
        J(_s.Messages(who, conv, 0, 50)).GetProperty("messages").EnumerateArray().First(m => m.GetProperty("id").GetInt64() == id);

    // ---- E5 polls ----

    [Fact]
    public void Poll_counts_one_vote_each_which_can_change_and_be_taken_back()
    {
        JsonElement sent = J(_s.Send("member", _channel, "", null, poll: Poll(" Best map? ", "Cliffside", "Dunes", " ", "Caves")));
        long id = sent.GetProperty("id").GetInt64();
        JsonElement poll = sent.GetProperty("poll");
        Assert.Equal("Best map?", poll.GetProperty("question").GetString());
        Assert.Equal(new[] { "Cliffside", "Dunes", "Caves" }, poll.GetProperty("options").EnumerateArray().Select(o => o.GetProperty("text").GetString()));

        _s.Vote("member", _channel, id, 0);
        _s.Vote("other", _channel, id, 0);
        _pushes.Clear();
        JsonElement r = J(_s.Vote("member", _channel, id, 2));   // changes the vote, not a second one
        Assert.Equal(2, r.GetProperty("poll").GetProperty("total").GetInt32());
        Assert.Equal(2, r.GetProperty("poll").GetProperty("mine").GetInt32());
        Assert.Equal(new[] { 1, 0, 1 }, r.GetProperty("poll").GetProperty("options").EnumerateArray().Select(o => o.GetProperty("votes").GetInt32()));

        // live: every member gets the counts with their own pick
        var pushes = _pushes.Where(p => p.Payload.GetProperty("type").GetString() == "poll").ToList();
        Assert.Equal(new[] { "member", "mod", "other", "owner" }, pushes.Select(p => p.User).OrderBy(x => x));
        Assert.Equal(0, pushes.First(p => p.User == "other").Payload.GetProperty("poll").GetProperty("mine").GetInt32());
        Assert.Equal(-1, pushes.First(p => p.User == "owner").Payload.GetProperty("poll").GetProperty("mine").GetInt32());

        _s.Vote("other", _channel, id, -1);
        JsonElement loaded = MessageIn("other", _channel, id).GetProperty("poll");
        Assert.Equal(1, loaded.GetProperty("total").GetInt32());
        Assert.Equal(-1, loaded.GetProperty("mine").GetInt32());
        Assert.Equal(2, MessageIn("member", _channel, id).GetProperty("poll").GetProperty("mine").GetInt32());
    }

    [Fact]
    public void Poll_rules_refuse_bad_polls_votes_and_dms()
    {
        Assert.Equal(400, Status(() => _s.Send("member", _channel, "", null, poll: Poll("", "a", "b"))));
        Assert.Equal(400, Status(() => _s.Send("member", _channel, "", null, poll: Poll("q", "only"))));
        Assert.Equal(400, Status(() => _s.Send("member", _channel, "", null, poll: Poll("q", "same", "SAME"))));
        Assert.Equal(400, Status(() => _s.Send("member", _channel, "", null, poll: Poll("q", Enumerable.Range(0, 11).Select(i => "o" + i).ToArray()))));
        Befriend("member", "other");
        Assert.Equal(400, Status(() => _s.Send("member", SocialService.DmId("member", "other"), "", null, poll: Poll("q", "a", "b"))));

        long id = J(_s.Send("member", _channel, "vote!", null, poll: Poll("q", "a", "b"))).GetProperty("id").GetInt64();
        Assert.Equal(400, Status(() => _s.Vote("other", _channel, id, 2)));
        Assert.Equal(404, Status(() => _s.Vote("Stranger", _channel, id, 0)));      // not a member
        long plain = J(_s.Send("member", _channel, "no poll", null)).GetProperty("id").GetInt64();
        Assert.Equal(404, Status(() => _s.Vote("other", _channel, plain, 0)));
        _s.Delete("member", _channel, id);
        Assert.Equal(404, Status(() => _s.Vote("other", _channel, id, 0)));          // deleted polls are gone
    }

    [Fact]
    public void Polls_work_in_groups_and_survive_a_restart()
    {
        Befriend("member", "other");
        string group = J(_s.CreateGroup("member", "Crew", new[] { "other" })).GetProperty("id").GetString()!;
        long id = J(_s.Send("member", group, "", null, poll: Poll("When?", "Now", "Later"))).GetProperty("id").GetInt64();
        _s.Vote("other", group, id, 1);
        _s.Dispose();
        _s = Open();
        JsonElement poll = MessageIn("other", group, id).GetProperty("poll");
        Assert.Equal(1, poll.GetProperty("mine").GetInt32());
        Assert.Equal("other", poll.GetProperty("options")[1].GetProperty("voters")[0].GetString());
    }

    [Fact]
    public void Old_messages_without_a_poll_still_load()
    {
        long id = J(_s.Send("member", _channel, "hello", null)).GetProperty("id").GetInt64();
        Assert.Equal(JsonValueKind.Null, MessageIn("member", _channel, id).GetProperty("poll").ValueKind);
    }

    // ---- E6 events ----

    [Fact]
    public void Events_are_listed_in_the_server_with_rsvps()
    {
        long start = _now.AddDays(2).ToUnixTimeMilliseconds();
        JsonElement ev = J(_s.CreateEvent("member", _server, "Race night", "Bring a skin", start));
        string id = ev.GetProperty("id").GetString()!;
        Assert.Equal("going", ev.GetProperty("mine").GetString());      // the author is going

        _s.Rsvp("other", _server, id, "maybe");
        _s.Rsvp("mod", _server, id, "going");
        _pushes.Clear();
        _s.Rsvp("mod", _server, id, "none");
        Assert.Contains(_pushes, p => p.User == "owner" && p.Payload.GetProperty("type").GetString() == "server");

        JsonElement listed = J(_s.Servers("other")).GetProperty("servers")[0].GetProperty("events")[0];
        Assert.Equal("Race night", listed.GetProperty("title").GetString());
        Assert.Equal(start, listed.GetProperty("start").GetInt64());
        Assert.Equal(new[] { "member" }, listed.GetProperty("going").EnumerateArray().Select(x => x.GetString()));
        Assert.Equal(new[] { "other" }, listed.GetProperty("maybe").EnumerateArray().Select(x => x.GetString()));
        Assert.Equal("maybe", listed.GetProperty("mine").GetString());
        Assert.Equal(400, Status(() => _s.Rsvp("other", _server, id, "sure")));
        Assert.Equal(404, Status(() => _s.Rsvp("Stranger", _server, id, "going")));
    }

    [Fact]
    public void Events_check_input_order_by_time_and_drop_off_after_they_end()
    {
        long soon = _now.AddHours(1).ToUnixTimeMilliseconds();
        Assert.Equal(400, Status(() => _s.CreateEvent("member", _server, "  ", "", soon)));
        Assert.Equal(400, Status(() => _s.CreateEvent("member", _server, "Past", "", _now.AddDays(-1).ToUnixTimeMilliseconds())));
        Assert.Equal(400, Status(() => _s.CreateEvent("member", _server, "Far", "", _now.AddYears(2).ToUnixTimeMilliseconds())));
        Assert.Equal(404, Status(() => _s.CreateEvent("Stranger", _server, "Mine", "", soon)));

        _s.CreateEvent("member", _server, "Later", "", _now.AddDays(3).ToUnixTimeMilliseconds());
        _s.CreateEvent("member", _server, "Sooner", "", soon);
        JsonElement events = J(_s.Events("owner", _server)).GetProperty("events");
        Assert.Equal(new[] { "Sooner", "Later" }, events.EnumerateArray().Select(e => e.GetProperty("title").GetString()));

        _now = _now.AddHours(8);   // "Sooner" started 7 h ago
        events = J(_s.Events("owner", _server)).GetProperty("events");
        Assert.Equal(new[] { "Later" }, events.EnumerateArray().Select(e => e.GetProperty("title").GetString()));
    }

    [Fact]
    public void Only_the_author_or_a_moderator_cancels_an_event()
    {
        long start = _now.AddDays(1).ToUnixTimeMilliseconds();
        string a = J(_s.CreateEvent("member", _server, "A", "", start)).GetProperty("id").GetString()!;
        string b = J(_s.CreateEvent("member", _server, "B", "", start)).GetProperty("id").GetString()!;
        Assert.Equal(403, Status(() => _s.DeleteEvent("other", _server, a)));
        _s.DeleteEvent("member", _server, a);
        _s.DeleteEvent("mod", _server, b);
        Assert.Equal(0, J(_s.Events("owner", _server)).GetProperty("events").GetArrayLength());
        Assert.Equal(404, Status(() => _s.DeleteEvent("member", _server, a)));
    }

    // ---- E8 blocking ----

    [Fact]
    public void Blocking_refuses_dms_and_friend_requests_hides_them_and_can_be_undone()
    {
        Befriend("member", "other");
        string dm = SocialService.DmId("member", "other");
        _s.Send("other", dm, "hi", null);
        _s.Block("member", "other");

        Assert.Equal(403, Status(() => _s.Send("other", dm, "still there?", null)));        // their DMs are refused
        Assert.Equal(403, Status(() => _s.Send("member", dm, "and mine", null)));
        Assert.Equal(404, Status(() => _s.RequestFriend("other", "member")));             // so are friend requests
        JsonElement lists = J(_s.Friends("member"));
        Assert.Equal(0, lists.GetProperty("friends").GetArrayLength());
        Assert.Equal("other", lists.GetProperty("blocked")[0].GetProperty("username").GetString());
        Assert.DoesNotContain(J(_s.Conversations("member")).GetProperty("conversations").EnumerateArray(), c => c.GetProperty("id").GetString() == dm);
        Assert.Equal(404, Status(() => _s.Messages("member", dm, 0, 10)));
        Assert.Equal(403, Status(() => _s.CreateGroup("other", "x", new[] { "member" })));

        _s.Unblock("member", "other");
        Assert.Equal(0, J(_s.Blocks("member")).GetProperty("blocked").GetArrayLength());
        Assert.Equal(200, Status(() => _s.RequestFriend("other", "member")));
        Assert.Equal(404, Status(() => _s.Unblock("member", "other")));
    }

    // ---- E9 custom status ----

    [Fact]
    public void Custom_status_shows_to_friends_and_members_until_it_expires()
    {
        Befriend("member", "other");
        _pushes.Clear();
        JsonElement mine = J(_s.PutSettings("member", null, null, "  Grinding\nspeedruns ", 3600));
        Assert.Equal("Grinding speedruns", mine.GetProperty("statusText").GetString());
        Assert.Equal(_now.AddHours(1).ToUnixTimeMilliseconds(), mine.GetProperty("statusExpires").GetInt64());
        Assert.Contains(_pushes, p => p.User == "other" && p.Payload.GetProperty("type").GetString() == "presence"
            && p.Payload.GetProperty("status").GetString() == "Grinding speedruns");

        Assert.Equal("Grinding speedruns", J(_s.Friends("other")).GetProperty("friends")[0].GetProperty("status").GetString());
        JsonElement member = J(_s.Servers("owner")).GetProperty("servers")[0].GetProperty("members").EnumerateArray()
            .First(m => m.GetProperty("username").GetString() == "member");
        Assert.Equal("Grinding speedruns", member.GetProperty("status").GetString());

        _now = _now.AddHours(2);
        Assert.Equal("", J(_s.Friends("other")).GetProperty("friends")[0].GetProperty("status").GetString());
        Assert.Equal("", J(_s.GetSettings("member")).GetProperty("statusText").GetString());
    }

    [Fact]
    public void Custom_status_can_be_cleared_kept_and_is_checked()
    {
        Befriend("member", "other");
        _s.PutSettings("member", null, null, "Back soon", 0);
        _now = _now.AddDays(40);
        Assert.Equal("Back soon", J(_s.Friends("other")).GetProperty("friends")[0].GetProperty("status").GetString());
        _s.PutSettings("member", allowStrangers: true, invisible: null);              // other settings leave it alone
        Assert.Equal("Back soon", J(_s.GetSettings("member")).GetProperty("statusText").GetString());
        _s.PutSettings("member", null, invisible: true);
        Assert.Equal("", J(_s.Friends("other")).GetProperty("friends")[0].GetProperty("status").GetString());   // hidden while invisible
        _s.PutSettings("member", null, invisible: false, statusText: "");
        Assert.Equal("", J(_s.GetSettings("member")).GetProperty("statusText").GetString());
        Assert.Equal(400, Status(() => _s.PutSettings("member", null, null, new string('x', 81), 0)));
        Assert.Equal(400, Status(() => _s.PutSettings("member", null, null, "ok", 31L * 24 * 3600)));
    }
}
