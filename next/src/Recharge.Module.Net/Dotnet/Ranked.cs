using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;
using Recharge.Core.Json;
using Recharge.Net;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using JsonObject = Recharge.Core.Json.JsonObject;

/// <summary>
/// Ranked DOTnet: a rating per mode (Battle Royale, Tag, Hide &amp; Seek), kept on this machine. The math is
/// Recharge.Net's <see cref="RankMath"/> (unit tested); this is the game side. At a ranked round's start every client
/// announces its rating ("rk"); when the round ends each client scores the same placements against the same ratings
/// and applies only its own change, so nobody needs a server or a host to agree.
/// </summary>
internal static class RankedService
{
	private static RankedProfile _profile;
	private static readonly Dictionary<int, (RankedMode mode, int rating, int matches, int streak, string label, string color)> _peers =
		new Dictionary<int, (RankedMode, int, int, int, string, string)>();
	private static bool _roundRanked;
	private static RankedMode _roundMode;
	private static bool _scored;

	public static string FilePath => Path.Combine(Application.persistentDataPath, "RechargeRanked.json");

	public static RankedProfile Profile
	{
		get
		{
			if (_profile != null) return _profile;
			try
			{
				_profile = File.Exists(FilePath)
					? RankedProfile.FromJson(JsonReader.Parse(File.ReadAllText(FilePath)) as JsonObject)
					: new RankedProfile();
			}
			catch (Exception e) { Debug.LogWarning("[Ranked] unreadable profile, starting fresh: " + e.Message); _profile = new RankedProfile(); }
			Maintain();
			return _profile;
		}
	}

