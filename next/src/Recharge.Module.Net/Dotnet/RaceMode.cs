using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using Recharge.Net;
using TMPro;
using UnityEngine;

/// <summary>
/// Race mode for DOTnet. The checkpoints are the map's course finishes (each course's end gate), in course order, up to
/// <see cref="MaxCheckpoints"/>; the last one is the finish line. They must be taken in order (Recharge.Net's
/// <see cref="RaceTracker"/> / <see cref="RaceBoard"/>, unit tested), each with a split time.
///
/// Peer-to-peer: every racer times its own run from the shared "GO" and broadcasts "race_cp" (index, time); every
/// client keeps the same board from those. Once the first racer finishes the others get <see cref="FinishWindow"/>
/// seconds; then (or when everyone is in) the results screen shows (I7).
/// </summary>
internal sealed class RaceMode
{
	public const int MaxCheckpoints = 8;
	private const float Countdown = 3f;
	private const float FinishWindow = 45f;
	private const float TimeLimit = 900f;
	private const float Reach = 0.6f;            // player heights of slack around a gate's collider

	public bool Active { get; private set; }
	public bool Over { get; private set; }

	private int _localId;
	private Movement _local;
	private float _height = 1f;
	private readonly List<Bounds> _gates = new List<Bounds>();   // local space, refreshed on scene changes
	private RaceTracker _mine;
	private RaceBoard _board;
	private float _clock = -Countdown;   // race time; negative during the countdown
	private int _laps = 1;
	private int _lastGate = -1;      // the gate just taken while the player is still in it

	/// <summary>For the Tab list: checkpoints taken, the total, and the finish time once in.</summary>
	public int TakenBy(int id) => _board != null ? _board.Taken(id) : 0;
	public int CheckpointCount => _board != null ? _board.Checkpoints : 0;
	public double? TotalOf(int id) => _board?.Total(id);
	private float _timeLimit = TimeLimit;
	private float _finishDeadline = -1f;
	private string _flash;
	private float _flashUntil;

	private GameObject _hud;
	private TextMeshProUGUI _top, _board_, _banner;
	private LineRenderer _marker;

	private static readonly System.Reflection.FieldInfo EndOfCourseField = Recharge.ModApi.Reflect.FieldOf<endGate>("isEndOfCourse");

	/// <param name="laps">the host's lap count (F4): the gates are run this many times</param>
	public void Begin(int localId, Movement local, IEnumerable<int> players, int laps = 1)
	{
		End();
		Active = true;
		Over = false;
		_localId = localId;
		_local = local;
		_height = MpHudKit.PlayerHeight(local);
		_clock = -Countdown;
		_finishDeadline = -1f;
		FindGates();
		_laps = Mathf.Clamp(laps, 1, RoundSettings.MaxLaps);
		_timeLimit = TimeLimit * _laps;
		_lastGate = -1;
		int count = RaceLaps.Total(_gates.Count, _laps);
		_mine = new RaceTracker(count);
		_board = new RaceBoard(count, players.Append(localId).Distinct());
		_hud = MpHudKit.Canvas("RaceHud", 410);
		var t = _hud.transform;
		_top = MpHudKit.Text(t, "Top", new Vector2(0.5f, 1f), new Vector2(0, -24), new Vector2(1000, 50), 30, TextAlignmentOptions.Center);
		_board_ = MpHudKit.Text(t, "Board", new Vector2(1f, 1f), new Vector2(-24, -24), new Vector2(460, 300), 22, TextAlignmentOptions.TopRight);
		_banner = MpHudKit.Text(t, "Banner", new Vector2(0.5f, 0.62f), Vector2.zero, new Vector2(1200, 220), 96, TextAlignmentOptions.Center);
		_marker = MpHudKit.Line("RaceMarker", _height * 0.12f, 30000);
		if (_gates.Count == 0) Flash("<size=50%>This map has no course finishes to race to</size>", 6f);
		Debug.Log("[Race] " + _gates.Count + " checkpoints");
	}

	public void RefreshLocalMovement(Movement m)
	{
		_local = m;
		_height = MpHudKit.PlayerHeight(m);
		if (Active) FindGates();
	}

	// Course end gates in course order. Positions are read live (local space moves with the floating origin).
	private readonly List<endGate> _gateObjects = new List<endGate>();

