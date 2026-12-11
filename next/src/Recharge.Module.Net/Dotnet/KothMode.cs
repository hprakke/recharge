using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using Recharge.Net;
using TMPro;
using UnityEngine;

/// <summary>
/// King of the Hill for DOTnet. The hill is a circle around the round's spawn; standing on it alone scores time, two or
/// more contest it. The scoring is Recharge.Net's <see cref="KothRules"/> (unit tested).
///
/// Host-authoritative: the host measures who is on the hill from its own position and the latest snapshot, runs the
/// rules and broadcasts the board ("koth") a few times a second; the others only show it. That keeps one score
/// everyone agrees on even though each client sees the others' positions a little late.
/// </summary>
internal sealed class KothMode
{
	private const float HillRadius = 4f;        // player heights
	private const float BroadcastInterval = 0.25f;

	public bool Active { get; private set; }
	public bool Over => _rules != null && _rules.Over;

	private KothRules _rules;
	private int _localId;
	private bool _isHost;
	private Movement _local;
	private float _height = 1f;
	private double _hillX, _hillY;
	private float _sendAcc;

	private GameObject _hud;
	private TextMeshProUGUI _top, _board, _banner, _feedText;
	// The event feed (F2): who took the hill, when it is contested, who lost it. Every client watches the host's board.
	private readonly EventFeed _feed = new EventFeed();
	private readonly HillWatcher _watch = new HillWatcher();

	/// <summary>Seconds on the hill so far, for the Tab list; null outside a round.</summary>
	public double? ScoreOf(int id) => Active && _rules != null ? _rules.ScoreOf(id) : (double?)null;
	public double Target => _rules != null ? _rules.Target : KothRules.DefaultTarget;
	private LineRenderer _ring;
	private bool _announced;

	/// <param name="target">the host's hill target (F4); <paramref name="timeLimit"/> its round time</param>
	public void Begin(int localId, bool isHost, Movement local, IEnumerable<int> players, double hillX, double hillY,
		double target = KothRules.DefaultTarget, double timeLimit = KothRules.DefaultTimeLimit)
	{
		End();
		Active = true;
		_localId = localId;
		_isHost = isHost;
		_local = local;
		_height = MpHudKit.PlayerHeight(local);
		_hillX = hillX; _hillY = hillY;
		_rules = new KothRules(players.Append(localId).Distinct(), target, System.Math.Max(target, timeLimit));
		_feed.Clear();
		_watch.Update(-1, false);
		_sendAcc = 0f;
		_announced = false;
		_hud = MpHudKit.Canvas("KothHud", 410);
		var t = _hud.transform;
		_top = MpHudKit.Text(t, "Top", new Vector2(0.5f, 1f), new Vector2(0, -24), new Vector2(900, 50), 28, TextAlignmentOptions.Center);
		_board = MpHudKit.Text(t, "Board", new Vector2(1f, 1f), new Vector2(-24, -24), new Vector2(420, 260), 22, TextAlignmentOptions.TopRight);
		_feedText = MpHudKit.Text(t, "Feed", new Vector2(1f, 1f), new Vector2(-24, -300), new Vector2(520, 180), 20, TextAlignmentOptions.TopRight);
		_banner = MpHudKit.Text(t, "Banner", new Vector2(0.5f, 0.62f), Vector2.zero, new Vector2(1200, 220), 64, TextAlignmentOptions.Center);
		_banner.text = "KING OF THE HILL\n<size=50%>hold the ring alone to score · first to " + (int)_rules.Target + "s</size>";
		_bannerUntil = Time.unscaledTime + 4f;
		_ring = MpHudKit.Line("KothHill", _height * 0.15f, 30000);
	}

	public void RefreshLocalMovement(Movement m) { _local = m; _height = MpHudKit.PlayerHeight(m); }

	private float _bannerUntil;

	public void Tick(float dt, System.Action<JObject> send)
	{
		if (!Active) return;
		if (_isHost && !_rules.Over)
		{
			var on = new List<int>();
			var mgr = MpNetworkManager.Instance;
			double r = HillRadius * _height;
			if (_local != null)
			{
				MpOrigin.ToWorld(_local.transform.position, out double lx, out double ly);
				if (KothRules.OnHill(lx, ly, _hillX, _hillY, r)) on.Add(_localId);
			}
			if (mgr != null)
				foreach (var p in mgr.LastSnapshotPlayers)
					if (KothRules.OnHill(p.x, p.y, _hillX, _hillY, r)) on.Add(p.id);
			_rules.Tick(dt, on);
			_sendAcc += dt;
			if (_sendAcc >= BroadcastInterval || _rules.Over)
			{
				_sendAcc = 0f;
				var scores = new JObject();
				foreach (var kv in _rules.Scores) scores[kv.Key.ToString()] = System.Math.Round(kv.Value, 2);
				send?.Invoke(new JObject { ["k"] = "koth", ["s"] = scores, ["e"] = _rules.Elapsed, ["king"] = _rules.King, ["c"] = _rules.Contested, ["over"] = _rules.Over });
			}
		}
		Draw();
	}

