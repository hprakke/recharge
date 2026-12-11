using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>Pins, slow mode, the word filter and announcement channels (S2, S4, S5, S20), on a throwaway data folder.</summary>
public sealed class ChannelRulesTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-rules-test-" + Guid.NewGuid().ToString("N"));
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);
    private readonly SocialService _s;
    private readonly string _server;
    private readonly string _channel;
    private readonly List<(string User, JsonElement Payload)> _pushes = new();

    public ChannelRulesTests()
    {
        _s = new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));
        foreach (string n in new[] { "owner", "mod", "member", "other" }) _s.Remember(n);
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
    private long Say(string who, string text) => J(_s.Send(who, _channel, text, null)).GetProperty("id").GetInt64();
    private JsonElement Channel(string viewer) =>
        J(_s.Servers(viewer)).GetProperty("servers")[0].GetProperty("channels").EnumerateArray().First(c => c.GetProperty("id").GetString() == _channel);

    // ---- S2 pins ----

    [Fact]
    public void Moderators_pin_and_unpin_members_cannot()
    {
        long a = Say("member", "first");
        long b = Say("member", "second");
        Assert.Equal(403, Status(() => _s.SetPinned("member", _channel, a, true)));
        _s.SetPinned("mod", _channel, a, true);
        _s.SetPinned("mod", _channel, b, true);
        Assert.Equal(new[] { a, b }, Channel("member").GetProperty("pins").EnumerateArray().Select(e => e.GetInt64()));
        JsonElement pins = J(_s.Pins("member", _channel)).GetProperty("pins");
        Assert.Equal(new[] { b, a }, pins.EnumerateArray().Select(p => p.GetProperty("id").GetInt64()));   // newest pin first
        _s.SetPinned("mod", _channel, a, false);
        Assert.Equal(new[] { b }, Channel("member").GetProperty("pins").EnumerateArray().Select(e => e.GetInt64()));
    }

    [Fact]
    public void Deleting_a_pinned_message_unpins_it_and_dms_have_no_pins()
    {
        long a = Say("member", "pin me");
        _s.SetPinned("mod", _channel, a, true);
        _s.Delete("member", _channel, a);
        Assert.Empty(Channel("member").GetProperty("pins").EnumerateArray());
        Assert.Equal(404, Status(() => _s.SetPinned("mod", _channel, a, true)));   // a tombstone can't be pinned
        Assert.Equal(400, Status(() => _s.Pins("member", SocialService.DmId("member", "other"))));
    }

    // ---- S4 slow mode ----

    [Fact]
    public void Slow_mode_makes_members_wait_and_says_how_long()
    {
        Assert.Equal(403, Status(() => _s.UpdateChannel("member", _server, _channel, null, null, null, null, slowMode: 30)));
        _s.UpdateChannel("mod", _server, _channel, null, null, null, null, slowMode: 30);
        Assert.Equal(30, Channel("member").GetProperty("slowMode").GetInt32());
        Say("member", "one");
        _now += TimeSpan.FromSeconds(10);
        var e = Assert.Throws<SocialException>(() => Say("member", "two"));
        Assert.Equal(429, e.Status);
        Assert.Equal(20, e.RetryAfter);
        Assert.Contains("20 s", e.Message);
        Say("other", "someone else is not held up");
        Say("mod", "moderators are exempt");
        Say("mod", "twice");
        _now += TimeSpan.FromSeconds(21);
        Assert.Equal(200, Status(() => Say("member", "two")));
    }

    [Fact]
    public void Slow_mode_change_is_logged_and_clamped()
    {
        _s.UpdateChannel("mod", _server, _channel, null, null, null, null, slowMode: 999999);
        Assert.Equal(SocialService.MaxSlowModeSeconds, Channel("owner").GetProperty("slowMode").GetInt32());
        JsonElement log = J(_s.ModerationLog("mod", _server, "slowmode")).GetProperty("log");
        Assert.Single(log.EnumerateArray());
        // name/topic changes still need an admin, even for a moderator
        Assert.Equal(403, Status(() => _s.UpdateChannel("mod", _server, _channel, "renamed", null, null)));
    }

    // ---- S5 word filter ----

    [Fact]
    public void Block_mode_refuses_whole_word_matches_only()
    {
        Assert.Equal(403, Status(() => _s.SetWordFilter("member", _server, new[] { "darn" }, null)));
        _s.SetWordFilter("mod", _server, new[] { "  Darn ", "heck it" }, "block");
        Assert.Equal(400, Status(() => Say("member", "well DARN.")));
        Assert.Equal(400, Status(() => Say("member", "oh heck it")));
        Assert.Equal(200, Status(() => Say("member", "darnation is fine")));      // not a whole word
        long ok = Say("member", "clean");
        Assert.Equal(400, Status(() => _s.Edit("member", _channel, ok, "darn")));  // edits are filtered too
    }

    [Fact]
    public void Mask_mode_stars_matches_out()
    {
        _s.SetWordFilter("mod", _server, new[] { "darn" }, "mask");
        JsonElement sent = J(_s.Send("member", _channel, "Darn it, darn!", null));
        Assert.Equal("**** it, ****!", sent.GetProperty("text").GetString());
    }

    [Fact]
    public void Filter_list_is_shown_to_moderators_only()
    {
        _s.SetWordFilter("mod", _server, new[] { "darn" }, null);
        JsonElement mod = J(_s.Servers("mod")).GetProperty("servers")[0];
        JsonElement member = J(_s.Servers("member")).GetProperty("servers")[0];
        Assert.Equal("darn", mod.GetProperty("filter").GetProperty("words")[0].GetString());
        Assert.Equal("block", mod.GetProperty("filter").GetProperty("mode").GetString());
        Assert.Equal(JsonValueKind.Null, member.GetProperty("filter").ValueKind);
        Assert.Equal(400, Status(() => _s.SetWordFilter("mod", _server, null, "shout")));
        Assert.Equal(400, Status(() => _s.SetWordFilter("mod", _server, new[] { new string('x', 41) }, null)));
    }

    [Fact]
    public void Dms_are_not_filtered()
    {
        _s.SetWordFilter("mod", _server, new[] { "darn" }, "block");
        _s.PutSettings("other", allowStrangers: true, invisible: null);
        Assert.Equal(200, Status(() => _s.Send("member", SocialService.DmId("member", "other"), "darn", null)));
    }

    // ---- S20 announcement channels ----

    [Fact]
    public void Announcement_channels_take_posts_from_moderators_only()
    {
        string news = J(_s.CreateChannel("owner", _server, "news", "announcement")).GetProperty("id").GetString()!;
        JsonElement ch = J(_s.Servers("member")).GetProperty("servers")[0].GetProperty("channels").EnumerateArray().First(c => c.GetProperty("id").GetString() == news);
        Assert.True(ch.GetProperty("announce").GetBoolean());
        Assert.Equal("text", ch.GetProperty("kind").GetString());
        Assert.Equal(403, Status(() => _s.Send("member", news, "hi", null)));
        Assert.Equal(200, Status(() => _s.Send("mod", news, "Patch notes", null)));
        long id = J(_s.Messages("member", news, 0, 10)).GetProperty("messages")[0].GetProperty("id").GetInt64();
        Assert.Equal(200, Status(() => _s.React("member", news, id, "👍")));   // everyone can still react
        // an admin can turn an existing channel into one
        _s.UpdateChannel("owner", _server, _channel, null, null, null, null, announce: true);
        Assert.Equal(403, Status(() => Say("member", "nope")));
    }

    [Fact]
    public void Old_channel_rows_read_with_the_rules_off()
    {
        Say("member", "before restart");
        _s.Dispose();
        using var again = new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));
        JsonElement ch = J(again.Servers("member")).GetProperty("servers")[0].GetProperty("channels")[0];
        Assert.Equal(0, ch.GetProperty("slowMode").GetInt32());
        Assert.False(ch.GetProperty("announce").GetBoolean());
        Assert.Empty(ch.GetProperty("pins").EnumerateArray());
    }
}
