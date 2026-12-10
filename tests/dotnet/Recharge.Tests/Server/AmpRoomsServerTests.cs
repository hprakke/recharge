using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

/// <summary>#29/#30 end to end: a local SocialServer on a fake hub (never the real one), two socket clients in one room.</summary>
public class AmpRoomsServerTests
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

    /// <summary>Read frames until one of the wanted type arrives (other pushes, like presence, are skipped).</summary>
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
    public async Task Two_editors_share_edits_snapshot_and_authors()
    {
        string dir = Path.Combine(Path.GetTempPath(), "recharge-amp-test-" + Guid.NewGuid().ToString("N"));
        using FakeHub hub = new FakeHub().AddUser("Ann").AddUser("Bob").Start();
        var options = new SocialOptions { Port = 0, Host = "127.0.0.1", DataDir = dir, MessagesPerMinute = 1000 };
        using var server = new SocialServer(options, new HttpHubDirectory(hub.BaseUrl, options.AuthCache, options.Clock), new TestShareSigner("t"));
        server.Start();
        try
        {
            using var http = new HttpClient { BaseAddress = new Uri("http://127.0.0.1:" + server.Port) };
            HttpRequestMessage Req(HttpMethod m, string path, string user, object? body = null)
            {
                var req = new HttpRequestMessage(m, path);
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", FakeHub.TokenFor(user));
                if (body is not null) req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
                return req;
            }

            // Ann opens a room and uploads her map
            var created = await http.SendAsync(Req(HttpMethod.Post, "/api/amp/rooms", "Ann", new { mapName = "Co map" }));
            Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
            string code = JsonDocument.Parse(await created.Content.ReadAsStringAsync()).RootElement.GetProperty("room").GetString()!;
            Assert.True(AmpRooms.IsCode(code));
            var put = await http.SendAsync(Req(HttpMethod.Put, "/api/amp/rooms/" + code + "/snapshot", "Ann", new { map = "{\"name\":\"Co map\"}" }));
            Assert.True(put.IsSuccessStatusCode);

            // Bob can't read it before joining
            var early = await http.SendAsync(Req(HttpMethod.Get, "/api/amp/rooms/" + code + "/snapshot", "Bob"));
            Assert.Equal(404, (int)early.StatusCode);

            using ClientWebSocket ann = await Connect(server.Port, "Ann");
            using ClientWebSocket bob = await Connect(server.Port, "Bob");
            await Send(ann, new { type = "amp.join", room = code });
            await Expect(ann, "amp.joined");
            await Send(bob, new { type = "amp.join", room = code });
            await Expect(bob, "amp.joined");
            JsonElement roster = await Expect(ann, "amp.roster");
            while (roster.GetProperty("members").GetArrayLength() < 2) roster = await Expect(ann, "amp.roster");

            // now Bob reads the snapshot
            var snap = await http.SendAsync(Req(HttpMethod.Get, "/api/amp/rooms/" + code + "/snapshot", "Bob"));
            Assert.Contains("Co map", await snap.Content.ReadAsStringAsync());

            // Bob's edit reaches Ann, stamped with his name, and makes him an author
            await Send(bob, new { type = "amp.ops", room = code, ops = new object[] { new { l = "blocks", k = "1,2", v = "plate" } } });
            JsonElement ops = await Expect(ann, "amp.ops");
            Assert.Equal("Bob", ops.GetProperty("from").GetString());
            Assert.Equal("1,2", ops.GetProperty("ops")[0].GetProperty("k").GetString());
            JsonElement after = await Expect(ann, "amp.roster");
            Assert.Contains("Bob", after.GetProperty("authors").EnumerateArray().Select(a => a.GetString()));

            // cursors relay too
            await Send(ann, new { type = "amp.cursor", room = code, x = 10, y = 20 });
            JsonElement cur = await Expect(bob, "amp.cursor");
            Assert.Equal("Ann", cur.GetProperty("from").GetString());

            // only the host ends the room; members hear it
            var bobClose = await http.SendAsync(Req(HttpMethod.Delete, "/api/amp/rooms/" + code, "Bob"));
            Assert.Equal(403, (int)bobClose.StatusCode);
            var annClose = await http.SendAsync(Req(HttpMethod.Delete, "/api/amp/rooms/" + code, "Ann"));
            Assert.True(annClose.IsSuccessStatusCode);
            await Expect(bob, "amp.closed");
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch (IOException) { }
        }
    }
}