	public void OnMessage(int from, JObject payload)
	{
		if (!Active || _isHost || (string)payload["k"] != "koth") return;
		var scores = new Dictionary<int, double>();
		if (payload["s"] is JObject s)
			foreach (var kv in s)
				if (int.TryParse(kv.Key, out var id)) scores[id] = kv.Value?.Value<double>() ?? 0;
		_rules.Apply(scores, payload["e"]?.Value<double>() ?? 0, payload["king"]?.Value<int>() ?? -1, payload["c"]?.Value<bool>() == true, payload["over"]?.Value<bool>() == true);
	}

	public Dictionary<int, int> Placements() => _rules.Placements();

	private void Draw()
	{
		bool mine = _rules.King == _localId;
		var color = _rules.Contested ? new Color(1f, 0.35f, 0.35f, 0.85f) : mine ? new Color(1f, 0.85f, 0.3f, 0.95f)
			: _rules.King >= 0 ? new Color(0.45f, 0.75f, 1f, 0.85f) : new Color(1f, 1f, 1f, 0.55f + 0.2f * Mathf.Sin(Time.unscaledTime * 3f));
		if (_ring != null) _ring.widthMultiplier = _height * (mine ? 0.22f : 0.15f);
		MpHudKit.Circle(_ring, MpOrigin.ToLocal(_hillX, _hillY), HillRadius * _height, color);

		int secs = Mathf.CeilToInt((float)_rules.TimeLeft);
		string state = _rules.Over ? "Round over"
			: _rules.Contested ? "<color=#ff6b6b>CONTESTED</color>"
			: _rules.King >= 0 ? (mine ? "<color=#ffd166>YOU HOLD THE HILL</color>" : "<color=#6bd1ff>" + MpHudKit.NameOf(_rules.King, _localId) + " holds the hill</color>")
			: "The hill is free";
		_top.text = state + "   ·   " + secs / 60 + ":" + (secs % 60).ToString("00") + " left";

		var lines = _rules.Scores.OrderByDescending(kv => kv.Value).Take(8)
			.Select(kv => (kv.Key == _localId ? "<color=#ffd166>" : "") + MpHudKit.NameOf(kv.Key, _localId) + "  <b>" + kv.Value.ToString("0") + "</b>/" + (int)_rules.Target + (kv.Key == _localId ? "</color>" : ""));
		_board.text = string.Join("\n", lines);

		if (!_rules.Over)
		{
			var (change, who) = _watch.Update(_rules.King, _rules.Contested);
			if (change == HillWatcher.Change.Took) _feed.Add(EventFeed.TookHill(MpHudKit.NameOf(who, _localId)), Time.unscaledTime);
			else if (change == HillWatcher.Change.Contested) _feed.Add(EventFeed.Contested(), Time.unscaledTime);
			else if (change == HillWatcher.Change.Lost) _feed.Add(EventFeed.HillFree(MpHudKit.NameOf(who, _localId)), Time.unscaledTime);
		}
		_feedText.text = string.Join("\n", _feed.Visible(Time.unscaledTime));

		if (_rules.Over && !_announced)
		{
			_announced = true;
			int w = _rules.Winner;
			var summary = MatchSummary.Build(_rules.Placements(), new MatchEvent[0]);
			_banner.text = (w < 0 ? "<color=#ffd166>DRAW</color>" : w == _localId ? "<color=#ffd166>KING OF THE HILL!</color>" : "<color=#ffd166>" + MpHudKit.NameOf(w, _localId) + " wins</color>")
				+ (summary.Mvp >= 0 ? "\n<size=40%>MVP " + MpHudKit.NameOf(summary.Mvp, _localId) + " · " + _rules.ScoreOf(summary.Mvp).ToString("0") + "s on the hill</size>" : "");
			_bannerUntil = Time.unscaledTime + 8f;
			ShowResults();
		}
		_banner.gameObject.SetActive(Time.unscaledTime < _bannerUntil);
	}

	// The results screen (M6): places by hill time, MVP the longest on the hill (Recharge.Net's RoundMvp).
	private void ShowResults()
	{
		var places = _rules.Placements();
		var rows = places.OrderBy(kv => kv.Value).ThenByDescending(kv => _rules.ScoreOf(kv.Key)).ThenBy(kv => kv.Key).Select(kv => new MpResultsScreen.Row
		{
			Place = kv.Value,
			Name = MpHudKit.NameOf(kv.Key, _localId),
			Time = _rules.ScoreOf(kv.Key).ToString("0.0") + "s",
			Detail = kv.Key == _rules.Winner ? "king" : "",
			Mine = kv.Key == _localId,
		}).ToList();
		var mvp = RoundMvp.Hill(_rules.Scores);
		MpResultsScreen.Show("KING OF THE HILL", "first to " + (int)_rules.Target + "s on the hill · click to close", rows,
			"Seconds on the hill, alone.", mvp?.Line(MpHudKit.NameOf(mvp.Id, _localId)));
	}

	public void End()
	{
		Active = false;
		if (_hud != null) Object.Destroy(_hud);
		_hud = null;
		if (_ring != null) Object.Destroy(_ring.gameObject);
		_ring = null;
	}
}
