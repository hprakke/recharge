using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// A lightweight multiplayer mode: one seeker starts, everyone else hides. After a hiding countdown the seeker(s)
/// chase the hiders; getting within tagging range of a hider turns that hider into a seeker. Hiders win if any
/// survive until the seek timer runs out; seekers win when every hider is caught.
///
/// The mode is purely cosmetic on top of a Normal round — it never touches saves, abilities or physics. Tagging is
/// peer-to-peer over the relay: the local seeker measures world distance to each hider from the latest snapshot and
/// broadcasts an "hs_tag" naming the caught id; every client applies it so the role sets stay in step without a host.
///
/// Tag (#37) reuses it: one player is "it" and a tag passes it on (no tag-backs, a short freeze for the new "it").
/// Every client counts how long each player has been "it"; when the timer runs out the one who was "it" least wins.
///
/// Infection reuses it too: patient zero infects, the infected stay infected and infect others, and the last survivor
/// wins (Recharge.Net's <see cref="Recharge.Net.InfectionRules"/>, unit tested). When the timer runs out every survivor wins.
/// </summary>
internal sealed class HideSeekManager
{
	private enum Phase { Hiding, Seeking, Over }

	public bool Active { get; private set; }
	private bool _infection;
	private Recharge.Net.InfectionRules _inf;
	private float _clock;
	private readonly List<Recharge.Net.MatchEvent> _events = new List<Recharge.Net.MatchEvent>();
	private readonly Dictionary<int, float> _lastSeen = new Dictionary<int, float>();
	private const float LeftAfter = 6f;

	private Phase _phase;
	private float _timer;              // seconds left in the current phase
	private float _seekSeconds;
	private int _localId;
	private Movement _localMovement;
	private readonly HashSet<int> _seekers = new HashSet<int>();  // initial seeker + every caught hider
	private float _tagCooldown;
	private bool _hidersWon;
	private bool _tag;
	private int _lastTagger = -1;                                   // Tag: the new "it" can't tag them straight back
	private readonly Dictionary<int, float> _itSeconds = new Dictionary<int, float>();
	// Tags passed on (Tag), players caught (Hide & Seek) or infected (Infection) per player, for the MVP (M6).
	private readonly Dictionary<int, int> _scored = new Dictionary<int, int>();
	private bool _resultsShown;
	private const float TagFreeze = 1.5f;

	// Tagging range in world units. Players are ~1 unit tall; 2 units is roughly "touching".
	private const float TagRadius = 2.0f;
	private const float TagCooldown = 0.75f;

	private GameObject _hudGo;
	private TextMeshProUGUI _hudText, _feedText;
	// Infection's event feed (F2): who infected whom.
	private readonly Recharge.Net.EventFeed _feed = new Recharge.Net.EventFeed();

	/// <summary>For the Tab list: whether a player is a seeker / "it" / infected right now.</summary>
	public bool IsSeeker(int id) => Active && _seekers.Contains(id);
	public bool IsInfection => _infection;
	public bool IsTag => _tag;
	/// <summary>Tag: seconds a player has been "it".</summary>
	public float ItSeconds(int id) => _itSeconds.TryGetValue(id, out var t) ? t : 0f;
	/// <summary>Infection: players caught by this one.</summary>
	public int CatchesOf(int id) => _events.Count(e => e.Actor == id && e.Kind == Recharge.Net.MatchEventKind.Score);