	/// <summary>Season soft reset and inactivity decay (Recharge.Net's RankSeason / RankDecay); saved when anything changed.</summary>
	public static void Maintain()
	{
		if (_profile == null) return;
		int season = _profile.Season;
		var notes = _profile.Maintain(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
		foreach (var n in notes) Debug.Log("[Ranked] " + n);
		if (notes.Count > 0 || season != _profile.Season) Save();
	}

	// --- featured-rank badges outside rounds (I3) ----------------------------------------------------------------
	// In a lobby every client announces the rank of its featured mode ("rkb") now and then, so the lobby panel can show
	// a badge next to each name before any ranked round has been played. The rating comes along for the team balancer.
	private static readonly Dictionary<int, (string label, string color, int rating, float at)> _badges =
		new Dictionary<int, (string, string, int, float)>();

	public static JObject BadgeAnnouncement()
	{
		var p = Profile;
		var rec = p.Get(p.Featured);
		var rank = rec.Rank;
		return new JObject
		{
			["k"] = "rkb", ["mode"] = p.Featured.ToString(), ["label"] = rank.Label,
			["color"] = rank.Tier >= 0 ? rank.Color : "#9aa4ad", ["rating"] = rec.Rating,
		};
	}

	public static void OnRkb(int from, JObject p)
	{
		_badges[from] = (Clip((string)p["label"], 24), Clip((string)p["color"], 7),
			Mathf.Clamp(p["rating"]?.Value<int>() ?? RankMath.StartRating, 0, 5000), Time.unscaledTime);
	}

	/// <summary>A player's featured rating as last announced (the local player's own), or null when unknown.</summary>
	public static int? KnownRating(int id, int localId)
	{
		if (id == localId) return Profile.Get(Profile.Featured).Rating;
		return _badges.TryGetValue(id, out var b) ? b.rating : (int?)null;
	}

	public static void ForgetBadges() => _badges.Clear();

	public static void Save()
	{
		try
		{
			var tmp = FilePath + ".tmp";
			File.WriteAllText(tmp, JsonWriter.Write(Profile.ToJson(), 2));
			if (File.Exists(FilePath)) File.Delete(FilePath);
			File.Move(tmp, FilePath);
		}
		catch (Exception e) { Debug.LogWarning("[Ranked] couldn't save: " + e.Message); }
	}

	public static bool RoundIsRanked => _roundRanked;

	/// <summary>A ranked round starts: remember the mode and tell the lobby our rating.</summary>
	public static void BeginRound(RankedMode mode, Action<JObject> send)
	{
		_roundRanked = true;
		_roundMode = mode;
		_scored = false;
		_peers.Clear();
		Announce(send);
	}

	public static void EndRound() { _roundRanked = false; }

	private static void Announce(Action<JObject> send)
	{
		var rec = Profile.Get(_roundMode);
		var rank = rec.Rank;
		send?.Invoke(new JObject
		{
			["k"] = "rk", ["mode"] = _roundMode.ToString(), ["rating"] = rec.Rating, ["matches"] = rec.Matches,
			["streak"] = rec.Streak, ["label"] = rank.Label, ["color"] = rank.Tier >= 0 ? rank.Color : "#9aa4ad",
		});
	}

	/// <summary>Another player's rating for this round (and, outside rounds, their featured rank for badges).</summary>
	public static void OnRk(int from, JObject p, Action<JObject> send)
	{
		if (!Enum.TryParse<RankedMode>((string)p["mode"] ?? "", out var mode)) return;
		bool fresh = !_peers.ContainsKey(from);
		_peers[from] = (mode,
			Mathf.Clamp(p["rating"]?.Value<int>() ?? RankMath.StartRating, 0, 5000),
			Mathf.Clamp(p["matches"]?.Value<int>() ?? 0, 0, 100000),
			Mathf.Clamp(p["streak"]?.Value<int>() ?? 0, 0, 1000),
			Clip((string)p["label"], 24), Clip((string)p["color"], 7));
		// Someone who joined after our announcement still needs our rating.
		if (fresh && _roundRanked) Announce(send);
	}

	private static string Clip(string s, int n) => string.IsNullOrEmpty(s) ? "" : s.Length > n ? s.Substring(0, n) : s;

	// A peer's colour goes into rich text: only "#rgb" / "#rrggbb" may pass.
	private static bool IsHexColor(string s) =>
		!string.IsNullOrEmpty(s) && (s.Length == 4 || s.Length == 7) && s[0] == '#' && s.Skip(1).All(Uri.IsHexDigit);

	/// <summary>The rank label and colour a peer announced, for the lobby roster; null when unknown.</summary>
	public static string BadgeMarkup(int id)
	{
		if (!Profile.ShowBadges) return null;
		string label, color;
		if (_peers.TryGetValue(id, out var r) && !string.IsNullOrEmpty(r.label)) { label = r.label; color = r.color; }
		else if (_badges.TryGetValue(id, out var b) && !string.IsNullOrEmpty(b.label)) { label = b.label; color = b.color; }
		else return null;
		color = IsHexColor(color) ? color : "#9aa4ad";
		return "<color=" + color + ">◆ " + MpNetworkManager.SanitizeForRichText(label) + "</color>";
	}

	public static string LocalBadgeMarkup()
	{
		if (!Profile.ShowBadges) return null;
		var rank = Profile.Get(Profile.Featured).Rank;
		return "<color=" + (rank.Tier >= 0 ? rank.Color : "#9aa4ad") + ">◆ " + rank.Label + "</color>";
	}

	/// <summary>The round is over: score it once, save, and play the rank animation.</summary>
	public static void Finish(int localId, Dictionary<int, int> placements)
	{
		if (!_roundRanked || _scored || placements == null || !placements.ContainsKey(localId) || placements.Count < 2) return;
		_scored = true;
		var ids = placements.Keys.ToList();
		var ratings = new int[ids.Count];
		var matches = new int[ids.Count];
		var streaks = new int[ids.Count];
		var places = new int[ids.Count];
		var mine = Profile.Get(_roundMode);
		for (int i = 0; i < ids.Count; i++)
		{
			places[i] = placements[ids[i]];
			if (ids[i] == localId) { ratings[i] = mine.Rating; matches[i] = mine.Matches; streaks[i] = mine.Streak; }
			else if (_peers.TryGetValue(ids[i], out var p) && p.mode == _roundMode) { ratings[i] = p.rating; matches[i] = p.matches; streaks[i] = p.streak; }
			else { ratings[i] = RankMath.StartRating; matches[i] = RankMath.PlacementMatches; }
		}
		var deltas = RankMath.Deltas(ratings, places, matches, streaks);
		int me = ids.IndexOf(localId);
		var before = mine.Rank;
		int ratingBefore = mine.Rating;
		var match = Profile.Record(_roundMode, places[me], ids.Count, deltas[me], DateTimeOffset.UtcNow.ToUnixTimeSeconds());
		Save();
		Debug.Log($"[Ranked] {_roundMode}: place {match.Place}/{match.Of}, {ratingBefore} -> {match.RatingAfter} ({match.Delta:+#;-#;0})");
		if (Profile.Animations) RankedUi.PlayResult(_roundMode, before, Profile.Get(_roundMode), ratingBefore, match);
	}
}

/// <summary>Badges (drawn in code: a shield per tier, chevrons per division, a gem for the top tiers), the Ranked
/// panel, and the post-round animation.</summary>
internal static class RankedUi
{
	private static readonly Dictionary<string, Sprite> _badges = new Dictionary<string, Sprite>();
	private static GameObject _panel, _result;
	private static RankedMode _panelMode = RankedMode.BattleRoyale;