	private void FindGates()
	{
		_gateObjects.Clear();
		var courses = CoopManager.SceneObjects<courseScript>().Where(c => c != null).OrderBy(c => c.courseNumber).ToList();
		foreach (var c in courses)
		{
			var gate = c.GetComponentsInChildren<endGate>(true)
				.FirstOrDefault(g => g != null && (EndOfCourseField == null || EndOfCourseField.GetValue(g) is bool b && b));
			if (gate != null) _gateObjects.Add(gate);
			if (_gateObjects.Count >= MaxCheckpoints) break;
		}
		RefreshBounds();
	}

	private void RefreshBounds()
	{
		_gates.Clear();
		foreach (var g in _gateObjects)
		{
			if (g == null) continue;
			var col = g.GetComponent<Collider2D>();
			var b = col != null ? col.bounds : new Bounds(g.transform.position, Vector3.one * _height);
			b.Expand(new Vector3(Reach * _height * 2f, Reach * _height * 2f, 100f));
			_gates.Add(b);
		}
	}

	public void Tick(float dt, System.Action<JObject> send)
	{
		if (!Active) return;
		float before = _clock;
		_clock += dt;
		if (before < 0f && _clock >= 0f) Flash("<color=#5bf08f>GO!</color>", 1.2f);
		else if (_clock < 0f && Mathf.CeilToInt(-before) != Mathf.CeilToInt(-_clock)) Flash(Mathf.CeilToInt(-_clock).ToString(), 0.9f);
		else if (before <= -Countdown + 0.001f) Flash(Mathf.CeilToInt(Countdown).ToString(), 0.9f);

		if (!Over)
		{
			RefreshBounds();
			if (_clock >= 0f && _local != null && !_mine.Finished && _gates.Count > 0)
			{
				var pos = _local.transform.position;
				int gi = RaceLaps.Gate(_mine.Next, _gates.Count);
				var gate = _gates[gi];
				pos.z = gate.center.z;
				// Laps over a single gate: the gate just taken counts again only after leaving it.
				if (_lastGate >= 0 && _lastGate < _gates.Count && !_gates[_lastGate].Contains(pos)) _lastGate = -1;
				if (gi != _lastGate && gate.Contains(pos)) { _lastGate = gi; TakeCheckpoint(_mine.Next, send); }
			}
			if (_finishDeadline < 0f && _board.Racers.Any(_board.HasFinished)) _finishDeadline = _clock + FinishWindow;
			if (_board.AllFinished || (_finishDeadline >= 0f && _clock >= _finishDeadline) || _clock >= _timeLimit || _gates.Count == 0 && _clock > 5f)
				Finish();
		}
		Draw();
	}

	private void TakeCheckpoint(int index, System.Action<JObject> send)
	{
		if (!_mine.Reach(index, _clock)) return;
		double t = _mine.Times[index];
		_board.Report(_localId, index, t);
		send?.Invoke(new JObject { ["k"] = "race_cp", ["i"] = index, ["t"] = System.Math.Round(t, 3) });
		double split = _mine.Splits()[index];
		var gap = _board.GapAt(_localId, index);
		string gapText = gap.HasValue && gap.Value > 0.005 ? "  <color=#ff6b6b>" + RaceMath.Format(gap.Value, true) + "</color>" : gap.HasValue && _board.Racers.Count(r => _board.Taken(r) > index) > 1 ? "  <color=#5bf08f>fastest</color>" : "";
		bool last = index == _mine.Checkpoints - 1;
		Flash("<size=45%>" + (last ? "FINISH  " + RaceMath.Format(t) : "Checkpoint " + (index + 1) + "/" + _mine.Checkpoints + (_laps > 1 ? " · lap " + RaceLaps.Lap(index, _gates.Count, _laps) + "/" + _laps : "") + "  " + RaceMath.Format(split)) + gapText + "</size>", 2.5f);
	}

	public void OnMessage(int from, JObject payload)
	{
		if (!Active || from == _localId || (string)payload["k"] != "race_cp") return;
		int i = payload["i"]?.Value<int>() ?? -1;
		double t = payload["t"]?.Value<double>() ?? -1;
		if (i < 0 || t < 0 || t > _timeLimit + 60) return;
		if (_board.Report(from, i, t) && i == _board.Checkpoints - 1 && !Over)
			Flash("<size=40%>" + MpHudKit.NameOf(from, _localId) + " finished · " + RaceMath.Format(t) + "</size>", 2f);
	}