	/// <param name="localMovement">May be null at first; call <see cref="RefreshLocalMovement"/> once the player exists.</param>
	public void Begin(int localId, Movement localMovement, int seekerId, float hideSeconds, float seekSeconds, bool tag = false,
		bool infection = false, IEnumerable<int> players = null)
	{
		_tag = tag;
		_infection = infection && !tag;
		_clock = 0f;
		_infectionResult = null;
		_events.Clear();
		_feed.Clear();
		_lastSeen.Clear();
		_inf = _infection ? new Recharge.Net.InfectionRules((players ?? Enumerable.Empty<int>()).Append(localId), seekerId) : null;
		_lastTagger = -1;
		_itSeconds.Clear();
		_scored.Clear();
		_resultsShown = false;
		Active = true;
		_localId = localId;
		_localMovement = localMovement;
		_seekers.Clear();
		_seekers.Add(seekerId);
		_seekSeconds = seekSeconds;
		_phase = Phase.Hiding;
		_timer = Mathf.Max(0f, hideSeconds);
		_tagCooldown = 0f;
		_hidersWon = false;
		EnsureHud();
		UpdateHud();
	}

	public void RefreshLocalMovement(Movement m) { _localMovement = m; }

	public bool LocalIsSeeker => _seekers.Contains(_localId);

	public void Tick(float dt, System.Action<JObject> send)
	{
		if (!Active) return;
		if (_tagCooldown > 0f) _tagCooldown -= dt;
		_clock += dt;

		if (_infection && _phase != Phase.Over)
		{
			// Players who left drop out of the round, on every client alike.
			var mgr = MpNetworkManager.Instance;
			if (mgr != null) foreach (var p in mgr.LastSnapshotPlayers) _lastSeen[p.id] = Time.unscaledTime;
			foreach (var id in _inf.Survivors.ToList())
			{
				if (id == _localId) continue;
				if (!_lastSeen.TryGetValue(id, out var seen)) _lastSeen[id] = seen = Time.unscaledTime;
				if (Time.unscaledTime - seen > LeftAfter) _inf.Leave(id);
			}
		}

		if (_phase == Phase.Hiding)
		{
			_timer -= dt;
			if (_timer <= 0f) { _phase = Phase.Seeking; _timer = _seekSeconds; }
		}
		else if (_phase == Phase.Seeking)
		{
			_timer -= dt;
			TryLocalTag(send);
			if (_tag)
			{
				foreach (var it in _seekers) _itSeconds[it] = (_itSeconds.TryGetValue(it, out var t) ? t : 0f) + dt;
				if (_timer <= 0f) _phase = Phase.Over;
			}
			else if (_infection)
			{
				if (_timer <= 0f) _inf.TimeUp();
				if (_inf.Over) _phase = Phase.Over;
			}
			else if (RemainingHiders() <= 0) { _hidersWon = false; _phase = Phase.Over; }
			else if (_timer <= 0f) { _hidersWon = true; _phase = Phase.Over; }
		}

		UpdateHud();
	}

	/// <summary>The local seeker tags any hider it is standing next to, then broadcasts the catch to everyone.</summary>
	private void TryLocalTag(System.Action<JObject> send)
	{
		if (!LocalIsSeeker || _localMovement == null || _tagCooldown > 0f || send == null) return;
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		MpOrigin.ToWorld(_localMovement.transform.position, out double lx, out double ly);
		foreach (var p in mgr.LastSnapshotPlayers)
		{
			if (_seekers.Contains(p.id)) continue;   // already a seeker / already caught
			if (_tag && p.id == _lastTagger) continue; // no tag-backs
			if (_infection && !_inf.Plays(p.id)) continue; // joined after the start: not in this round
			double ddx = p.x - lx, ddy = p.y - ly;
			if (ddx * ddx + ddy * ddy <= TagRadius * TagRadius)
			{
				var tagMsg = new JObject { ["k"] = "hs_tag", ["target"] = p.id, ["from"] = _localId };
				ApplyTag(p.id, _localId);
				send(tagMsg);
				break;   // one tag per cooldown window
			}
		}
	}

