using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// Battle Royale for DOTnet, on top of the Gun mod (via <see cref="GunBridge"/>). Everyone gets the gun and 100 HP; a
/// zone centred on the round's spawn shrinks after a short grace period and hurts anyone outside it; the last one
/// standing wins.
///
/// Peer-to-peer like Hide &amp; Seek, no host authority: the shooter tests its own shots against the other players'
/// latest positions and broadcasts "br_hit" (target, damage); the target applies it to itself and announces "br_dead"
/// when it drops. "br_shot" only draws the shot for the others. Every client keeps the same alive set and elimination
/// order from those messages, so the placements (for ranked) agree.
///
/// Distances are in player heights, measured from the local player's collider, so nothing depends on the game's units.
/// </summary>
internal sealed class BattleRoyaleMode
{
	public const int MaxHp = 100;
	// The zone's timing and sizes (player heights) live in Recharge.Net's BrZone (unit tested), with its warnings.
	private const float ZoneDps = 6f;
	private const float HitRadius = 0.7f;                       // player heights
	private const float LeftAfter = 6f;                         // a player missing from snapshots this long is out

	public bool Active { get; private set; }
	public bool Over { get; private set; }
	public int WinnerId { get; private set; } = -1;

	private int _localId;
	private Movement _local;
	private float _hp;
	private float _height = 1f;
	private double _zoneX, _zoneY;
	private float _elapsed;
	private int _lastShots;
	private int _lastAttacker = -1;
	private readonly HashSet<int> _alive = new HashSet<int>();
	private readonly List<int> _eliminated = new List<int>();          // in order: first out first
	private readonly Dictionary<int, float> _lastSeen = new Dictionary<int, float>();
	private readonly Dictionary<int, string> _names = new Dictionary<int, string>();
	// The event feed (F2, Recharge.Net's EventFeed): who got whom, who fell to the zone.
	private readonly Recharge.Net.EventFeed _feed = new Recharge.Net.EventFeed();
	/// <summary>The host's zone speed for this round (F4); set before <see cref="Begin"/>.</summary>
	public double ZoneSpeed = 1;
	public bool IsAlive(int id) => _alive.Contains(id);
	public IEnumerable<int> AliveIds => _alive;
	/// <summary>Eliminations scored by a player this round, for the Tab list.</summary>
	public int KillsOf(int id) => _events.Count(e => e.Kind == Recharge.Net.MatchEventKind.Score && e.Actor == id);

	private GameObject _hud;
	private TextMeshProUGUI _top, _feedText, _banner, _hpText, _warning;
	private readonly List<Recharge.Net.MatchEvent> _events = new List<Recharge.Net.MatchEvent>();
	private Image _hpFill;
	private LineRenderer _zone;
	private readonly List<(LineRenderer line, float until)> _tracers = new List<(LineRenderer, float)>();
	private Material _lineMat;
	private float _bannerUntil;

	public void Begin(int localId, Movement local, IEnumerable<int> players, double zoneX, double zoneY)
	{
		End();
		Active = true; Over = false; WinnerId = -1;
		_localId = localId;
		_local = local;
		_hp = MaxHp;
		_zoneX = zoneX; _zoneY = zoneY;
		_elapsed = 0f;
		_lastShots = GunBridge.Shots;
		_alive.Clear(); _eliminated.Clear(); _lastSeen.Clear(); _feed.Clear(); _events.Clear();
		foreach (var id in players) { _alive.Add(id); _lastSeen[id] = Time.unscaledTime; }
		_alive.Add(localId);
		MeasureHeight();
		GunBridge.UnlockForRound();
		EnsureHud();
		Banner(GunBridge.Available ? "BATTLE ROYALE" : "BATTLE ROYALE\n<size=60%>install the Gun mod to shoot</size>", 3f);
	}

	public void RefreshLocalMovement(Movement m) { _local = m; MeasureHeight(); }

	private void MeasureHeight()
	{
		if (_local == null) return;
		var col = _local.GetComponent<Collider2D>();
		if (col != null && col.bounds.size.y > 0.01f) _height = col.bounds.size.y;
	}

	public bool LocalAlive => _alive.Contains(_localId);

