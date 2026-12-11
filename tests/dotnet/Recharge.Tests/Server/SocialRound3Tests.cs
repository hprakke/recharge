using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>Round 3 social (K7 server welcome message; K1-K3 server rules re-checked), on a throwaway data folder.</summary>
public sealed class SocialRound3Tests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-round3-test-" + Guid.NewGuid().ToString("N"));
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);
    private SocialService _s;
    private readonly string _server;
    private readonly string _channel;

    public SocialRound3Tests()
    {
        _s = Open();
        foreach (string n in new[] { "owner", "mod", "member", "newbie", "other" }) _s.Remember(n);
        JsonElement view = J(_s.CreateServer("owner", "Test"));
        _server = view.GetProperty("id").GetString()!;
        _channel = view.GetProperty("channels")[0].GetProperty("id").GetString()!;
        foreach (string n in new[] { "mod", "member" }) _s.AddServerMember("owner", _server, n);
        string role = J(_s.CreateRole("owner", _server, "Mods", "", admin: true, moderator: true)).GetProperty("id").GetString()!;
        _s.SetMemberRoles("owner", _server, "mod", new[] { role });
    }

    private SocialService Open() =>
        new SocialService(new SocialOptions { DataDir = _dir, Clock = () => _now, MessagesPerMinute = 1000 }, new TestShareSigner("t"));

    public void Dispose()
    {
        _s.Dispose();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private static JsonElement J(object o) => JsonDocument.Parse(JsonSerializer.Serialize(o)).RootElement.Clone();
    private static int Status(Action a) { try { a(); return 200; } catch (SocialException e) { return e.Status; } }
    private JsonElement ServerAs(string viewer) => J(_s.Servers(viewer)).GetProperty("servers").EnumerateArray().First(s => s.GetProperty("id").GetString() == _server);

    // ---- K7 welcome message ----

    [Fact]
    public void Only_the_owner_sets_the_welcome_message_and_every_member_sees_it()
    {
        Assert.Equal(403, Status(() => _s.SetWelcome("mod", _server, "hi")));      // an admin is not the owner
        Assert.Equal(403, Status(() => _s.SetWelcome("member", _server, "hi")));
        Assert.Equal(404, Status(() => _s.SetWelcome("other", _server, "hi")));    // not a member at all
        _s.SetWelcome("owner", _server, "  Welcome!\nRead #rules first.  ");
        Assert.Equal("Welcome!\nRead #rules first.", ServerAs("member").GetProperty("welcome").GetString());
        Assert.Equal(400, Status(() => _s.SetWelcome("owner", _server, new string('a', SocialService.WelcomeChars + 1))));
        _s.SetWelcome("owner", _server, "");
        Assert.Equal("", ServerAs("member").GetProperty("welcome").GetString());
    }

    [Fact]
    public void New_members_get_a_join_time_so_the_app_shows_the_welcome_once()
    {
        _now = _now.AddMinutes(5);
        string code = J(_s.CreateInvite("owner", _server, 0, 0)).GetProperty("code").GetString()!;
        _s.JoinByInvite("newbie", code);
        long joined = ServerAs("newbie").GetProperty("joinedAt").GetInt64();
        Assert.Equal(_now.ToUnixTimeMilliseconds(), joined);
        Assert.Equal(0, ServerAs("owner").GetProperty("joinedAt").GetInt64());     // the founder never "joined"
        Assert.True(ServerAs("member").GetProperty("joinedAt").GetInt64() > 0);    // added by an admin counts as joining
        _now = _now.AddMinutes(5);
        _s.JoinByInvite("newbie", code);                                           // already a member: unchanged
        Assert.Equal(joined, ServerAs("newbie").GetProperty("joinedAt").GetInt64());
        _s.RemoveServerMember("newbie", _server, "newbie");
        _s.AddServerMember("owner", _server, "newbie");                            // rejoining starts over
        Assert.Equal(_now.ToUnixTimeMilliseconds(), ServerAs("newbie").GetProperty("joinedAt").GetInt64());
    }

    [Fact]
    public void Welcome_survives_a_restart_and_old_server_rows_still_load()
    {
        _s.SetWelcome("owner", _server, "hello there");
        _s.Dispose();
        // an old row written before K7: no Welcome, no JoinedAt
        File.AppendAllText(Path.Combine(_dir, "servers.jsonl"),
            "{\"k\":\"sv:old\",\"v\":{\"Id\":\"sv:old\",\"Name\":\"Old\",\"Icon\":\"\",\"OwnerId\":\"owner\",\"Members\":[\"owner\",\"member\"],\"Created\":1}}\n");
        _s = Open();
        Assert.Equal("hello there", ServerAs("member").GetProperty("welcome").GetString());
        JsonElement old = J(_s.Servers("member")).GetProperty("servers").EnumerateArray().First(s => s.GetProperty("id").GetString() == "sv:old");
        Assert.Equal("", old.GetProperty("welcome").GetString());
        Assert.Equal(0, old.GetProperty("joinedAt").GetInt64());
        _s.SetWelcome("owner", "sv:old", "now set");                               // and it can be written again
        Assert.Equal("now set", J(_s.Servers("member")).GetProperty("servers").EnumerateArray().First(s => s.GetProperty("id").GetString() == "sv:old").GetProperty("welcome").GetString());
    }

    // ---- K1-K3: the round 1 server rules still hold ----

    [Fact]
    public void Search_pins_and_slow_mode_are_server_enforced()
    {
        _s.Send("member", _channel, "speedrun route one", null);
        _s.Send("member", _channel, "nothing here", null);
        JsonElement hits = J(_s.Search("member", _channel, "ROUTE speedrun", 0, 10)).GetProperty("results");
        Assert.Single(hits.EnumerateArray());
        Assert.Equal(404, Status(() => _s.Search("other", _channel, "route", 0, 10)));
        long id = hits[0].GetProperty("id").GetInt64();
        Assert.Equal(403, Status(() => _s.SetPinned("member", _channel, id, true)));
        _s.SetPinned("mod", _channel, id, true);
        _s.UpdateChannel("mod", _server, _channel, null, null, null, slowMode: 30);
        _now = _now.AddMinutes(1);
        _s.Send("member", _channel, "one", null);
        Assert.Equal(429, Status(() => _s.Send("member", _channel, "two", null)));
        _s.Send("mod", _channel, "mods are exempt", null);
        _now = _now.AddSeconds(31);
        _s.Send("member", _channel, "two", null);
    }
}