	public Dictionary<int, int> Placements() => _board.Placements();

	private void Finish()
	{
		if (Over) return;
		Over = true;
		var places = _board.Placements();
		var finishers = _board.Standings().Where(_board.HasFinished).ToList();
		int winner = finishers.Count > 0 ? finishers[0] : int.MinValue;
		double? best = finishers.Count > 0 ? _board.Total(winner) : null;
		var rows = _board.Standings().Select(id => new MpResultsScreen.Row
		{
			Place = places[id],
			Name = MpHudKit.NameOf(id, _localId),
			Time = _board.HasFinished(id) ? RaceMath.Format(_board.Total(id).Value) : "DNF",
			Detail = _board.HasFinished(id) ? (best.HasValue && id != winner ? RaceMath.Format(_board.Total(id).Value - best.Value, true) : "")
				: _board.Taken(id) + "/" + _board.Checkpoints + " cp",
			Mine = id == _localId,
		}).ToList();
		string splits = _mine.Times.Count == 0 ? "No checkpoints taken."
			: "Your splits: " + string.Join("  ·  ", _mine.Splits().Select((s, i) => (i + 1) + ") " + RaceMath.Format(s)));
		// MVP (M6): the fastest lap, or the fastest run in a one-lap race (Recharge.Net's RoundMvp).
		var times = _board.Racers.ToDictionary(id => id, id => _board.Times(id));
		var mvp = RoundMvp.FastestLap(times, Mathf.Max(1, _board.Checkpoints / Mathf.Max(1, _laps)), _laps);
		MpResultsScreen.Show("RACE RESULTS", _board.Checkpoints + " checkpoint" + (_board.Checkpoints == 1 ? "" : "s") + " · click to close", rows, splits,
			mvp?.Line(MpHudKit.NameOf(mvp.Id, _localId)));
	}

	private void Draw()
	{
		if (_hud == null) return;
		string clock = _clock < 0f ? "starting…" : RaceMath.Format(_mine.Finished ? _mine.Total.Value : _clock);
		string cp = _gates.Count == 0 ? "no checkpoints" : _mine.Finished ? "<color=#5bf08f>FINISHED</color>" : RaceLaps.Label(_mine.Next, _gates.Count, _laps);
		string window = _finishDeadline >= 0f && !Over && !_mine.Finished ? "   ·   <color=#ff6b6b>" + Mathf.CeilToInt(_finishDeadline - _clock) + "s to finish</color>" : "";
		_top.text = "RACE   ·   " + cp + "   ·   " + clock + window;

		var order = _board.Standings().Take(8).ToList();
		_board_.text = string.Join("\n", order.Select((id, n) =>
		{
			string who = (id == _localId ? "<color=#ffd166>" : "") + (n + 1) + ". " + MpHudKit.NameOf(id, _localId) + (id == _localId ? "</color>" : "");
			return who + "  " + (_board.HasFinished(id) ? RaceMath.Format(_board.Total(id).Value) : _board.Taken(id) + "/" + _board.Checkpoints);
		}));

		// A pulsing ring around the next checkpoint.
		if (_marker != null)
		{
			bool show = !Over && !_mine.Finished && _gates.Count > 0;
			_marker.enabled = show;
			if (show)
			{
				var g = _gates[RaceLaps.Gate(_mine.Next, _gates.Count)];
				float r = Mathf.Max(g.extents.x, g.extents.y) * (1f + 0.08f * Mathf.Sin(Time.unscaledTime * 5f));
				MpHudKit.Circle(_marker, new Vector3(g.center.x, g.center.y, 0f), r, new Color(0.35f, 1f, 0.55f, 0.8f), 48);
			}
		}

		float left = _flashUntil - Time.unscaledTime;
		_banner.gameObject.SetActive(left > 0f);
		if (left > 0f) { _banner.text = _flash; var c = _banner.color; c.a = Mathf.Clamp01(left / 0.3f); _banner.color = c; }
	}

	private void Flash(string text, float seconds)
	{
		_flash = text;
		_flashUntil = Time.unscaledTime + seconds;
	}

	public void End()
	{
		Active = false;
		if (_hud != null) Object.Destroy(_hud);
		_hud = null;
		if (_marker != null) Object.Destroy(_marker.gameObject);
		_marker = null;
	}
}
