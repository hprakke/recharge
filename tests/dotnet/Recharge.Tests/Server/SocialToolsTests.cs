using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>
/// Search (S1), typing (S7), mark-all-read (S10), invites with expiry and use limits (S13, V9), mod-log filter (S18),
/// bulk delete (V7), warnings (V8) and store compaction (V6), on a throwaway data folder.
/// </summary>
public sealed class SocialToolsTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-tools-test-" + Guid.NewGuid().ToString("N"));
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);
    private readonly SocialService _s;
    private readonly string _server;
    private readonly string _channel;
    private readonly List<(string User, JsonElement Payload)> _pushes = new();

    public SocialToolsTests()
    {
        _s = new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));
        foreach (string n in new[] { "owner", "mod", "member", "other", "Stranger" }) _s.Remember(n);
        JsonElement view = J(_s.CreateServer("owner", "Test"));
        _server = view.GetProperty("id").GetString()!;
        _channel = view.GetProperty("channels")[0].GetProperty("id").GetString()!;
        foreach (string n in new[] { "mod", "member", "other" }) _s.AddServerMember("owner", _server, n);
        string role = J(_s.CreateRole("owner", _server, "Mods", "", admin: false, moderator: true)).GetProperty("id").GetString()!;
        _s.SetMemberRoles("owner", _server, "mod", new[] { role });
        _s.Push += (user, payload) => _pushes.Add((user, J(payload)));
    }

    public void Dispose()
    {
        _s.Dispose();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private static JsonElement J(object o) => JsonDocument.Parse(JsonSerializer.Serialize(o)).RootElement.Clone();
    private static int Status(Action a) { try { a(); return 200; } catch (SocialException e) { return e.Status; } }
    private long Say(string who, string text, string? conv = null) => J(_s.Send(who, conv ?? _channel, text, null)).GetProperty("id").GetInt64();

    // ---- S1 search ----

    [Fact]
    public void Search_matches_every_word_ignoring_case_newest_first()
    {
        long a = Say("member", "The Speedrun route is fast");
        Say("member", "unrelated");
        long b = Say("other", "new speedrun ROUTE found");
        long gone = Say("member", "speedrun route deleted");
        _s.Delete("member", _channel, gone);
        JsonElement r = J(_s.Search("owner", _channel, "route speedrun", 0, 10));
        Assert.Equal(new[] { b, a }, r.GetProperty("results").EnumerateArray().Select(m => m.GetProperty("id").GetInt64()));
        Assert.False(r.GetProperty("hasMore").GetBoolean());
        JsonElement page = J(_s.Search("owner", _channel, "speedrun", 0, 1));
        Assert.True(page.GetProperty("hasMore").GetBoolean());
        JsonElement next = J(_s.Search("owner", _channel, "speedrun", b, 1));
        Assert.Equal(a, next.GetProperty("results")[0].GetProperty("id").GetInt64());
        Assert.Equal(400, Status(() => _s.Search("owner", _channel, "  ", 0, 10)));
        Assert.Equal(404, Status(() => _s.Search("Stranger", _channel, "route", 0, 10)));   // not a member
    }

    // ---- S7 typing ----

    [Fact]
    public void Typing_reaches_the_other_members_only()
    {
        _pushes.Clear();
        _s.Typing("member", _channel);
        var typing = _pushes.Where(p => p.Payload.GetProperty("type").GetString() == "typing").ToList();
        Assert.Equal(new[] { "mod", "other", "owner" }, typing.Select(p => p.User).OrderBy(x => x));
        Assert.All(typing, p => Assert.Equal("member", p.Payload.GetProperty("username").GetString()));
        Assert.Equal(404, Status(() => _s.Typing("Stranger", _channel)));
    }

    // ---- S10 mark all read ----

    [Fact]
    public void Mark_all_read_clears_every_unread_count()
    {
        _s.PutSettings("member", allowStrangers: true, invisible: null);
        string dm = SocialService.DmId("other", "member");
        Say("other", "hi", dm);
        string group = J(_s.CreateGroup("owner", "G", new[] { "member" })).GetProperty("id").GetString()!;
        Say("owner", "hey group", group);
        Say("owner", "in the channel");
        Assert.Equal(2, J(_s.Conversations("member")).GetProperty("unread").GetInt32());
        _pushes.Clear();
        JsonElement r = J(_s.MarkAllRead("member"));
        Assert.Equal(3, r.GetProperty("marked").GetInt32());
        Assert.Equal(0, J(_s.Conversations("member")).GetProperty("unread").GetInt32());
        Assert.Contains(_pushes, p => p.User == "member" && p.Payload.GetProperty("type").GetString() == "read-all");
        Assert.Contains(_pushes, p => p.User == "other" && p.Payload.GetProperty("type").GetString() == "seen");
        Assert.Equal(0, J(_s.MarkAllRead("member")).GetProperty("marked").GetInt32());
    }

    // ---- S13 / V9 invites ----

    [Fact]
    public void Invites_join_count_uses_and_stop_at_the_limit()
    {
        Assert.Equal(403, Status(() => _s.CreateInvite("member", _server, 3600, 0)));
        Assert.Equal(400, Status(() => _s.CreateInvite("mod", _server, 1234, 0)));
        Assert.Equal(400, Status(() => _s.CreateInvite("mod", _server, 3600, 3)));
        string code = J(_s.CreateInvite("mod", _server, 3600, 1)).GetProperty("code").GetString()!;
        Assert.True(SocialService.IsInviteCode(code));
        JsonElement preview = J(_s.InvitePreview("stranger", code));
        Assert.Equal("Test", preview.GetProperty("name").GetString());
        Assert.False(preview.GetProperty("member").GetBoolean());
        J(_s.JoinByInvite("stranger", code));
        Assert.Contains(J(_s.Servers("stranger")).GetProperty("servers").EnumerateArray(), s => s.GetProperty("id").GetString() == _server);
        // used up: it's gone from the list and can't be used again
        Assert.Empty(J(_s.Invites("mod", _server)).GetProperty("invites").EnumerateArray());
        _s.RemoveServerMember("stranger", _server, "stranger");
        Assert.Equal(404, Status(() => _s.JoinByInvite("stranger", code)));
    }

    [Fact]
    public void Invites_expire_and_banned_users_cannot_use_them()
    {
        string code = J(_s.CreateInvite("mod", _server, 1800, 0)).GetProperty("code").GetString()!;
        string never = J(_s.CreateInvite("mod", _server, 0, 0)).GetProperty("code").GetString()!;
        JsonElement list = J(_s.Invites("mod", _server)).GetProperty("invites");
        Assert.Equal(2, list.GetArrayLength());
        _s.Moderate("mod", _server, "ban", "stranger", "no", 0);
        Assert.Equal(403, Status(() => _s.JoinByInvite("stranger", never)));
        _now += TimeSpan.FromMinutes(31);
        Assert.Equal(410, Status(() => _s.JoinByInvite("other", code)));          // member or not, it has run out
        Assert.Single(J(_s.Invites("mod", _server)).GetProperty("invites").EnumerateArray());
        // an existing member joining again uses nothing up
        J(_s.JoinByInvite("other", never));
        Assert.Equal(0, J(_s.Invites("mod", _server)).GetProperty("invites")[0].GetProperty("uses").GetInt32());
        _s.RevokeInvite("mod", _server, never);
        Assert.Equal(404, Status(() => _s.InvitePreview("other", never)));
    }

    // ---- S18 / V7 / V8 moderation ----

    [Fact]
    public void Warn_is_logged_pushed_and_shown_to_the_warned_member()
    {
        Assert.Equal(400, Status(() => _s.Moderate("mod", _server, "warn", "member", "", 0)));
        _pushes.Clear();
        _s.Moderate("mod", _server, "warn", "member", "Keep it civil", 0);
        Assert.Contains(_pushes, p => p.User == "member" && p.Payload.GetProperty("type").GetString() == "moderated"
            && p.Payload.GetProperty("action").GetString() == "warn" && p.Payload.GetProperty("reason").GetString() == "Keep it civil");
        JsonElement mine = J(_s.Servers("member")).GetProperty("servers")[0].GetProperty("warnings");
        Assert.Equal("Keep it civil", mine[0].GetProperty("reason").GetString());
        Assert.Empty(J(_s.Servers("other")).GetProperty("servers")[0].GetProperty("warnings").EnumerateArray());
        Assert.Equal(403, Status(() => _s.Moderate("mod", _server, "warn", "owner", "x", 0)));
    }

    [Fact]
    public void Purge_deletes_the_newest_messages_of_one_member_across_channels()
    {
        string second = J(_s.CreateChannel("owner", _server, "two", "text")).GetProperty("id").GetString()!;
        long m1 = Say("member", "1");
        long keep = Say("other", "not theirs");
        long m2 = Say("member", "2", second);
        long m3 = Say("member", "3");
        JsonElement r = J(_s.Moderate("mod", _server, "purge", "member", "spam", 0, 2));
        Assert.Equal(2, r.GetProperty("removed").GetInt32());
        JsonElement msgs = J(_s.Messages("owner", _channel, 0, 10)).GetProperty("messages");
        long Deleted(JsonElement list, long id) => list.EnumerateArray().First(m => m.GetProperty("id").GetInt64() == id).GetProperty("deletedAt").GetInt64();
        Assert.Equal(0, Deleted(msgs, m1));
        Assert.Equal(0, Deleted(msgs, keep));
        Assert.NotEqual(0, Deleted(msgs, m3));
        Assert.NotEqual(0, Deleted(J(_s.Messages("owner", second, 0, 10)).GetProperty("messages"), m2));
        Assert.Equal(403, Status(() => _s.Moderate("mod", _server, "purge", "owner", "", 0, 5)));
    }

    [Fact]
    public void Moderation_log_filters_by_action()
    {
        _s.Moderate("mod", _server, "timeout", "member", "x", 5);
        _s.Moderate("mod", _server, "warn", "other", "y", 0);
        _s.Moderate("mod", _server, "warn", "member", "z", 0);
        JsonElement warns = J(_s.ModerationLog("mod", _server, "warn")).GetProperty("log");
        Assert.Equal(2, warns.GetArrayLength());
        Assert.All(warns.EnumerateArray(), e => Assert.Equal("warn", e.GetProperty("action").GetString()));
        Assert.Equal(3, J(_s.ModerationLog("mod", _server)).GetProperty("log").GetArrayLength());
        Assert.Equal(3, J(_s.ModerationLog("mod", _server, "")).GetProperty("log").GetArrayLength());
    }

    // ---- V6 store compaction ----

    [Fact]
    public void Stores_drop_superseded_records_when_they_open()
    {
        string path = Path.Combine(_dir, "compact-test.jsonl");
        using (var store = new JsonlStore<UserRec>(path))
        {
            for (int i = 0; i < 5; i++) store.Put("a", new UserRec { Name = "A" + i });
            store.Put("b", new UserRec { Name = "B" });
            store.Remove("b");
        }
        Assert.Equal(7, File.ReadAllLines(path).Length);
        using (var store = new JsonlStore<UserRec>(path))
        {
            Assert.Equal("A4", store.Items["a"].Name);
            Assert.False(store.Items.ContainsKey("b"));
        }
        Assert.Single(File.ReadAllLines(path));
    }
}