	/// <summary>Applies an "hs_tag" from any peer: the named player becomes a seeker on this client too.</summary>
	public void OnMessage(JObject payload)
	{
		if (!Active) return;
		var kind = (string)payload["k"];
		if (kind != "hs_tag") return;
		int target = payload["target"]?.Value<int>() ?? -1;
		if (target < 0) return;
		int from = payload["from"]?.Value<int>() ?? -1;
		ApplyTag(target, from);
		if (_infection) { if (_phase == Phase.Seeking && _inf.Over) _phase = Phase.Over; }
		else if (!_tag && _phase == Phase.Seeking && RemainingHiders() <= 0) { _hidersWon = false; _phase = Phase.Over; }
		UpdateHud();
	}

	private void ApplyTag(int target, int from)
	{
		if (_tag)
		{
			// Only the current "it" can pass it on: a late or crossed tag from someone else is ignored.
			if (from >= 0 && !_seekers.Contains(from)) return;
			if (from >= 0 && from != target) Scored(from);
			_seekers.Clear();
			_seekers.Add(target);
			_lastTagger = from;
			_tagCooldown = target == _localId ? TagFreeze : TagCooldown;
		}
		else if (_infection)
		{
			// Only an infected player infects, and only someone in the round who isn't infected yet.
			if (from < 0 || !_inf.Infect(target, from)) return;
			_seekers.Add(target);
			Scored(from);
			_events.Add(Recharge.Net.MatchEvent.Scored(_clock, from, target));
			_feed.Add(Recharge.Net.EventFeed.Infected(NameOf(from), NameOf(target)), Time.unscaledTime);
			_tagCooldown = TagCooldown;
		}
		else
		{
			if (_seekers.Add(target) && from >= 0) Scored(from);
			_tagCooldown = TagCooldown;
		}
	}

	private void Scored(int id) => _scored[id] = (_scored.TryGetValue(id, out var n) ? n : 0) + 1;

	// The results screen (M6), once per round when it ends: places, each player's count, and the mode's MVP (Recharge.Net's
	// RoundMvp: most tags / catches / infections).
	private void ShowResults()
	{
		if (_resultsShown || _phase != Phase.Over) return;
		_resultsShown = true;
		var places = Placements();
		string one = _tag ? "tag" : _infection ? "infection" : "catch", many = _tag ? "tags" : _infection ? "infections" : "catches";
		var rows = places.OrderBy(kv => kv.Value).ThenBy(kv => kv.Key).Select(kv =>
		{
			int n = _scored.TryGetValue(kv.Key, out var c) ? c : 0;
			return new MpResultsScreen.Row
			{
				Place = kv.Value,
				Name = NameOf(kv.Key),
				Time = _tag ? Mathf.FloorToInt(ItSeconds(kv.Key)) + "s it" : _infection ? (_inf.IsInfected(kv.Key) ? "infected" : "survived") : (_seekers.Contains(kv.Key) ? "seeker" : "hider"),
				Detail = n + " " + (n == 1 ? one : many),
				Mine = kv.Key == _localId,
			};
		}).ToList();
		var mvp = _tag ? Recharge.Net.RoundMvp.Tag(_scored, places) : _infection ? Recharge.Net.RoundMvp.Infection(_scored, places) : Recharge.Net.RoundMvp.HideAndSeek(_scored, places);
		string title = _tag ? "TAG" : _infection ? "INFECTION" : "HIDE & SEEK";
		string rule = _tag ? "least time as it wins" : _infection ? "the last survivor wins" : (_hidersWon ? "the hiders won" : "the seekers won");
		MpResultsScreen.Show(title, rule + " · click to close", rows, "", mvp?.Line(NameOf(mvp.Id)));
	}

	// Tag: the player who spent the least time as "it" (ourselves included).
	private string TagWinner()
	{
		var mgr = MpNetworkManager.Instance;
		string best = null;
		float bestTime = float.MaxValue;
		void Consider(int id, string name)
		{
			float t = _itSeconds.TryGetValue(id, out var s) ? s : 0f;
			if (t < bestTime) { bestTime = t; best = name; }
		}
		Consider(_localId, "You");
		if (mgr != null) foreach (var p in mgr.LastSnapshotPlayers) Consider(p.id, MpNetworkManager.SanitizeForRichText(p.name ?? ("Player " + p.id)));
		return best ?? "Nobody";
	}

