using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;

namespace Recharge.Server
{
    /// <summary>
    /// #29/#30: live co-editing rooms for the Amplifier. A host opens a room and shares its code; whoever has the code
    /// joins over the social socket. The server only relays: each edit (layer, key, value) goes to the room's other
    /// members, stamped with the sender's name, and the latest whole-map snapshot is kept so a late joiner can start
    /// from it. Everyone who edits is remembered as an author. Rooms live in memory and go away once empty for a while.
    /// Pure state (no sockets), so it is unit-testable; SocialServer does the I/O.
    /// </summary>
    public sealed class AmpRooms
    {
        public const int MaxMembers = 8;
        public const int MaxRooms = 500;
        public const int MaxRoomsPerOwner = 3;
        public const int MaxSnapshotChars = 8 * 1024 * 1024;
        public static readonly TimeSpan EmptyLifetime = TimeSpan.FromMinutes(30);

        private const string CodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
        private const int CodeLength = 10;

        private sealed class Room
        {
            public string Code = "";
            public string Owner = "";
            public string MapName = "";
            public readonly Dictionary<int, string> Members = new Dictionary<int, string>();
            public readonly List<string> Authors = new List<string>();
            public string? Snapshot;
            public long Rev;
            public DateTimeOffset EmptySince;
        }

        private readonly object _gate = new object();
        private readonly Dictionary<string, Room> _rooms = new Dictionary<string, Room>(StringComparer.Ordinal);
        private readonly Func<DateTimeOffset> _clock;

        public AmpRooms(Func<DateTimeOffset>? clock = null) { _clock = clock ?? (() => DateTimeOffset.UtcNow); }

        public static string NewCode()
        {
            Span<byte> bytes = stackalloc byte[CodeLength];
            RandomNumberGenerator.Fill(bytes);
            var chars = new char[CodeLength];
            for (int i = 0; i < CodeLength; i++) chars[i] = CodeAlphabet[bytes[i] % CodeAlphabet.Length];
            return new string(chars);
        }

        public static bool IsCode(string? code) =>
            code is not null && code.Length == CodeLength && code.All(c => CodeAlphabet.IndexOf(c) >= 0);

        private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

        /// <summary>Open a room. Null when the owner already has too many, or the server is full.</summary>
        public string? Create(string owner, string mapName)
        {
            lock (_gate)
            {
                SweepLocked();
                if (_rooms.Count >= MaxRooms) return null;
                if (_rooms.Values.Count(r => Same(r.Owner, owner)) >= MaxRoomsPerOwner) return null;
                string code;
                do code = NewCode(); while (_rooms.ContainsKey(code));
                var room = new Room { Code = code, Owner = owner, MapName = Trim(mapName, 80), EmptySince = _clock() };
                room.Authors.Add(owner);
                _rooms[code] = room;
                return code;
            }
        }

        public enum JoinResult { Ok, NoRoom, Full }

        public JoinResult Join(string code, int connId, string name)
        {
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room)) return JoinResult.NoRoom;
                if (!room.Members.ContainsKey(connId) && room.Members.Count >= MaxMembers) return JoinResult.Full;
                room.Members[connId] = name;
                return JoinResult.Ok;
            }
        }

        /// <summary>Leave one room (or, with code null, every room); returns the codes whose roster changed.</summary>
        public List<string> Leave(int connId, string? code = null)
        {
            var changed = new List<string>();
            lock (_gate)
            {
                foreach (Room room in _rooms.Values)
                {
                    if (code is not null && room.Code != code) continue;
                    if (!room.Members.Remove(connId)) continue;
                    changed.Add(room.Code);
                    if (room.Members.Count == 0) room.EmptySince = _clock();
                }
            }
            return changed;
        }

        public bool IsMember(string code, int connId)
        {
            lock (_gate) return _rooms.TryGetValue(code, out Room? room) && room.Members.ContainsKey(connId);
        }

        private static bool NameIn(Room room, string name) => Same(room.Owner, name) || room.Members.Values.Any(n => Same(n, name));

        /// <summary>Who an edit from this connection goes to (the other members), recording the sender as an author.
        /// Null when the connection is not in the room.</summary>
        public List<int>? Relay(string code, int connId, bool isEdit)
        {
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room) || !room.Members.TryGetValue(connId, out string? name)) return null;
                if (isEdit && !room.Authors.Any(a => Same(a, name))) room.Authors.Add(name);
                return room.Members.Keys.Where(id => id != connId).ToList();
            }
        }

        public sealed class Roster
        {
            public string Code = "";
            public string Owner = "";
            public string MapName = "";
            public List<string> Members = new List<string>();
            public List<string> Authors = new List<string>();
            public List<int> Conns = new List<int>();
        }

        public Roster? RosterOf(string code)
        {
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room)) return null;
                return new Roster
                {
                    Code = room.Code, Owner = room.Owner, MapName = room.MapName,
                    Members = room.Members.Values.Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                    Authors = room.Authors.ToList(),
                    Conns = room.Members.Keys.ToList(),
                };
            }
        }

        /// <summary>Store the whole map (only someone in the room, or its owner, may). Returns the new revision, or -1.</summary>
        public long PutSnapshot(string code, string name, string json)
        {
            if (json.Length > MaxSnapshotChars) return -1;
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room) || !NameIn(room, name)) return -1;
                room.Snapshot = json;
                return ++room.Rev;
            }
        }

        /// <summary>The latest snapshot for someone in the room (or its owner); null when there is none or they may not read it.</summary>
        public (string Json, long Rev, List<string> Authors)? GetSnapshot(string code, string name)
        {
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room) || !NameIn(room, name) || room.Snapshot is null) return null;
                return (room.Snapshot, room.Rev, room.Authors.ToList());
            }
        }

        /// <summary>The owner closes the room; returns the connections that were in it.</summary>
        public List<int>? Close(string code, string owner)
        {
            lock (_gate)
            {
                if (!_rooms.TryGetValue(code, out Room? room) || !Same(room.Owner, owner)) return null;
                _rooms.Remove(code);
                return room.Members.Keys.ToList();
            }
        }

        public int Count { get { lock (_gate) { SweepLocked(); return _rooms.Count; } } }

        private void SweepLocked()
        {
            DateTimeOffset now = _clock();
            foreach (string code in _rooms.Where(kv => kv.Value.Members.Count == 0 && now - kv.Value.EmptySince > EmptyLifetime).Select(kv => kv.Key).ToList())
                _rooms.Remove(code);
        }

        public const int MaxChatChars = 300;

        /// <summary>A16: a chat line made safe to relay: control characters become spaces, trimmed, at most MaxChatChars.</summary>
        public static string CleanChat(string? text)
        {
            if (text is null) return "";
            var chars = text.Select(c => char.IsControl(c) ? ' ' : c).ToArray();
            string clean = new string(chars).Trim();
            if (clean.Length > MaxChatChars) clean = clean.Substring(0, MaxChatChars).TrimEnd();
            return clean;
        }

        private static string Trim(string? s, int max)
        {
            s = (s ?? "").Trim();
            return s.Length <= max ? s : s.Substring(0, max);
        }
    }
}