	public void Tick(float dt, System.Action<JObject> send)
	{
		if (!Active) return;
		var mgr = MpNetworkManager.Instance;
		if (mgr != null)
			foreach (var p in mgr.LastSnapshotPlayers)
			{
				_lastSeen[p.id] = Time.unscaledTime;
				if (!string.IsNullOrEmpty(p.name)) _names[p.id] = MpNetworkManager.SanitizeForRichText(p.name);
			}

		if (!Over)
		{
			_elapsed += dt;
			// Players who left count as eliminated, on every client alike.
			foreach (var id in _alive.ToList())
				if (id != _localId && _lastSeen.TryGetValue(id, out var seen) && Time.unscaledTime - seen > LeftAfter)
					Eliminate(id, -2);

			if (LocalAlive)
			{
				FireShots(send);
				if (_local != null && OutsideZone(_local.transform.position))
				{
					_hp -= ZoneDps * dt;
					if (_hp <= 0f) Die(-1, send);
				}
			}
			CheckWinner();
		}
		DrawZone();
		StepTracers();
		UpdateHud();
	}

	private float ZoneRadius()
	{
		return (float)Recharge.Net.BrZone.Radius(_elapsed, ZoneSpeed) * _height;
	}

	private bool OutsideZone(Vector3 local)
	{
		MpOrigin.ToWorld(local, out double x, out double y);
		double dx = x - _zoneX, dy = y - _zoneY;
		float r = ZoneRadius();
		return dx * dx + dy * dy > r * r;
	}

	// --- shooting ---------------------------------------------------------------------------------------------

	private void FireShots(System.Action<JObject> send)
	{
		int shots = GunBridge.Shots;
		if (shots <= _lastShots) { _lastShots = shots; return; }
		int fresh = Mathf.Min(4, shots - _lastShots);
		_lastShots = shots;
		if (!GunBridge.TryMuzzle(out var origin, out var dir)) return;
		var gun = GunBridge.GunName;
		GunBridge.Stats(gun, out int damage, out float range, out int pellets, out float spread);
		float reach = range * _height;
		var damageBy = new Dictionary<int, int>();
		for (int s = 0; s < fresh; s++)
			for (int k = 0; k < pellets; k++)
			{
				float angle = pellets > 1 ? Mathf.Lerp(-spread, spread, k / (float)(pellets - 1)) : 0f;
				var d = (Vector2)(Quaternion.Euler(0, 0, angle) * dir);
				float len = WallDistance(origin, d, reach);
				int target = FirstPlayerOnRay(origin, d, len, out float hitAt);
				if (target >= 0) { damageBy[target] = (damageBy.TryGetValue(target, out var sum) ? sum : 0) + damage; len = hitAt; }
				Tracer(origin, origin + d * len, gun, true);
				MpOrigin.ToWorld(origin, out double wx, out double wy);
				send(new JObject { ["k"] = "br_shot", ["x"] = wx, ["y"] = wy, ["dx"] = d.x, ["dy"] = d.y, ["len"] = len / _height, ["gun"] = gun });
			}
		foreach (var kv in damageBy)
			send(new JObject { ["k"] = "br_hit", ["target"] = kv.Key, ["dmg"] = Mathf.Min(200, kv.Value), ["gun"] = gun });
	}

	private float WallDistance(Vector2 origin, Vector2 dir, float reach)
	{
		float best = reach;
		foreach (var hit in Physics2D.RaycastAll(origin, dir, reach))
		{
			if (hit.collider == null || hit.collider.isTrigger) continue;
			if (_local != null && hit.collider.transform.IsChildOf(_local.transform)) continue;
			if (hit.distance < best) best = hit.distance;
		}
		return best;
	}

	private int FirstPlayerOnRay(Vector2 origin, Vector2 dir, float len, out float at)
	{
		at = len;
		int best = -1;
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return -1;
		float radius = HitRadius * _height;
		foreach (var p in mgr.LastSnapshotPlayers)
		{
			if (!_alive.Contains(p.id)) continue;
			// the snapshot position is the player's feet-ish pivot: aim at the middle of the body
			var centre = (Vector2)MpOrigin.ToLocal(p.x, p.y) + Vector2.up * (_height * 0.5f);
			var rel = centre - origin;
			float t = Vector2.Dot(rel, dir);
			if (t < 0f || t > len) continue;
			if ((rel - dir * t).sqrMagnitude > radius * radius) continue;
			if (t < at) { at = t; best = p.id; }
		}
		return best;
	}

	// --- messages ---------------------------------------------------------------------------------------------