	private string NameOf(int id)
	{
		if (id == _localId) return "You";
		var mgr = MpNetworkManager.Instance;
		var p = mgr?.LastSnapshotPlayers.FirstOrDefault(s => s.id == id);
		return MpNetworkManager.SanitizeForRichText(p?.name ?? ("Player " + id));
	}

	private string _infectionResult;

	// Infection's end line: the winner(s), then the match summary (D10): MVP and the longest infection streak.
	private string InfectionResult()
	{
		if (_infectionResult != null) return _infectionResult;
		int last = _inf.LastSurvivor;
		string head = last >= 0 ? NameOf(last) + (last == _localId ? " are" : " is") + " the last survivor!"
			: _inf.SurvivorCount > 0 ? "Survivors win!" : "Everyone got infected!";
		var summary = Recharge.Net.MatchSummary.Build(_inf.Placements(), _events);
		string tail = summary.Mvp >= 0 ? "MVP " + NameOf(summary.Mvp) : "";
		if (summary.StreakHolder >= 0 && summary.LongestStreak > 1)
			tail += (tail.Length > 0 ? " · " : "") + "best streak " + NameOf(summary.StreakHolder) + " (" + summary.LongestStreak + ")";
		return _infectionResult = "<color=#ffd166>" + head + "</color>" + (tail.Length > 0 ? "  <size=75%>" + tail + "</size>" : "");
	}

	/// <summary>Hiders still free: the snapshot lists other players; the local player is added when it isn't a seeker.</summary>
	private int RemainingHiders()
	{
		var mgr = MpNetworkManager.Instance;
		int count = 0;
		if (mgr != null)
			foreach (var p in mgr.LastSnapshotPlayers)
				if (!_seekers.Contains(p.id)) count++;
		if (!_seekers.Contains(_localId)) count++;
		return count;
	}

	public bool IsOver => Active && _phase == Phase.Over;

	/// <summary>Places once the round is over, for ranked. Tag: by time as "it", least first. Hide &amp; Seek: the winning
	/// side shares 1st, the other side 2nd.</summary>
	public Dictionary<int, int> Placements()
	{
		var ids = new List<int> { _localId };
		var mgr = MpNetworkManager.Instance;
		if (mgr != null) foreach (var p in mgr.LastSnapshotPlayers) ids.Add(p.id);
		if (_infection) return _inf.Placements();
		var places = new Dictionary<int, int>();
		if (_tag)
		{
			var order = ids.OrderBy(id => _itSeconds.TryGetValue(id, out var t) ? t : 0f).ToList();
			for (int i = 0; i < order.Count; i++)
			{
				float t = _itSeconds.TryGetValue(order[i], out var a) ? a : 0f;
				float prev = i > 0 && _itSeconds.TryGetValue(order[i - 1], out var b) ? b : -1f;
				places[order[i]] = i > 0 && Mathf.Abs(t - prev) < 0.5f ? places[order[i - 1]] : i + 1;
			}
		}
		else foreach (var id in ids) places[id] = _seekers.Contains(id) == _hidersWon ? 2 : 1;
		return places;
	}

	public void End()
	{
		Active = false;
		if (_hudGo != null) Object.Destroy(_hudGo);
		_hudGo = null;
		_hudText = null;
		_feedText = null;
	}

