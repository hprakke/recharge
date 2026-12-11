using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>A16 / A17: chat lines and the followable view inside a co-editing room, on a local SocialServer with a fake hub.</summary>
public class AmpChatServerTests
{
    private static async Task<ClientWebSocket> Connect(int port, string user)
    {
        var ws = new ClientWebSocket();
        ws.Options.SetRequestHeader("Authorization", "Bearer " + FakeHub.TokenFor(user));
        await ws.ConnectAsync(new Uri("ws://127.0.0.1:" + port + "/ws"), CancellationToken.None);
        return ws;
    }

    private static Task Send(ClientWebSocket ws, object frame) =>
        ws.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(frame)), WebSocketMessageType.Text, true, CancellationToken.None);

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
    public void Chat_text_is_cleaned_and_capped()
    {
        Assert.Equal("", AmpRooms.CleanChat(null));
        Assert.Equal("", AmpRooms.CleanChat("   \n\t "));
        Assert.Equal("hi there", AmpRooms.CleanChat("  hi\nthere "));
        Assert.Equal(AmpRooms.MaxChatChars, AmpRooms.CleanChat(new string('x', 1000)).Length);
    }

    [Fact]
    public async Task Chat_and_view_reach_the_other_members_only()
    {
        string dir = Path.Combine(Path.GetTempPath(), "recharge-amp-chat-" + Guid.NewGuid().ToString("N"));
        using FakeHub hub = new FakeHub().AddUser("Ann").AddUser("Bob").AddUser("Eve").Start();
        var options = new SocialOptions { Port = 0, Host = "127.0.0.1", DataDir = dir, MessagesPerMinute = 1000 };
        using var server = new SocialServer(options, new HttpHubDirectory(hub.BaseUrl, options.AuthCache, options.Clock), new TestShareSigner("t"));
        server.Start();
        try
        {
            using var http = new HttpClient { BaseAddress = new Uri("http://127.0.0.1:" + server.Port) };
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/amp/rooms");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", FakeHub.TokenFor("Ann"));
            req.Content = new StringContent(JsonSerializer.Serialize(new { mapName = "Chat map" }), Encoding.UTF8, "application/json");
            var created = await http.SendAsync(req);
            Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
            string code = JsonDocument.Parse(await created.Content.ReadAsStringAsync()).RootElement.GetProperty("room").GetString()!;

            using ClientWebSocket ann = await Connect(server.Port, "Ann");
            using ClientWebSocket bob = await Connect(server.Port, "Bob");
            using ClientWebSocket eve = await Connect(server.Port, "Eve");
            await Send(ann, new { type = "amp.join", room = code });
            await Expect(ann, "amp.joined");
            await Send(bob, new { type = "amp.join", room = code });
            await Expect(bob, "amp.joined");

            // Eve is not in the room: her chat goes nowhere
            await Send(eve, new { type = "amp.chat", room = code, text = "let me in" });

            // a chat line from Bob reaches Ann, stamped with his name, cleaned
            await Send(bob, new { type = "amp.chat", room = code, text = "  look\nhere " });
            JsonElement chat = await Expect(ann, "amp.chat");
            Assert.Equal("Bob", chat.GetProperty("from").GetString());
            Assert.Equal("look here", chat.GetProperty("text").GetString());
            Assert.Equal(code, chat.GetProperty("room").GetString());

            // a cursor with a view carries it; Bob gets Ann's camera to follow
            await Send(ann, new { type = "amp.cursor", room = code, x = 10, y = 20, vx = 300, vy = 400, vz = 1.5 });
            JsonElement cur = await Expect(bob, "amp.cursor");
            Assert.Equal(300, cur.GetProperty("vx").GetDouble());
            Assert.Equal(400, cur.GetProperty("vy").GetDouble());
            Assert.Equal(1.5, cur.GetProperty("vz").GetDouble());

            // a plain cursor still works and has no view
            await Send(ann, new { type = "amp.cursor", room = code, x = 1, y = 2 });
            JsonElement plain = await Expect(bob, "amp.cursor");
            Assert.False(plain.TryGetProperty("vx", out _));

            // the next chat Ann sees is Ann-bound only from Bob (Eve's line never arrived)
            await Send(bob, new { type = "amp.chat", room = code, text = "second" });
            JsonElement second = await Expect(ann, "amp.chat");
            Assert.Equal("second", second.GetProperty("text").GetString());
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch (IOException) { }
        }
    }
}