	public void OnMessage(int from, JObject payload, System.Action<JObject> send)
	{
		if (!Active) return;
		switch ((string)payload["k"])
		{
			case "br_shot":
				if (from == _localId) return;
				var o = (Vector2)MpOrigin.ToLocal(payload["x"]?.Value<double>() ?? 0, payload["y"]?.Value<double>() ?? 0);
				var d = new Vector2(payload["dx"]?.Value<float>() ?? 0f, payload["dy"]?.Value<float>() ?? 0f);
				float len = Mathf.Clamp(payload["len"]?.Value<float>() ?? 0f, 0f, 60f) * _height;
				if (d.sqrMagnitude > 0.5f) Tracer(o, o + d.normalized * len, (string)payload["gun"] ?? "Pistol", false);
				break;
			case "br_hit":
				int target = payload["target"]?.Value<int>() ?? -1;
				if (target != _localId || !LocalAlive || Over || !_alive.Contains(from)) return;
				int dmg = Mathf.Clamp(payload["dmg"]?.Value<int>() ?? 0, 0, 200);
				_hp -= dmg;
				_lastAttacker = from;
				Banner("<color=#ff6b6b>-" + dmg + "</color>", 0.5f);
				if (_hp <= 0f) Die(from, send);
				break;
			case "br_dead":
				int id = payload["id"]?.Value<int>() ?? -1;
				int killer = payload["killer"]?.Value<int>() ?? -1;
				if (id >= 0) Eliminate(id, killer);
				break;
		}
	}

	private void Die(int killer, System.Action<JObject> send)
	{
		if (!LocalAlive) return;
		send(new JObject { ["k"] = "br_dead", ["id"] = _localId, ["killer"] = killer });
		Eliminate(_localId, killer);
		int place = _alive.Count + 1;
		Banner("ELIMINATED\n<size=60%>#" + place + " · " + (killer >= 0 ? "by " + NameOf(killer) : "the zone") + "</size>", 4f);
	}

	private void Eliminate(int id, int killer)
	{
		if (!_alive.Remove(id)) return;
		_eliminated.Add(id);
		_events.Add(killer >= 0 ? Recharge.Net.MatchEvent.Scored(_elapsed, killer, id) : Recharge.Net.MatchEvent.WentOut(_elapsed, id));
		string who = NameOf(id);
		string text = killer >= 0 ? Recharge.Net.EventFeed.Kill(NameOf(killer), who)
			: killer == -1 ? Recharge.Net.EventFeed.Zone(who) : Recharge.Net.EventFeed.Left(who);
		_feed.Add(text, Time.unscaledTime);
		CheckWinner();
	}

	private void CheckWinner()
	{
		if (Over || _alive.Count > 1) return;
		Over = true;
		WinnerId = _alive.Count == 1 ? _alive.First() : (_eliminated.Count > 0 ? _eliminated[_eliminated.Count - 1] : -1);
		Banner((WinnerId == _localId ? "<color=#ffd166>LAST ONE STANDING</color>" : "<color=#ffd166>" + NameOf(WinnerId) + " wins</color>") + SummaryLine(), 8f);
	}

	// The match summary (D10, Recharge.Net's MatchSummary): MVP by kills + place, and the longest kill streak.
	private string SummaryLine()
	{
		var s = Recharge.Net.MatchSummary.Build(Placements(), _events);
		if (s.Mvp < 0) return "";
		string line = "MVP " + NameOf(s.Mvp);
		var mvp = s.Line(s.Mvp);
		if (mvp != null && mvp.Scores > 0) line += " (" + mvp.Scores + " elim" + (mvp.Scores == 1 ? "" : "s") + ")";
		if (s.StreakHolder >= 0 && s.LongestStreak > 1) line += "   ·   streak " + NameOf(s.StreakHolder) + " ×" + s.LongestStreak;
		return "\n<size=40%>" + line + "</size>";
	}

	/// <summary>Everyone's place once the round is over: the winner 1st, then in reverse order of elimination.</summary>
	public Dictionary<int, int> Placements()
	{
		var places = new Dictionary<int, int>();
		int place = 1;
		foreach (var id in _alive) places[id] = place;
		if (_alive.Count > 0) place++;
		for (int i = _eliminated.Count - 1; i >= 0; i--) if (!places.ContainsKey(_eliminated[i])) places[_eliminated[i]] = place++;
		return places;
	}

	private string NameOf(int id) => id == _localId ? "You" : _names.TryGetValue(id, out var n) ? n : "Player " + id;

	public void End()
	{
		if (Active) GunBridge.RestoreUnlock();
		Active = false;
		if (_hud != null) Object.Destroy(_hud);
		_hud = null;
		if (_zone != null) Object.Destroy(_zone.gameObject);
		_zone = null;
		foreach (var (line, _) in _tracers) if (line != null) Object.Destroy(line.gameObject);
		_tracers.Clear();
	}

