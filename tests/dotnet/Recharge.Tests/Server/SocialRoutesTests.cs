using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>
/// The HTTP/WebSocket front for the new routes, end to end on a local SocialServer and a fake hub (never the real one):
/// health counts (V5), retry-after on slow mode over HTTP and the socket (V1, S4), invites and typing pushes.
/// </summary>
public sealed class SocialRoutesTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "recharge-routes-test-" + Guid.NewGuid().ToString("N"));
    private readonly FakeHub _hub;
    private readonly SocialServer _server;
    private readonly HttpClient _http;

    public SocialRoutesTests()
    {
        _hub = new FakeHub().AddUser("Ann").AddUser("Bob").Start();
        var options = new SocialOptions { Port = 0, Host = "127.0.0.1", DataDir = _dir, MessagesPerMinute = 1000 };
        _server = new SocialServer(options, new HttpHubDirectory(_hub.BaseUrl, options.AuthCache, options.Clock), new TestShareSigner("t"));
        _server.Start();
        _http = new HttpClient { BaseAddress = new Uri("http://127.0.0.1:" + _server.Port) };
    }

    public void Dispose()
    {
        _http.Dispose();
        _server.Dispose();
        _hub.Dispose();
        try { Directory.Delete(_dir, true); } catch (IOException) { }
    }

    private HttpRequestMessage Req(HttpMethod m, string path, string user, object? body = null)
    {
        var req = new HttpRequestMessage(m, path);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", FakeHub.TokenFor(user));
        if (body is not null) req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        return req;
    }

    private async Task<(int Status, JsonElement Body)> Call(HttpMethod m, string path, string user, object? body = null)
    {
        HttpResponseMessage res = await _http.SendAsync(Req(m, path, user, body));
        string text = await res.Content.ReadAsStringAsync();
        return ((int)res.StatusCode, text.Length > 0 ? JsonDocument.Parse(text).RootElement.Clone() : default);
    }

    private static async Task<JsonElement> Expect(ClientWebSocket ws, string type)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var buffer = new byte[64 * 1024];
        while (true)
        {
            using var ms = new MemoryStream();
            WebSocketReceiveResult r;
            do { r = await ws.ReceiveAsync(buffer, cts.Token); ms.Write(buffer, 0, r.Count); } while (!r.EndOfMessage);
            JsonElement e = JsonDocument.Parse(ms.ToArray()).RootElement.Clone();
            if (e.TryGetProperty("type", out JsonElement t) && t.GetString() == type) return e;
        }
    }

    [Fact]
    public async Task Health_reports_uptime_and_counts_without_a_login()
    {
        HttpResponseMessage res = await _http.GetAsync("/api/health");
        JsonElement body = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        Assert.True(body.GetProperty("ok").GetBoolean());
        Assert.True(body.GetProperty("uptimeSeconds").GetInt64() >= 0);
        Assert.Equal(0, body.GetProperty("connections").GetInt32());
        Assert.True(body.GetProperty("counts").TryGetProperty("messages", out _));
    }

    [Fact]
    public async Task Slow_mode_refusals_carry_retry_after_over_http_and_the_socket()
    {
        (int _, JsonElement server) = await Call(HttpMethod.Post, "/api/servers", "Ann", new { name = "Club" });
        string sid = server.GetProperty("id").GetString()!;
        string ch = server.GetProperty("channels")[0].GetProperty("id").GetString()!;
        // Bob joins with an invite (one use, an hour)
        (int made, JsonElement invite) = await Call(HttpMethod.Post, "/api/servers/" + sid + "/invites", "Ann", new { expiresIn = 3600, maxUses = 1 });
        Assert.Equal(200, made);
        string code = invite.GetProperty("code").GetString()!;
        Assert.Equal(200, (await Call(HttpMethod.Post, "/api/invites/" + code + "/join", "Bob")).Status);
        Assert.Equal(404, (await Call(HttpMethod.Get, "/api/invites/" + code, "Bob")).Status);   // used up
        Assert.Equal(200, (await Call(HttpMethod.Patch, "/api/servers/" + sid + "/channels/" + Uri.EscapeDataString(ch), "Ann", new { slowMode = 60 })).Status);

        Assert.Equal(200, (await Call(HttpMethod.Post, "/api/conversations/" + Uri.EscapeDataString(ch) + "/messages", "Bob", new { text = "one" })).Status);
        (int status, JsonElement err) = await Call(HttpMethod.Post, "/api/conversations/" + Uri.EscapeDataString(ch) + "/messages", "Bob", new { text = "two" });
        Assert.Equal(429, status);
        Assert.True(err.GetProperty("retry_after").GetDouble() > 0);

        using var bob = new ClientWebSocket();
        bob.Options.SetRequestHeader("Authorization", "Bearer " + FakeHub.TokenFor("Bob"));
        await bob.ConnectAsync(new Uri("ws://127.0.0.1:" + _server.Port + "/ws"), CancellationToken.None);
        using var ann = new ClientWebSocket();
        ann.Options.SetRequestHeader("Authorization", "Bearer " + FakeHub.TokenFor("Ann"));
        await ann.ConnectAsync(new Uri("ws://127.0.0.1:" + _server.Port + "/ws"), CancellationToken.None);
        await Expect(ann, "hello");

        await bob.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { type = "send", convId = ch, text = "three", @ref = "r1" })), WebSocketMessageType.Text, true, CancellationToken.None);
        JsonElement frame = await Expect(bob, "error");
        Assert.Equal(429, frame.GetProperty("status").GetInt32());
        Assert.True(frame.GetProperty("retryAfter").GetDouble() > 0);

        // typing over the socket reaches Ann
        await bob.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { type = "typing", convId = ch })), WebSocketMessageType.Text, true, CancellationToken.None);
        JsonElement typing = await Expect(ann, "typing");
        Assert.Equal("Bob", typing.GetProperty("username").GetString());
        Assert.Equal(ch, typing.GetProperty("convId").GetString());

        JsonElement health = JsonDocument.Parse(await _http.GetStringAsync("/api/health")).RootElement;
        Assert.Equal(2, health.GetProperty("connectedUsers").GetInt32());
    }
}
