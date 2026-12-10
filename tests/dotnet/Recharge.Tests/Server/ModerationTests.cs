using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>#27: server moderation rules on a throwaway data folder.</summary>
public sealed class ModerationTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-mod-test-" + Guid.NewGuid().ToString("N"));
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
    private readonly SocialService _s;
    private readonly string _server;
    private readonly string _channel;

    public ModerationTests()
    {
        _s = new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));
        foreach (string n in new[] { "owner", "mod", "member", "other" }) _s.Remember(n);
        JsonElement view = J(_s.CreateServer("owner", "Test"));
        _server = view.GetProperty("id").GetString()!;
        _channel = view.GetProperty("channels")[0].GetProperty("id").GetString()!;
        foreach (string n in new[] { "mod", "member", "other" }) _s.AddServerMember("owner", _server, n);
        string role = J(_s.CreateRole("owner", _server, "Mods", "#41f88d", admin: false, moderator: true)).GetProperty("id").GetString()!;
        _s.SetMemberRoles("owner", _server, "mod", new[] { role });
    }

    public void Dispose()
    {
        _s.Dispose();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private static JsonElement J(object o) => JsonDocument.Parse(JsonSerializer.Serialize(o)).RootElement.Clone();
    private static int Status(Action a) { try { a(); return 200; } catch (SocialException e) { return e.Status; } }

    [Fact]
    public void Moderator_flag_shows_on_roles_and_members()
    {
        JsonElement view = J(_s.Servers("mod"));
        string text = view.ToString();
        Assert.Contains("\"moderate\":true", text.Replace(" ", ""));
    }

    [Fact]
    public void Members_cannot_moderate_and_nobody_touches_the_owner()
    {
        Assert.Equal(403, Status(() => _s.Moderate("member", _server, "kick", "other", "", 0)));
        Assert.Equal(403, Status(() => _s.Moderate("mod", _server, "ban", "owner", "", 0)));
        Assert.Equal(403, Status(() => _s.Moderate("mod", _server, "kick", "mod", "", 0)));
    }

    [Fact]
    public void Kick_removes_and_ban_keeps_them_out_until_unbanned()
    {
        _s.Moderate("mod", _server, "kick", "member", "spam", 0);
        _s.AddServerMember("owner", _server, "member");      // a kick is not a ban
        _s.Moderate("mod", _server, "ban", "member", "again", 0);
        Assert.Equal(403, Status(() => _s.AddServerMember("owner", _server, "member")));
        _s.Moderate("mod", _server, "unban", "member", "", 0);
        Assert.Equal(200, Status(() => _s.AddServerMember("owner", _server, "member")));
    }

    [Fact]
    public void Timeout_blocks_sending_until_it_runs_out()
    {
        _s.Moderate("mod", _server, "timeout", "member", "cool off", 10);
        Assert.Equal(403, Status(() => _s.Send("member", _channel, "hi", null)));
        _now += TimeSpan.FromMinutes(11);
        Assert.Equal(200, Status(() => _s.Send("member", _channel, "hi", null)));
    }

    [Fact]
    public void Moderators_delete_members_messages_but_not_the_owners()
    {
        long memberMsg = J(_s.Send("member", _channel, "bad", null)).GetProperty("id").GetInt64();
        long ownerMsg = J(_s.Send("owner", _channel, "hello", null)).GetProperty("id").GetInt64();
        Assert.Equal(200, Status(() => _s.Delete("mod", _channel, memberMsg)));
        Assert.Equal(403, Status(() => _s.Delete("mod", _channel, ownerMsg)));
        Assert.Equal(403, Status(() => _s.Delete("other", _channel, ownerMsg)));
    }

    [Fact]
    public void Every_action_is_logged_for_moderators_only()
    {
        _s.Moderate("mod", _server, "timeout", "member", "x", 5);
        _s.Moderate("mod", _server, "ban", "other", "y", 0);
        JsonElement log = J(_s.ModerationLog("mod", _server));
        Assert.Equal(new[] { "ban", "timeout" }, log.GetProperty("log").EnumerateArray().Select(e => e.GetProperty("action").GetString()));
        Assert.Single(log.GetProperty("bans").EnumerateArray());
        Assert.Equal(403, Status(() => _s.ModerationLog("member", _server)));
    }
}