	// --- drawing ----------------------------------------------------------------------------------------------

	private Material LineMat()
	{
		if (_lineMat == null)
		{
			var shader = Shader.Find("Sprites/Default");
			_lineMat = shader != null ? new Material(shader) : null;
		}
		return _lineMat;
	}

	private LineRenderer NewLine(string name, float width, int sort)
	{
		var go = new GameObject(name);
		Object.DontDestroyOnLoad(go);
		var lr = go.AddComponent<LineRenderer>();
		lr.useWorldSpace = true;
		lr.widthMultiplier = width;
		lr.sortingOrder = sort;
		var mat = LineMat();
		if (mat != null) lr.material = mat;
		return lr;
	}

	private void DrawZone()
	{
		if (_zone == null) { _zone = NewLine("BrZone", 0.12f, 30000); _zone.loop = true; _zone.positionCount = 96; }
		var centre = MpOrigin.ToLocal(_zoneX, _zoneY);
		float r = ZoneRadius();
		_zone.widthMultiplier = _height * 0.15f;
		float pulse = 0.55f + 0.25f * Mathf.Sin(Time.unscaledTime * 4f);
		var c = new Color(0.78f, 0.49f, 1f, pulse);
		_zone.startColor = _zone.endColor = c;
		for (int i = 0; i < 96; i++)
		{
			float a = i / 96f * Mathf.PI * 2f;
			_zone.SetPosition(i, centre + new Vector3(Mathf.Cos(a) * r, Mathf.Sin(a) * r, 0f));
		}
	}

	private void Tracer(Vector2 from, Vector2 to, string gun, bool mine)
	{
		var lr = NewLine("BrShot", _height * (gun == "Rocket launcher" ? 0.18f : 0.07f), 30001);
		lr.positionCount = 2;
		lr.SetPosition(0, from);
		lr.SetPosition(1, to);
		var c = gun == "Ray gun" ? new Color(0.4f, 1f, 0.8f) : gun == "Blaster" ? new Color(1f, 0.35f, 0.45f) : new Color(1f, 0.9f, 0.55f);
		c.a = mine ? 0.5f : 0.9f;
		lr.startColor = c;
		c.a = 0f;
		lr.endColor = c;
		_tracers.Add((lr, Time.unscaledTime + 0.18f));
	}

	private void StepTracers()
	{
		for (int i = _tracers.Count - 1; i >= 0; i--)
		{
			var (line, until) = _tracers[i];
			if (line == null) { _tracers.RemoveAt(i); continue; }
			float left = until - Time.unscaledTime;
			if (left <= 0f) { Object.Destroy(line.gameObject); _tracers.RemoveAt(i); continue; }
			var c = line.startColor; c.a = Mathf.Min(c.a, left / 0.18f); line.startColor = c;
		}
	}

	private void EnsureHud()
	{
		if (_hud != null) return;
		_hud = new GameObject("BattleRoyaleHud", typeof(Canvas), typeof(CanvasScaler));
		Object.DontDestroyOnLoad(_hud);
		var canvas = _hud.GetComponent<Canvas>();
		canvas.renderMode = RenderMode.ScreenSpaceOverlay;
		canvas.sortingOrder = 410;
		var scaler = _hud.GetComponent<CanvasScaler>();
		scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
		scaler.referenceResolution = new Vector2(1920, 1080);
		scaler.matchWidthOrHeight = 0.5f;

		_top = Text("Top", new Vector2(0.5f, 1f), new Vector2(0, -24), new Vector2(700, 50), 28, TextAlignmentOptions.Center);
		_feedText = Text("Feed", new Vector2(1f, 1f), new Vector2(-24, -24), new Vector2(520, 220), 22, TextAlignmentOptions.TopRight);
		_banner = Text("Banner", new Vector2(0.5f, 0.62f), Vector2.zero, new Vector2(1200, 220), 72, TextAlignmentOptions.Center);
		_warning = Text("ZoneWarning", new Vector2(0.5f, 1f), new Vector2(0, -80), new Vector2(900, 56), 38, TextAlignmentOptions.Center);
		_warning.gameObject.SetActive(false);

		var bar = new GameObject("HpBar", typeof(RectTransform), typeof(Image));
		bar.transform.SetParent(_hud.transform, false);
		var brt = (RectTransform)bar.transform;
		brt.anchorMin = brt.anchorMax = new Vector2(0.5f, 0f);
		brt.pivot = new Vector2(0.5f, 0f);
		brt.anchoredPosition = new Vector2(0, 40);
		brt.sizeDelta = new Vector2(420, 26);
		bar.GetComponent<Image>().color = new Color(0f, 0f, 0f, 0.6f);
		var fill = new GameObject("Fill", typeof(RectTransform), typeof(Image));
		fill.transform.SetParent(bar.transform, false);
		var frt = (RectTransform)fill.transform;
		frt.anchorMin = Vector2.zero; frt.anchorMax = new Vector2(1f, 1f);
		frt.offsetMin = new Vector2(3, 3); frt.offsetMax = new Vector2(-3, -3);
		frt.pivot = new Vector2(0f, 0.5f);
		_hpFill = fill.GetComponent<Image>();
		_hpText = Text("Hp", new Vector2(0.5f, 0f), new Vector2(0, 40), new Vector2(420, 26), 20, TextAlignmentOptions.Center);
	}