	public static string ModeName(RankedMode m) => m == RankedMode.BattleRoyale ? "Battle Royale" : m == RankedMode.Tag ? "Tag" : "Hide & Seek";

	// --- badges -----------------------------------------------------------------------------------------------

	public static Sprite Badge(Rank rank)
	{
		string key = rank.Tier + "|" + rank.Division;
		if (_badges.TryGetValue(key, out var s) && s != null) return s;
		const int N = 128;
		var tex = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
		ColorUtility.TryParseHtmlString(rank.Tier >= 0 ? rank.Color : "#4b5157", out var fill);
		ColorUtility.TryParseHtmlString(rank.Tier >= 0 ? rank.Accent : "#9aa4ad", out var accent);
		var dark = Color.Lerp(fill, Color.black, 0.55f);
		int chevrons = rank.Tier >= 0 && rank.Division > 0 ? 5 - rank.Division : 0;
		bool gem = rank.Tier >= 6;
		var px = new Color32[N * N];
		for (int y = 0; y < N; y++)
			for (int x = 0; x < N; x++)
			{
				Color c = Color.clear;
				float acc = 0f;
				for (int sy = 0; sy < 2; sy++) for (int sx = 0; sx < 2; sx++)
				{
					float u = ((x + (sx + 0.5f) / 2f) / N) * 2f - 1f, v = 1f - ((y + (sy + 0.5f) / 2f) / N) * 2f;
					v = -v; // texture rows go up
					var sample = BadgePixel(u, v, fill, accent, dark, chevrons, gem);
					c += sample * sample.a; acc += sample.a;
				}
				px[y * N + x] = acc > 0f ? new Color(c.r / acc, c.g / acc, c.b / acc, acc / 4f) : Color.clear;
			}
		tex.SetPixels32(px);
		tex.Apply();
		s = Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f), 100f);
		_badges[key] = s;
		return s;
	}

	private static float HalfWidth(float v) => v > -0.15f ? 0.78f : 0.78f * Mathf.Clamp01((v + 0.95f) / 0.8f);
	private static bool InShield(float u, float v, float scale) => v / scale < 0.82f && Mathf.Abs(u / scale) < HalfWidth(v / scale) && v / scale > -0.95f;

	private static Color BadgePixel(float u, float v, Color fill, Color accent, Color dark, int chevrons, bool gem)
	{
		if (!InShield(u, v, 1f)) return Color.clear;
		if (!InShield(u, v, 0.86f)) return Color.Lerp(accent, Color.white, 0.25f);            // rim
		if (!InShield(u, v, 0.8f)) return dark;                                               // inner line
		var c = Color.Lerp(dark, fill, Mathf.InverseLerp(-0.9f, 0.8f, v));                    // body, light from the top
		if (u < 0 && v > 0.2f) c = Color.Lerp(c, Color.white, 0.12f);                         // a bevel on the upper left
		for (int i = 0; i < chevrons; i++)
		{
			float top = 0.25f - i * 0.22f;
			float edge = top - Mathf.Abs(u) * 0.55f;
			if (v < edge && v > edge - 0.1f && Mathf.Abs(u) < 0.5f) return accent;
		}
		if (gem)
		{
			float d = Mathf.Abs(u) / 0.38f + Mathf.Abs(v - 0.05f) / 0.5f;
			if (d < 1f) return Color.Lerp(accent, Color.white, u < 0 ? 0.45f : 0.1f);
			if (d < 1.12f) return dark;
		}
		return c;
	}

	// --- shared widgets ---------------------------------------------------------------------------------------

	private static GameObject Overlay(string name, float dim)
	{
		var go = new GameObject(name, typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
		UnityEngine.Object.DontDestroyOnLoad(go);
		var canvas = go.GetComponent<Canvas>();
		canvas.renderMode = RenderMode.ScreenSpaceOverlay;
		canvas.sortingOrder = 500;
		var scaler = go.GetComponent<CanvasScaler>();
		scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
		scaler.referenceResolution = new Vector2(1920, 1080);
		scaler.matchWidthOrHeight = 0.5f;
		var back = Rect(go.transform, "Dim", Vector2.zero, Vector2.zero);
		var brt = (RectTransform)back.transform;
		brt.anchorMin = Vector2.zero; brt.anchorMax = Vector2.one;
		back.AddComponent<Image>().color = new Color(0f, 0f, 0f, dim);
		return go;
	}

	private static GameObject Rect(Transform parent, string name, Vector2 pos, Vector2 size)
	{
		var go = new GameObject(name, typeof(RectTransform));
		go.transform.SetParent(parent, false);
		var rt = (RectTransform)go.transform;
		rt.anchoredPosition = pos;
		rt.sizeDelta = size;
		return go;
	}

	private static TextMeshProUGUI Label(Transform parent, string text, Vector2 pos, Vector2 size, float fontSize, TextAlignmentOptions align, Color? color = null)
	{
		var t = Rect(parent, "Text", pos, size).AddComponent<TextMeshProUGUI>();
		t.text = text;
		t.fontSize = fontSize;
		t.alignment = align;
		t.color = color ?? Color.white;
		t.enableWordWrapping = false;
		t.overflowMode = TextOverflowModes.Ellipsis;
		t.raycastTarget = false;
		return t;
	}

	private static Button Btn(Transform parent, string text, Vector2 pos, Vector2 size, Action onClick, bool on = false)
	{
		var go = Rect(parent, "Btn " + text, pos, size);
		var img = go.AddComponent<Image>();
		img.color = on ? new Color(1f, 0.55f, 0.15f, 0.9f) : new Color(1f, 1f, 1f, 0.08f);
		var b = go.AddComponent<Button>();
		var colors = b.colors;
		colors.highlightedColor = new Color(1.4f, 1.4f, 1.4f, 1f);
		colors.pressedColor = new Color(0.8f, 0.8f, 0.8f, 1f);
		b.colors = colors;
		b.onClick.AddListener(() => { try { onClick(); } catch (Exception e) { Debug.LogWarning("[Ranked] " + e.Message); } });
		Label(go.transform, text, Vector2.zero, size, 20f, TextAlignmentOptions.Center, on ? Color.black : Color.white);
		return b;
	}

	private static Image Bar(Transform parent, Vector2 pos, Vector2 size, float value, Color color)
	{
		var back = Rect(parent, "Bar", pos, size);
		back.AddComponent<Image>().color = new Color(1f, 1f, 1f, 0.1f);
		var fill = Rect(back.transform, "Fill", Vector2.zero, Vector2.zero);
		var frt = (RectTransform)fill.transform;
		frt.anchorMin = Vector2.zero; frt.anchorMax = Vector2.one; frt.pivot = new Vector2(0f, 0.5f);
		var img = fill.AddComponent<Image>();
		img.color = color;
		frt.localScale = new Vector3(Mathf.Clamp01(value), 1f, 1f);
		return img;
	}

	// --- the Ranked panel -------------------------------------------------------------------------------------

	public static bool PanelOpen => _panel != null;

	public static void TogglePanel() { if (_panel != null) ClosePanel(); else OpenPanel(); }

	public static void ClosePanel() { if (_panel != null) UnityEngine.Object.Destroy(_panel); _panel = null; }

	public static void OpenPanel()
	{
		ClosePanel();
		var p = RankedService.Profile;
		RankedService.Maintain(); // a session can run past a season change or a decay step
		_panel = Overlay("RankedPanel", 0.55f);
		var win = Rect(_panel.transform, "Window", Vector2.zero, new Vector2(960, 660));
		win.AddComponent<Image>().color = new Color(0.07f, 0.08f, 0.09f, 0.97f);
		var w = win.transform;
		Label(w, "RANKED", new Vector2(-330, 290), new Vector2(260, 50), 40, TextAlignmentOptions.Left, new Color(1f, 0.55f, 0.15f));
		Btn(w, "Close", new Vector2(410, 290), new Vector2(110, 44), ClosePanel);

		var modes = (RankedMode[])Enum.GetValues(typeof(RankedMode));
		for (int i = 0; i < modes.Length; i++)
		{
			var m = modes[i];
			Btn(w, ModeName(m), new Vector2(-220 + i * 220, 225), new Vector2(200, 46), () => { _panelMode = m; OpenPanel(); }, m == _panelMode);
		}

		var rec = p.Get(_panelMode);
		var rank = rec.Rank;
		var badge = Rect(w, "Badge", new Vector2(-250, 40), new Vector2(230, 230)).AddComponent<Image>();
		badge.sprite = Badge(rank);
		badge.preserveAspect = true;
		badge.gameObject.AddComponent<BadgeIdle>();
		ColorUtility.TryParseHtmlString(rank.Tier >= 0 ? rank.Color : "#9aa4ad", out var rc);
		Label(w, rank.Label, new Vector2(-250, -110), new Vector2(380, 50), 38, TextAlignmentOptions.Center, rc);
		string sub = rank.Tier < 0
			? "Placement " + (RankMath.PlacementMatches - rank.PlacementsLeft) + " / " + RankMath.PlacementMatches
			: p.ShowRatingNumbers ? rec.Rating + " rating" : "";
		Label(w, sub, new Vector2(-250, -150), new Vector2(380, 34), 24, TextAlignmentOptions.Center, new Color(1f, 1f, 1f, 0.7f));
		Bar(w, new Vector2(-250, -190), new Vector2(320, 14), (float)rank.Progress, rc);
		Label(w, NextStep(rec), new Vector2(-250, -218), new Vector2(380, 28), 18, TextAlignmentOptions.Center, new Color(1f, 1f, 1f, 0.5f));
		Label(w, Recharge.Net.RankSeason.Label(p.Season > 0 ? p.Season : Recharge.Net.RankSeason.Of(DateTimeOffset.UtcNow)), new Vector2(60, 290), new Vector2(380, 40), 22, TextAlignmentOptions.Center, new Color(1f, 1f, 1f, 0.6f));
		int decayIn = Recharge.Net.RankDecay.DaysUntilNext(rec, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
		if (decayIn >= 0 && decayIn <= 7)
			Label(w, "Inactive: -" + Recharge.Net.RankDecay.PerWeek + " in " + decayIn + " day" + (decayIn == 1 ? "" : "s") + " unless you play a ranked match",
				new Vector2(-250, -246), new Vector2(420, 26), 16, TextAlignmentOptions.Center, new Color(1f, 0.55f, 0.4f, 0.85f));

		float winRate = rec.Matches > 0 ? 100f * rec.Wins / rec.Matches : 0f;
		string stats = "Matches  <b>" + rec.Matches + "</b>\nWins  <b>" + rec.Wins + "</b>  (" + winRate.ToString("0") + "%)\nWin streak  <b>" + rec.Streak +
			"</b>\nPeak  <b>" + (rec.Matches >= RankMath.PlacementMatches ? RankLadder.Of(rec.Peak, rec.Matches).Label + (p.ShowRatingNumbers ? " · " + rec.Peak : "") : "—") + "</b>";
		var st = Label(w, stats, new Vector2(170, 110), new Vector2(480, 150), 24, TextAlignmentOptions.TopLeft);
		st.enableWordWrapping = true;

		Label(w, "Recent", new Vector2(170, 10), new Vector2(480, 32), 22, TextAlignmentOptions.Left, new Color(1f, 0.55f, 0.15f));
		var rows = p.History.Where(h => h.Mode == _panelMode).Take(7).ToList();
		if (rows.Count == 0) Label(w, "No ranked rounds yet. Turn Ranked on in the Host Panel.", new Vector2(170, -30), new Vector2(480, 30), 20, TextAlignmentOptions.Left, new Color(1f, 1f, 1f, 0.5f));
		for (int i = 0; i < rows.Count; i++)
		{
			var h = rows[i];
			string delta = h.Delta >= 0 ? "<color=#5bf08f>+" + h.Delta + "</color>" : "<color=#ff6b6b>" + h.Delta + "</color>";
			string line = "#" + h.Place + " of " + h.Of + "    " + (p.ShowRatingNumbers ? delta + "    " : "") + "<color=#ffffff88>" + Ago(h.Time) + "</color>";
			Label(w, line, new Vector2(170, -30 - i * 32), new Vector2(480, 30), 21, TextAlignmentOptions.Left);
		}

		float y = -290;
		Btn(w, "Badges: " + (p.ShowBadges ? "On" : "Off"), new Vector2(-345, y), new Vector2(200, 46), () => { p.ShowBadges = !p.ShowBadges; RankedService.Save(); OpenPanel(); }, p.ShowBadges);
		Btn(w, "Animations: " + (p.Animations ? "On" : "Off"), new Vector2(-125, y), new Vector2(220, 46), () => { p.Animations = !p.Animations; RankedService.Save(); OpenPanel(); }, p.Animations);
		Btn(w, "Numbers: " + (p.ShowRatingNumbers ? "On" : "Off"), new Vector2(105, y), new Vector2(220, 46), () => { p.ShowRatingNumbers = !p.ShowRatingNumbers; RankedService.Save(); OpenPanel(); }, p.ShowRatingNumbers);
		Btn(w, "Show: " + ModeName(p.Featured), new Vector2(345, y), new Vector2(240, 46), () =>
		{
			p.Featured = (RankedMode)(((int)p.Featured + 1) % modes.Length);
			RankedService.Save();
			OpenPanel();
		});
		PopIn(win.transform);
	}

	private static string NextStep(ModeRecord rec)
	{
		var rank = rec.Rank;
		if (rank.Tier < 0) return rank.PlacementsLeft + " placement match" + (rank.PlacementsLeft == 1 ? "" : "es") + " to your first rank";
		for (int r = rec.Rating + 1; r < rec.Rating + 400; r++)
		{
			var next = RankLadder.Of(r, rec.Matches);
			if (!next.SameRung(rank)) return (r - rec.Rating) + " to " + next.Label;
		}
		return "Top of the ladder";
	}

	private static string Ago(long t)
	{
		var s = DateTimeOffset.UtcNow.ToUnixTimeSeconds() - t;
		if (s < 90) return "just now";
		if (s < 3600) return s / 60 + "m ago";
		if (s < 86400) return s / 3600 + "h ago";
		return s / 86400 + "d ago";
	}

	private static void PopIn(Transform t) { t.localScale = Vector3.one * 0.9f; t.gameObject.AddComponent<PopInAnim>(); }

	// --- the post-round animation -----------------------------------------------------------------------------

	public static void PlayResult(RankedMode mode, Rank before, ModeRecord after, int ratingBefore, RankedMatch match)
	{
		if (_result != null) UnityEngine.Object.Destroy(_result);
		_result = Overlay("RankedResult", 0f);
		_result.AddComponent<ResultAnim>().Setup(_result, mode, before, after, ratingBefore, match);
	}

	private sealed class BadgeIdle : MonoBehaviour
	{
		private void Update()
		{
			float t = Time.unscaledTime;
			transform.localPosition = new Vector3(transform.localPosition.x, 40f + Mathf.Sin(t * 1.6f) * 6f, 0f);
			transform.localRotation = Quaternion.Euler(0, 0, Mathf.Sin(t * 0.9f) * 2.5f);
		}
	}

	private sealed class PopInAnim : MonoBehaviour
	{
		private float _t;
		private void Update()
		{
			_t += Time.unscaledDeltaTime * 5f;
			float s = _t >= 1f ? 1f : 1f + (Mathf.Sin(_t * Mathf.PI) * 0.06f) - (1f - _t) * 0.1f;
			transform.localScale = Vector3.one * s;
			if (_t >= 1f) Destroy(this);
		}
	}

	/// <summary>
	/// Dim in → the old badge drops in with a bounce → the rating counts to the new value while the bar fills → on a
	/// rank change the badge flashes, swaps with a punch and a ring bursts ("RANK UP" / "RANK DOWN") → fades out after
	/// a few seconds, or on a click.
	/// </summary>
	private sealed class ResultAnim : MonoBehaviour
	{
		private Image _dim, _badge, _flash, _bar;
		private TextMeshProUGUI _title, _rating, _delta, _place, _rankText;
		private readonly List<Image> _rings = new List<Image>();
		private Rank _before, _after;
		private ModeRecord _rec;
		private int _from, _to;
		private float _t;
		private bool _swapped, _closing;
		private float _closeAt = 6.5f;
		private bool _numbers;

		public void Setup(GameObject root, RankedMode mode, Rank before, ModeRecord rec, int from, RankedMatch match)
		{
			_before = before; _rec = rec; _after = rec.Rank; _from = from; _to = rec.Rating;
			_numbers = RankedService.Profile.ShowRatingNumbers;
			var t = root.transform;
			_dim = t.Find("Dim").GetComponent<Image>();
			var btn = _dim.gameObject.AddComponent<Button>();
			btn.onClick.AddListener(() => _closing = true);

			_place = Label(t, (match.Place == 1 ? "<color=#ffd166>VICTORY</color>" : "#" + match.Place + " of " + match.Of) + "\n<size=45%>" + ModeName(mode) + " · Ranked</size>",
				new Vector2(0, 300), new Vector2(1000, 140), 64, TextAlignmentOptions.Center);
			_badge = Rect(t, "Badge", new Vector2(0, 60), new Vector2(260, 260)).AddComponent<Image>();
			_badge.sprite = Badge(before);
			_badge.preserveAspect = true;
			_badge.raycastTarget = false;
			for (int i = 0; i < 3; i++)
			{
				var ring = Rect(t, "Ring", new Vector2(0, 60), new Vector2(260, 260)).AddComponent<Image>();
				ring.sprite = RingSprite();
				ring.raycastTarget = false;
				ring.color = Color.clear;
				_rings.Add(ring);
			}
			_flash = Rect(t, "Flash", Vector2.zero, Vector2.zero).AddComponent<Image>();
			var frt = (RectTransform)_flash.transform; frt.anchorMin = Vector2.zero; frt.anchorMax = Vector2.one;
			_flash.color = Color.clear; _flash.raycastTarget = false;
			_rankText = Label(t, before.Label, new Vector2(0, -110), new Vector2(700, 60), 44, TextAlignmentOptions.Center);
			_rating = Label(t, "", new Vector2(-60, -165), new Vector2(300, 46), 34, TextAlignmentOptions.Right);
			_delta = Label(t, "", new Vector2(110, -165), new Vector2(240, 46), 34, TextAlignmentOptions.Left);
			_bar = Bar(t, new Vector2(0, -210), new Vector2(420, 16), (float)before.Progress, Color.white);
			_title = Label(t, "", new Vector2(0, -270), new Vector2(900, 70), 52, TextAlignmentOptions.Center);
			_delta.text = !_numbers ? "" : match.Delta >= 0 ? "<color=#5bf08f>+" + match.Delta + "</color>" : "<color=#ff6b6b>" + match.Delta + "</color>";
			if (!_numbers) _rating.text = "";
			Tint(before);
			if (!before.SameRung(_after) || before.Tier != _after.Tier) _closeAt = 7.5f;
		}

		private void Tint(Rank r)
		{
			ColorUtility.TryParseHtmlString(r.Tier >= 0 ? r.Color : "#9aa4ad", out var c);
			_rankText.color = c;
			_bar.color = c;
		}

		private static Sprite _ring;
		private static Sprite RingSprite()
		{
			if (_ring != null) return _ring;
			const int N = 128;
			var tex = new Texture2D(N, N, TextureFormat.RGBA32, false);
			var px = new Color32[N * N];
			for (int y = 0; y < N; y++) for (int x = 0; x < N; x++)
			{
				float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(N / 2f, N / 2f)) / (N / 2f);
				float a = Mathf.Clamp01(1f - Mathf.Abs(d - 0.9f) / 0.08f);
				px[y * N + x] = new Color(1f, 1f, 1f, a);
			}
			tex.SetPixels32(px); tex.Apply();
			return _ring = Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f));
		}

		private static float EaseOutBack(float x) { const float c1 = 1.70158f, c3 = c1 + 1f; return 1f + c3 * Mathf.Pow(x - 1f, 3) + c1 * Mathf.Pow(x - 1f, 2); }

		private void Update()
		{
			_t += Time.unscaledDeltaTime;
			if (_closing || _t > _closeAt)
			{
				float a = _dim.color.a - Time.unscaledDeltaTime * 2f;
				foreach (var g in GetComponentsInChildren<Graphic>()) { var c = g.color; c.a = Mathf.Max(0f, Mathf.Min(c.a, a / 0.7f)); g.color = c; }
				_dim.color = new Color(0, 0, 0, Mathf.Max(0f, a));
				if (a <= 0f) Destroy(gameObject);
				return;
			}
			_dim.color = new Color(0f, 0f, 0f, Mathf.Clamp01(_t / 0.35f) * 0.7f);

			// badge drop-in
			float drop = Mathf.Clamp01((_t - 0.2f) / 0.6f);
			_badge.transform.localScale = Vector3.one * Mathf.Max(0f, EaseOutBack(drop));
			_badge.transform.localRotation = Quaternion.Euler(0, 0, (1f - drop) * -20f);
			_place.transform.localScale = Vector3.one * (0.8f + 0.2f * EaseOutBack(Mathf.Clamp01(_t / 0.5f)));

			// rating count + bar fill (1.0 s .. 2.6 s)
			float k = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01((_t - 1f) / 1.6f));
			int shown = Mathf.RoundToInt(Mathf.Lerp(_from, _to, k));
			if (_numbers) _rating.text = shown.ToString();
			// The bar follows the counting rating within the old rung, pins at the end it is leaving, and after the
			// swap shows the new rung's progress.
			var live = RankLadder.Of(shown, _rec.Matches);
			float fillTo = _swapped || live.SameRung(_before) ? (float)live.Progress : _to >= _from ? 1f : 0f;
			var rt = (RectTransform)_bar.transform;
			rt.localScale = new Vector3(Mathf.Clamp01(fillTo), 1f, 1f);

			// rank change at 2.7 s
			if (!_swapped && _t > 2.7f)
			{
				_swapped = true;
				bool changed = _before.Tier != _after.Tier || _before.Division != _after.Division;
				_badge.sprite = Badge(_after);
				_rankText.text = _after.Label;
				Tint(_after);
				if (changed)
				{
					bool up = _after.Above(_before) || _before.Tier < 0;
					_title.text = _before.Tier < 0 ? "<color=#ffd166>RANKED!</color>" : up ? "<color=#5bf08f>RANK UP</color>" : "<color=#ff6b6b>RANK DOWN</color>";
					_flash.color = up ? new Color(1f, 1f, 1f, 0.75f) : new Color(1f, 0.2f, 0.2f, 0.35f);
					_badge.transform.localScale = Vector3.one * 1.35f;
				}
				else if (_after.Tier < 0) _title.text = "<size=70%>Placement " + (RankMath.PlacementMatches - _after.PlacementsLeft) + " / " + RankMath.PlacementMatches + "</size>";
			}
			if (_swapped)
			{
				float since = _t - 2.7f;
				_flash.color = new Color(_flash.color.r, _flash.color.g, _flash.color.b, Mathf.Max(0f, _flash.color.a - Time.unscaledDeltaTime * 1.8f));
				if (_badge.transform.localScale.x > 1f) _badge.transform.localScale = Vector3.one * Mathf.Lerp(_badge.transform.localScale.x, 1f, Time.unscaledDeltaTime * 6f);
				_title.transform.localScale = Vector3.one * (1f + 0.25f * Mathf.Max(0f, 1f - since * 3f));
				ColorUtility.TryParseHtmlString(_after.Tier >= 0 ? _after.Accent : "#ffffff", out var ac);
				for (int i = 0; i < _rings.Count; i++)
				{
					float r = since - i * 0.18f;
					if (r < 0f || r > 1.2f) { _rings[i].color = Color.clear; continue; }
					_rings[i].transform.localScale = Vector3.one * (1f + r * 1.6f);
					ac.a = Mathf.Clamp01(1f - r / 1.2f) * 0.8f;
					_rings[i].color = ac;
				}
				// a slow shimmer on the badge after the swap
				_badge.color = Color.Lerp(Color.white, new Color(1.2f, 1.2f, 1.2f), 0.5f + 0.5f * Mathf.Sin(since * 5f));
			}
		}
	}
}