	private void EnsureHud()
	{
		if (_hudGo != null) return;
		var canvasGo = new GameObject("HideSeekHud", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
		Object.DontDestroyOnLoad(canvasGo);
		var canvas = canvasGo.GetComponent<Canvas>();
		canvas.renderMode = RenderMode.ScreenSpaceOverlay;
		canvas.sortingOrder = 410;   // just above the chat HUD (400)
		var scaler = canvasGo.GetComponent<CanvasScaler>();
		scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
		scaler.referenceResolution = new Vector2(1920, 1080);
		scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
		scaler.matchWidthOrHeight = 0.5f;

		var panelGo = new GameObject("Banner", typeof(RectTransform), typeof(Image));
		panelGo.transform.SetParent(canvasGo.transform, false);
		var rt = (RectTransform)panelGo.transform;
		rt.anchorMin = new Vector2(0.5f, 1f);
		rt.anchorMax = new Vector2(0.5f, 1f);
		rt.pivot = new Vector2(0.5f, 1f);
		rt.anchoredPosition = new Vector2(0, -24);
		rt.sizeDelta = new Vector2(620, 64);
		panelGo.GetComponent<Image>().color = new Color(0f, 0f, 0f, 0.5f);

		var textGo = new GameObject("Text", typeof(RectTransform));
		textGo.transform.SetParent(panelGo.transform, false);
		var trt = (RectTransform)textGo.transform;
		trt.anchorMin = Vector2.zero;
		trt.anchorMax = Vector2.one;
		trt.offsetMin = new Vector2(14, 6);
		trt.offsetMax = new Vector2(-14, -6);
		_hudText = textGo.AddComponent<TextMeshProUGUI>();
		_hudText.fontSize = 26;
		_hudText.color = Color.white;
		_hudText.alignment = TextAlignmentOptions.Center;
		_hudText.enableWordWrapping = false;

		_hudGo = canvasGo;
		_feedText = MpHudKit.Text(canvasGo.transform, "Feed", new Vector2(1f, 1f), new Vector2(-24, -24), new Vector2(520, 200), 22, TextAlignmentOptions.TopRight);
	}

	private void UpdateHud()
	{
		ShowResults();
		if (_hudText == null) return;
		int secs = Mathf.CeilToInt(Mathf.Max(0f, _timer));
		bool seeker = LocalIsSeeker;
		string role = _tag
			? (seeker ? "<color=#ff6b6b>YOU'RE IT</color>" : "<color=#6bd1ff>RUN</color>")
			: _infection ? (seeker ? "<color=#7dff6b>INFECTED</color>" : "<color=#6bd1ff>SURVIVOR</color>")
			: seeker ? "<color=#ff6b6b>SEEKER</color>" : "<color=#6bd1ff>HIDER</color>";

		string line;
		switch (_phase)
		{
			case Phase.Hiding when _infection:
				line = role + " — infection spreads in " + secs + "s";
				break;
			case Phase.Seeking when _infection:
				line = role + " — " + secs + "s · survivors left: " + _inf.SurvivorCount;
				break;
			case Phase.Over when _infection:
				line = InfectionResult();
				break;
			case Phase.Hiding when _tag:
				line = role + " — tag starts in " + secs + "s";
				break;
			case Phase.Seeking when _tag:
				float mine = _itSeconds.TryGetValue(_localId, out var it) ? it : 0f;
				line = role + " — " + secs + "s · your time as it: " + Mathf.FloorToInt(mine) + "s";
				break;
			case Phase.Over when _tag:
				line = "<color=#ffd166>" + TagWinner() + " win" + (TagWinner() == "You" ? "" : "s") + "!</color>";
				break;
			case Phase.Hiding:
				line = seeker
					? role + " — get ready, seeking in " + secs + "s"
					: role + " — hide! " + secs + "s left";
				break;
			case Phase.Seeking:
				int left = RemainingHiders();
				line = role + " — " + secs + "s · hiders left: " + left;
				break;
			default:
				line = _hidersWon ? "<color=#6bd1ff>Hiders win!</color>" : "<color=#ff6b6b>Seekers win!</color>";
				break;
		}
		_hudText.text = line;
		if (_feedText != null) _feedText.text = _infection ? string.Join("\n", _feed.Visible(Time.unscaledTime)) : "";
	}
}