	private TextMeshProUGUI Text(string name, Vector2 anchor, Vector2 pos, Vector2 size, float fontSize, TextAlignmentOptions align)
	{
		var go = new GameObject(name, typeof(RectTransform));
		go.transform.SetParent(_hud.transform, false);
		var rt = (RectTransform)go.transform;
		rt.anchorMin = rt.anchorMax = anchor;
		rt.pivot = anchor;
		rt.anchoredPosition = pos;
		rt.sizeDelta = size;
		var t = go.AddComponent<TextMeshProUGUI>();
		t.fontSize = fontSize;
		t.alignment = align;
		t.color = Color.white;
		t.outlineWidth = 0.2f;
		t.outlineColor = new Color32(0, 0, 0, 255);
		t.enableWordWrapping = false;
		return t;
	}

	private void Banner(string text, float seconds)
	{
		if (_banner == null) return;
		_banner.text = text;
		_bannerUntil = Time.unscaledTime + seconds;
		_banner.transform.localScale = Vector3.one * 1.25f;
	}

	private void UpdateHud()
	{
		if (_hud == null) return;
		string zone = Recharge.Net.BrZone.Status(_elapsed, Over, ZoneSpeed);
		bool outside = LocalAlive && _local != null && !Over && OutsideZone(_local.transform.position);
		_top.text = "<color=#ffd166>" + _alive.Count + " alive</color>   ·   " + zone + (outside ? "   ·   <color=#c77dff>OUTSIDE THE ZONE</color>" : "");
		// The zone warning (I4): a countdown before the zone starts to close and before the final zone, and a
		// time-to-live while outside. Urgent ones pulse red.
		var notice = Over || !LocalAlive ? default : Recharge.Net.BrZone.Warning(_elapsed, outside, Mathf.Max(0f, _hp), ZoneDps, ZoneSpeed);
		_warning.gameObject.SetActive(!notice.None);
		if (!notice.None)
		{
			_warning.text = notice.Text;
			float pulse = 0.5f + 0.5f * Mathf.Sin(Time.unscaledTime * (notice.Urgent ? 10f : 4f));
			_warning.color = notice.Urgent ? Color.Lerp(new Color(1f, 0.35f, 0.35f), Color.white, pulse * 0.4f) : new Color(0.85f, 0.65f, 1f);
			_warning.transform.localScale = Vector3.one * (notice.Urgent ? 1f + 0.06f * pulse : 1f);
		}
		_feedText.text = string.Join("\n", _feed.Visible(Time.unscaledTime));
		float hp = Mathf.Max(0f, _hp);
		var frt = (RectTransform)_hpFill.transform;
		frt.localScale = new Vector3(Mathf.Clamp01(hp / MaxHp), 1f, 1f);
		_hpFill.color = Color.Lerp(new Color(1f, 0.3f, 0.3f), new Color(0.35f, 1f, 0.55f), hp / MaxHp);
		_hpText.text = LocalAlive ? Mathf.CeilToInt(hp) + " HP" : "Spectating";
		float left = _bannerUntil - Time.unscaledTime;
		_banner.gameObject.SetActive(left > 0f);
		if (left > 0f)
		{
			// pop in, then settle; fade out over the last half second
			float s = Mathf.Lerp(_banner.transform.localScale.x, 1f, Time.unscaledDeltaTime * 10f);
			_banner.transform.localScale = Vector3.one * s;
			var c = _banner.color; c.a = Mathf.Clamp01(left / 0.5f); _banner.color = c;
		}
	}
}
