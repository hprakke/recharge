using Recharge.Server;
using Xunit;

namespace Recharge.Tests.Server;

public class AmpRoomsTests
{
    private DateTimeOffset _now = new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
    private AmpRooms New() => new AmpRooms(() => _now);

    [Fact]
    public void Codes_are_valid_and_unguessable_shape()
    {
        string code = AmpRooms.NewCode();
        Assert.True(AmpRooms.IsCode(code));
        Assert.False(AmpRooms.IsCode("short"));
        Assert.False(AmpRooms.IsCode("ABCDEFGHI0")); // 0 is not in the alphabet
        Assert.False(AmpRooms.IsCode(null));
    }

    [Fact]
    public void Join_relay_and_roster()
    {
        var rooms = New();
        string code = rooms.Create("Host", "My map")!;
        Assert.Equal(AmpRooms.JoinResult.Ok, rooms.Join(code, 1, "Host"));
        Assert.Equal(AmpRooms.JoinResult.Ok, rooms.Join(code, 2, "Guest"));
        Assert.Equal(new[] { 2 }, rooms.Relay(code, 1, isEdit: true));
        Assert.Equal(new[] { 1 }, rooms.Relay(code, 2, isEdit: false));
        var roster = rooms.RosterOf(code)!;
        Assert.Equal(new[] { "Host", "Guest" }, roster.Members);
        // a cursor isn't an edit: Guest is not an author yet
        Assert.Equal(new[] { "Host" }, roster.Authors);
        rooms.Relay(code, 2, isEdit: true);
        Assert.Equal(new[] { "Host", "Guest" }, rooms.RosterOf(code)!.Authors);
    }

    [Fact]
    public void Outsiders_cannot_relay_or_read()
    {
        var rooms = New();
        string code = rooms.Create("Host", "")!;
        rooms.Join(code, 1, "Host");
        Assert.Null(rooms.Relay(code, 99, isEdit: true));
        Assert.True(rooms.PutSnapshot(code, "Host", "{}") > 0);
        Assert.Null(rooms.GetSnapshot(code, "Stranger"));
        Assert.Equal(-1, rooms.PutSnapshot(code, "Stranger", "{}"));
        Assert.Equal(AmpRooms.JoinResult.NoRoom, rooms.Join("ZZZZZZZZZZ", 3, "X"));
    }

    [Fact]
    public void Room_fills_up()
    {
        var rooms = New();
        string code = rooms.Create("Host", "")!;
        for (int i = 0; i < AmpRooms.MaxMembers; i++) Assert.Equal(AmpRooms.JoinResult.Ok, rooms.Join(code, i, "P" + i));
        Assert.Equal(AmpRooms.JoinResult.Full, rooms.Join(code, 100, "Late"));
        // rejoining with the same connection is fine
        Assert.Equal(AmpRooms.JoinResult.Ok, rooms.Join(code, 0, "P0"));
    }

    [Fact]
    public void Snapshot_round_trip_and_size_cap()
    {
        var rooms = New();
        string code = rooms.Create("Host", "")!;
        Assert.Equal(1, rooms.PutSnapshot(code, "host", "{\"a\":1}")); // owner name is case-insensitive
        Assert.Equal(2, rooms.PutSnapshot(code, "Host", "{\"a\":2}"));
        rooms.Join(code, 5, "Guest");
        var snap = rooms.GetSnapshot(code, "Guest")!.Value;
        Assert.Equal("{\"a\":2}", snap.Json);
        Assert.Equal(2, snap.Rev);
        Assert.Equal(-1, rooms.PutSnapshot(code, "Host", new string('x', AmpRooms.MaxSnapshotChars + 1)));
    }

    [Fact]
    public void Empty_rooms_expire_and_owners_are_capped()
    {
        var rooms = New();
        string a = rooms.Create("Host", "")!;
        rooms.Create("Host", "");
        rooms.Create("Host", "");
        Assert.Null(rooms.Create("Host", ""));
        rooms.Join(a, 1, "Host");
        rooms.Leave(1);
        _now += AmpRooms.EmptyLifetime + TimeSpan.FromMinutes(1);
        Assert.Equal(0, rooms.Count);
        Assert.NotNull(rooms.Create("Host", ""));
    }

    [Fact]
    public void Only_the_owner_closes()
    {
        var rooms = New();
        string code = rooms.Create("Host", "")!;
        rooms.Join(code, 1, "Host");
        rooms.Join(code, 2, "Guest");
        Assert.Null(rooms.Close(code, "Guest"));
        Assert.Equal(new[] { 1, 2 }, rooms.Close(code, "Host")!.OrderBy(x => x));
        Assert.Null(rooms.RosterOf(code));
    }
}
