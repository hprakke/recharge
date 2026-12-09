using System;
using System.Collections.Generic;
using System.Text;
using Newtonsoft.Json.Linq;
using Recharge.Core.Json;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using Object = UnityEngine.Object;

// A player's Recharge look beyond name colour and picture (#7): the profile frame around the picture, the picture's
// shape and the name effects. The app samples the frame into RingSamples colours (account/gameStyle.ts) and writes it
// to identity.json; players swap looks through the relay's generic game_msg ("lk"), since the relay forwards only the
// state fields it knows. Drawn the same way above the player (Ghosts.cs) and in the chat box (MpChatRows).
internal sealed class MpLook
{
	public const int RingSamples = 72;
	private static readonly string[] Shapes = { "circle", "squircle", "hex", "diamond" };

	public Color32[] Ring; // clockwise from the top; null = no frame
	public bool RingSquare, RingSpin, RingGap;
	public float RingWeight = 0.08f;
	public string Shape = "circle";
	public bool Shimmer, Glow, Outline, Pixel, Rainbow, Pulse;
	public Color? FxColor;
	public string Key = ""; // identity of the look, for caches and change checks

	public bool AnimatedName => Shimmer || Rainbow || Pulse;

	// identity.json, written by the app's mp.identity (already validated there; checked again, it's a file on disk).
	public static MpLook FromIdentity(JObject jo)
	{
		var look = new MpLook();
		if (jo["ring"] is JArray ring && ring.Count == RingSamples)
		{
			var colors = new Color32[RingSamples];
			bool ok = true;
			for (int i = 0; i < RingSamples && ok; i++) ok = TryHex8((string)ring[i], 1, out colors[i]);
			if (ok)
			{
				look.Ring = colors;
				look.RingSquare = jo["ringSquare"]?.Type == JTokenType.Boolean && (bool)jo["ringSquare"];
				look.RingSpin = jo["ringSpin"]?.Type == JTokenType.Boolean && (bool)jo["ringSpin"];
				look.RingGap = jo["ringGap"]?.Type == JTokenType.Boolean && (bool)jo["ringGap"];
				look.RingWeight = ClampWeight(jo["ringWeight"]?.Type == JTokenType.Float || jo["ringWeight"]?.Type == JTokenType.Integer ? (float)jo["ringWeight"] : 0.08f);
			}
		}
		look.Shape = ValidShape((string)jo["shape"]);
		if (jo["nameFx"] is JArray fx) foreach (var e in fx) look.SetEffect((string)e);
		look.FxColor = ParseHex6((string)jo["fxColor"]);
		look.BuildKey();
		return look;
	}

	// game_msg payload: { k:"lk", r: 72 x RRGGBBAA (no '#'), f: 1 square | 2 spin | 4 gap, w, s: shape, x: "fx,fx", c: "#rrggbb" }
	public JObject ToWire()
	{
		var o = new JObject { ["k"] = "lk", ["s"] = Shape };
		if (Ring != null)
		{
			var sb = new StringBuilder(RingSamples * 8);
			foreach (var c in Ring) sb.Append(c.r.ToString("X2")).Append(c.g.ToString("X2")).Append(c.b.ToString("X2")).Append(c.a.ToString("X2"));
			o["r"] = sb.ToString();
			o["f"] = (RingSquare ? 1 : 0) | (RingSpin ? 2 : 0) | (RingGap ? 4 : 0);
			o["w"] = Math.Round(RingWeight, 3);
		}
		var fx = new List<string>();
		if (Shimmer) fx.Add("shimmer");
		if (Glow) fx.Add("glow");
		if (Outline) fx.Add("outline");
		if (Pixel) fx.Add("pixel");
		if (Rainbow) fx.Add("rainbow");
		if (Pulse) fx.Add("pulse");
		if (fx.Count > 0) o["x"] = string.Join(",", fx);
		if (FxColor.HasValue) o["c"] = "#" + ColorUtility.ToHtmlStringRGB(FxColor.Value);
		return o;
	}

	// A peer's look: everything is validated, anything malformed is dropped rather than guessed.
	public static MpLook FromWire(JsonObject p)
	{
		var look = new MpLook();
		string r = Str(p, "r");
		if (r != null && r.Length == RingSamples * 8)
		{
			var colors = new Color32[RingSamples];
			bool ok = true;
			for (int i = 0; i < RingSamples && ok; i++) ok = TryHex8(r.Substring(i * 8, 8), 0, out colors[i]);
			if (ok)
			{
				look.Ring = colors;
				int f = p.TryGetValue("f", out var fn) && fn is JsonNumber fnum ? SafeInt(fnum) : 0;
				look.RingSquare = (f & 1) != 0;
				look.RingSpin = (f & 2) != 0;
				look.RingGap = (f & 4) != 0;
				look.RingWeight = ClampWeight(p.TryGetValue("w", out var wn) && wn is JsonNumber wnum ? SafeFloat(wnum, 0.08f) : 0.08f);
			}
		}
		look.Shape = ValidShape(Str(p, "s"));
		var x = Str(p, "x");
		if (x != null && x.Length <= 80) foreach (var e in x.Split(',')) look.SetEffect(e);
		look.FxColor = ParseHex6(Str(p, "c"));
		look.BuildKey();
		return look;
	}

	private void SetEffect(string e)
	{
		switch (e)
		{
			case "shimmer": Shimmer = true; break;
			case "glow": Glow = true; break;
			case "outline": Outline = true; break;
			case "pixel": Pixel = true; break;
			case "rainbow": Rainbow = true; break;
			case "pulse": Pulse = true; break;
		}
	}

	private void BuildKey()
	{
		var w = ToWire();
		Key = w.ToString(Newtonsoft.Json.Formatting.None);
	}

	private static string ValidShape(string s) => s != null && Array.IndexOf(Shapes, s) >= 0 ? s : "circle";
	private static float ClampWeight(float w) => float.IsNaN(w) ? 0.08f : Mathf.Clamp(w, 0f, 0.3f);
	private static string Str(JsonObject p, string key) => p.TryGetValue(key, out var n) && n is JsonString s ? s.Value : null;
	private static int SafeInt(JsonNumber n) { try { return (int)n.AsDouble(); } catch { return 0; } }
	private static float SafeFloat(JsonNumber n, float fallback) { try { return (float)n.AsDouble(); } catch { return fallback; } }

	private static bool TryHex8(string s, int start, out Color32 c)
	{
		c = default;
		if (s == null || s.Length != start + 8) return false;
		if (start == 1 && s[0] != '#') return false;
		var b = new byte[4];
		for (int i = 0; i < 4; i++)
		{
			int hi = HexVal(s[start + i * 2]), lo = HexVal(s[start + i * 2 + 1]);
			if (hi < 0 || lo < 0) return false;
			b[i] = (byte)(hi * 16 + lo);
		}
		c = new Color32(b[0], b[1], b[2], b[3]);
		return true;
	}

	private static int HexVal(char ch) =>
		ch >= '0' && ch <= '9' ? ch - '0' : ch >= 'a' && ch <= 'f' ? ch - 'a' + 10 : ch >= 'A' && ch <= 'F' ? ch - 'A' + 10 : -1;

	private static Color? ParseHex6(string s)
	{
		if (s == null || s.Length != 7 || s[0] != '#') return null;
		for (int i = 1; i < 7; i++) if (HexVal(s[i]) < 0) return null;
		return ColorUtility.TryParseHtmlString(s, out var c) ? c : (Color?)null;
	}
}

// Who looks like what: peers by relay id (from their "lk" messages), the local player from identity.json.
internal static class MpLooks
{
	private static readonly Dictionary<int, MpLook> _byId = new Dictionary<int, MpLook>();

	public static void Set(int id, MpLook look) => _byId[id] = look;
	public static MpLook Get(int id) => _byId.TryGetValue(id, out var l) ? l : null;
	public static void Clear() => _byId.Clear();
	public static MpLook Local => MpNetworkManager.GetLocalLook();

	// A chat line names its sender, not their id: match the name against the lobby's players (and ourselves).
	public static bool TryFindSender(string plainName, out MpLook look, out string avatarPath, out string[] stops, out Color solid)
	{
		look = null; avatarPath = null; stops = null; solid = Color.white;
		if (string.IsNullOrEmpty(plainName)) return false;
		var local = MpNetworkManager.SanitizeForRichText(MpNetworkManager.GetDisplayName());
		if (plainName == local)
		{
			look = Local;
			avatarPath = MpNetworkManager.GetAvatarPath();
			var packed = MpNetworkManager.GetNameGradientPacked();
			stops = string.IsNullOrEmpty(packed) ? null : packed.Split(',');
			ColorUtility.TryParseHtmlString(MpNetworkManager.GetNameColorHex(), out solid);
			return true;
		}
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return false;
		foreach (var p in mgr.LastSnapshotPlayers)
		{
			if (MpNetworkManager.SanitizeForRichText(p.name ?? "") != plainName) continue;
			look = Get(p.id);
			avatarPath = string.IsNullOrEmpty(p.avatar) ? null : p.avatar;
			stops = !string.IsNullOrEmpty(p.nameGradient) && p.nameGradient.Contains(",") ? p.nameGradient.Split(',') : null;
			if (!ColorUtility.TryParseHtmlString(p.nameColor ?? "", out solid)) solid = Color.white;
			return true;
		}
		return false;
	}
}

// Picture and frame textures, built once per picture/shape and per frame look.
internal static class MpAvatarArt
{
	private const int FaceSize = 128;
	private const int RingSize = 128;
	private const float GapWidth = 0.04f;
	private static readonly Dictionary<string, Sprite> _faces = new Dictionary<string, Sprite>();
	private static readonly Dictionary<string, Sprite> _rings = new Dictionary<string, Sprite>();

	// The outline the picture is cut to: a square frame forces a square, as in the app.
	public static string ShapeOf(MpLook look) => look == null ? "circle" : look.Ring != null && look.RingSquare ? "square" : look.Shape;

	// The picture's size as a fraction of the whole (ring included): the frame band and its gap sit inside the box.
	public static float FaceFraction(MpLook look) => look?.Ring == null ? 1f : 1f - 2f * (look.RingWeight + (look.RingGap ? GapWidth : 0f));

	// Points in [-0.5, 0.5]^2, y up. Matches the clip shapes in styles/profile.css (pa-shape-*).
	public static bool Inside(string shape, float x, float y)
	{
		float ax = Mathf.Abs(x), ay = Mathf.Abs(y);
		switch (shape)
		{
			case "square": return ax <= 0.5f && ay <= 0.5f;
			case "squircle":
			{
				float dx = Mathf.Max(ax - 0.26f, 0f), dy = Mathf.Max(ay - 0.26f, 0f);
				return ax <= 0.5f && ay <= 0.5f && dx * dx + dy * dy <= 0.24f * 0.24f;
			}
			case "hex": return ay <= 0.47f && ax <= 0.5f - 0.25f * ay / 0.47f;
			case "diamond": return ay < 0.5f && ax <= 0.5f - 0.1f * Mathf.Floor(ay / 0.1f);
			default: return x * x + y * y <= 0.25f;
		}
	}

	// The hub picture cut to the shape (centre-cropped square); null until it has downloaded.
	public static Sprite Face(string path, string shape)
	{
		var tex = MpImageCache.GetTexture(path);
		if (tex == null) return null;
		var key = path + "|" + shape;
		if (_faces.TryGetValue(key, out var cached) && cached != null) return cached;
		Sprite sprite;
		try
		{
			var src = tex.GetPixels32();
			int w = tex.width, h = tex.height, side = Mathf.Min(w, h), ox = (w - side) / 2, oy = (h - side) / 2;
			var px = new Color32[FaceSize * FaceSize];
			for (int y = 0; y < FaceSize; y++)
			for (int x = 0; x < FaceSize; x++)
			{
				var c = src[(oy + y * side / FaceSize) * w + ox + x * side / FaceSize];
				int inside = 0;
				for (int s = 0; s < 4; s++)
					if (Inside(shape, (x + 0.25f + 0.5f * (s & 1)) / FaceSize - 0.5f, (y + 0.25f + 0.5f * (s >> 1)) / FaceSize - 0.5f)) inside++;
				c.a = (byte)(c.a * inside / 4);
				px[y * FaceSize + x] = c;
			}
			sprite = MakeSprite(px, FaceSize);
		}
		catch (Exception e)
		{
			// A texture we can't read back: show it uncut rather than not at all.
			Debug.Log("[MpLook] picture " + path + " can't be cut to shape (" + e.GetType().Name + "); drawing it square");
			sprite = MpImageCache.Get(path);
		}
		_faces[key] = sprite;
		return sprite;
	}

	// The frame band (and its dark gap), or null when the look has no frame.
	public static Sprite Ring(MpLook look)
	{
		if (look?.Ring == null) return null;
		if (_rings.TryGetValue(look.Key, out var cached) && cached != null) return cached;
		var shape = ShapeOf(look);
		float inner = 1f - 2f * look.RingWeight;
		float face = FaceFraction(look);
		var gapColor = new Color32(16, 16, 16, 255);
		var px = new Color32[RingSize * RingSize];
		for (int y = 0; y < RingSize; y++)
		for (int x = 0; x < RingSize; x++)
		{
			float r = 0, g = 0, b = 0, a = 0;
			for (int s = 0; s < 4; s++)
			{
				float fx = (x + 0.25f + 0.5f * (s & 1)) / RingSize - 0.5f, fy = (y + 0.25f + 0.5f * (s >> 1)) / RingSize - 0.5f;
				if (!Inside(shape, fx, fy)) continue;
				Color32 c;
				if (inner > 0f && Inside(shape, fx / inner, fy / inner))
				{
					if (!look.RingGap || face <= 0f || Inside(shape, fx / face, fy / face)) continue;
					c = gapColor;
				}
				else c = RingAt(look.Ring, fx, fy);
				// Premultiplied sum, so transparent dashes don't darken their edges.
				r += c.r * c.a; g += c.g * c.a; b += c.b * c.a; a += c.a;
			}
			px[y * RingSize + x] = a <= 0f ? new Color32(0, 0, 0, 0) : new Color32((byte)(r / a), (byte)(g / a), (byte)(b / a), (byte)(a / 4f));
		}
		var sprite = MakeSprite(px, RingSize);
		_rings[look.Key] = sprite;
		return sprite;
	}

	// The ring colour at a point: angle clockwise from the top, between the two nearest samples.
	private static Color32 RingAt(Color32[] ring, float x, float y)
	{
		float deg = Mathf.Atan2(x, y) * Mathf.Rad2Deg;
		if (deg < 0f) deg += 360f;
		float pos = deg / 360f * ring.Length - 0.5f;
		int i0 = Mathf.FloorToInt(pos);
		float t = pos - i0;
		var a = ring[((i0 % ring.Length) + ring.Length) % ring.Length];
		var b = ring[(i0 + 1) % ring.Length];
		// Like the app: a transparent end keeps the other end's colour and only fades.
		var ca = a.a == 0 ? b : a;
		var cb = b.a == 0 ? a : b;
		return new Color32(
			(byte)Mathf.Lerp(ca.r, cb.r, t), (byte)Mathf.Lerp(ca.g, cb.g, t), (byte)Mathf.Lerp(ca.b, cb.b, t), (byte)Mathf.Lerp(a.a, b.a, t));
	}

	private static Sprite MakeSprite(Color32[] px, int size)
	{
		var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
		tex.SetPixels32(px);
		tex.Apply();
		return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
	}

	// The app spins frames once every 3 s (styles/profile.css pavatar-spin).
	public static float SpinAngle(MpLook look) => look != null && look.Ring != null && look.RingSpin ? -(Time.unscaledTime % 3f) / 3f * 360f : 0f;
}

// Name colours and effects as rich text, the same for the nameplate (TextMesh) and the chat box (TMP).
internal static class MpNameFx
{
	public static readonly Color DefaultEdge = new Color32(0x0c, 0x1a, 0x10, 0xff);

	// Per-character <color> spans: the gradient (or solid colour), hue-cycled for rainbow, with the shimmer glint
	// sweeping across. Same timings as styles/profile.css (pn-shim 2.8 s, pn-hue 6 s, pn-pulse 1.8 s).
	public static string Markup(string safeName, string[] stops, Color solid, MpLook look, float time, float alpha)
	{
		if (string.IsNullOrEmpty(safeName)) return "";
		int n = safeName.Length;
		float a = Mathf.Clamp01(alpha) * PulseAlpha(look, time);
		float sweep = -1f + 3f * ((time % 2.8f) / 2.8f);
		var sb = new StringBuilder(n * 28);
		for (int i = 0; i < n; i++)
		{
			float t = n <= 1 ? 0f : (float)i / (n - 1);
			Color c = stops != null && stops.Length >= 2 ? Lerp(stops, t) : solid;
			if (look != null && look.Rainbow)
			{
				Color.RGBToHSV(c, out float h, out float s, out float v);
				c = Color.HSVToRGB(Mathf.Repeat(h + time / 6f, 1f), s, v);
			}
			if (look != null && look.Shimmer)
			{
				float pos = (i + 0.5f) / n;
				float glint = 0.95f * Mathf.Max(0f, 1f - Mathf.Abs(sweep - pos) / 0.3f);
				c = Color.Lerp(c, Color.white, glint);
			}
			c.a = a;
			sb.Append("<color=#").Append(ColorUtility.ToHtmlStringRGBA(c)).Append('>').Append(safeName[i]).Append("</color>");
		}
		return sb.ToString();
	}

	public static float PulseScale(MpLook look, float time) => look != null && look.Pulse ? 1f + 0.06f * Wave(time) : 1f;
	private static float PulseAlpha(MpLook look, float time) => look != null && look.Pulse ? Mathf.Lerp(0.88f, 1f, Wave(time)) : 1f;
	private static float Wave(float time) => 0.5f - 0.5f * Mathf.Cos(2f * Mathf.PI * time / 1.8f);

	public static Color Edge(MpLook look) => look?.FxColor ?? DefaultEdge;
	public static Color Glow(MpLook look, string[] stops, Color solid) =>
		look?.FxColor ?? (stops != null && stops.Length >= 1 && ColorUtility.TryParseHtmlString(stops[0], out var c) ? c : solid);

	private static Color Lerp(string[] stops, float t)
	{
		float scaled = Mathf.Clamp01(t) * (stops.Length - 1);
		int lo = Mathf.Min((int)scaled, stops.Length - 2);
		ColorUtility.TryParseHtmlString(stops[lo], out var a);
		ColorUtility.TryParseHtmlString(stops[lo + 1], out var b);
		return Color.Lerp(a, b, scaled - lo);
	}

	// Strips rich-text tags: a chat line's name part arrives as <color=..>name</color>.
	public static string PlainText(string markup)
	{
		if (string.IsNullOrEmpty(markup)) return "";
		var sb = new StringBuilder(markup.Length);
		bool inTag = false;
		foreach (var ch in markup)
		{
			if (ch == '<') { inTag = true; continue; }
			if (ch == '>' && inTag) { inTag = false; continue; }
			if (!inTag) sb.Append(ch);
		}
		return sb.ToString();
	}
}

// One chat line drawn as [picture+frame] [styled name] [text], shared by the in-game chat box and the lobby panel.
// The text follows the name (it used to be pushed to the far right). Animated names and spinning frames tick here.
internal sealed class MpChatRow : MonoBehaviour
{
	private const float NameMaxWidth = 170f;
	private const float Gap = 6f;

	private TextMeshProUGUI _name;
	private Image _face;
	private Image _ring;
	private RectTransform _ringRt;
	private MpLook _look;
	private string _safeName;
	private string[] _stops;
	private Color _solid;
	private string _avatarPath;
	private float _nextTick;
	private string _unresolved; // a sender not known yet (their first position update hasn't arrived)
	private float _nextResolve, _resolveUntil;
	public float Height { get; private set; }

	// Bumped when a row's sender becomes known: the chat views redraw so the line gets its picture and colours.
	public static int ResolveVersion { get; private set; }

	// Builds the row under parent (anchored top-left at the given y, full width). fontSize sets the picture size too.
	public static MpChatRow Build(Transform parent, TMP_FontAsset font, string line, float width, float fontSize, bool outlined, float y, bool fromTop)
	{
		var colonIdx = line.IndexOf(": ", StringComparison.Ordinal);
		var namePart = colonIdx >= 0 ? line.Substring(0, colonIdx) : null;
		var messagePart = colonIdx >= 0 ? line.Substring(colonIdx + 2) : line;

		var rowGo = new GameObject("ChatRow", typeof(RectTransform));
		rowGo.transform.SetParent(parent, false);
		var row = rowGo.AddComponent<MpChatRow>();
		var rowRt = (RectTransform)rowGo.transform;
		rowRt.anchorMin = new Vector2(0, fromTop ? 1 : 0);
		rowRt.anchorMax = new Vector2(1, fromTop ? 1 : 0);
		rowRt.pivot = new Vector2(0.5f, fromTop ? 1f : 0f);

		float pic = Mathf.Round(fontSize * 1.35f);
		float x = 0f;
		bool known = false;
		if (namePart != null)
		{
			var plain = MpNameFx.PlainText(namePart);
			known = MpLooks.TryFindSender(plain, out row._look, out row._avatarPath, out row._stops, out row._solid);
			row._safeName = plain;
			if (!known) { row._unresolved = plain; row._resolveUntil = Time.unscaledTime + 30f; }
			if (known && row._avatarPath != null)
			{
				row._ring = NewImage(rowGo.transform, "Ring", pic);
				row._ringRt = (RectTransform)row._ring.transform;
				row._face = NewImage(rowGo.transform, "Picture", pic);
				x = pic + Gap;
			}
		}

		TextMeshProUGUI NewText(string name)
		{
			var go = new GameObject(name, typeof(RectTransform));
			go.transform.SetParent(rowGo.transform, false);
			var tmp = go.AddComponent<TextMeshProUGUI>();
			if (font != null) tmp.font = font;
			tmp.fontSize = fontSize;
			tmp.alignment = TextAlignmentOptions.TopLeft;
			tmp.color = Color.white;
			if (outlined) { tmp.outlineWidth = 0.18f; tmp.outlineColor = new Color32(0, 0, 0, 255); }
			var rt = (RectTransform)go.transform;
			rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
			rt.pivot = new Vector2(0, 1);
			return tmp;
		}

		float nameWidth = 0f, nameHeight = 0f;
		if (namePart != null)
		{
			row._name = NewText("Name");
			row._name.enableWordWrapping = false;
			row._name.overflowMode = TextOverflowModes.Ellipsis;
			row._name.text = known ? row.NameMarkup() : namePart;
			ApplyNameOutline(row._name, row._look, row._stops, row._solid, outlined);
			var namePref = row._name.GetPreferredValues(row._name.text);
			nameWidth = Mathf.Min(namePref.x + 2f, NameMaxWidth);
			// As tall as the font needs: the lobby panel's pixel font is taller than fontSize, and TMP hides
			// text that doesn't fit its box.
			nameHeight = Mathf.Max(fontSize * 1.3f, namePref.y);
			var nrt = (RectTransform)row._name.transform;
			nrt.anchoredPosition = new Vector2(x, 0);
			nrt.sizeDelta = new Vector2(nameWidth, nameHeight);
			x += nameWidth + Gap;
		}

		var msg = NewText("Message");
		msg.enableWordWrapping = true;
		msg.overflowMode = TextOverflowModes.Ellipsis;
		msg.maxVisibleLines = 2;
		msg.text = messagePart;
		float msgWidth = Mathf.Max(40f, width - x);
		float msgHeight = Mathf.Min(msg.GetPreferredValues(messagePart, msgWidth, 0f).y, fontSize * 2.6f);
		var mrt = (RectTransform)msg.transform;
		mrt.anchoredPosition = new Vector2(x, 0);
		mrt.sizeDelta = new Vector2(msgWidth, msgHeight);

		row.Height = Mathf.Max(msgHeight, nameHeight, fontSize * 1.3f, row._face != null ? pic + 2f : 0f);
		rowRt.sizeDelta = new Vector2(0, row.Height);
		rowRt.anchoredPosition = new Vector2(0, y);
		row.Tick(force: true);
		return row;
	}

	private static Image NewImage(Transform parent, string name, float size)
	{
		var go = new GameObject(name, typeof(RectTransform), typeof(Image));
		go.transform.SetParent(parent, false);
		var rt = (RectTransform)go.transform;
		rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
		rt.pivot = new Vector2(0.5f, 0.5f);
		rt.sizeDelta = new Vector2(size, size);
		rt.anchoredPosition = new Vector2(size / 2f, -size / 2f);
		var img = go.GetComponent<Image>();
		img.raycastTarget = false;
		img.preserveAspect = true;
		img.enabled = false;
		return img;
	}

	// TMP has no drop shadow without a material change: outline and glow map onto its outline; pixel shadow is skipped.
	private static void ApplyNameOutline(TextMeshProUGUI tmp, MpLook look, string[] stops, Color solid, bool outlined)
	{
		if (look == null) return;
		if (look.Outline) { tmp.outlineWidth = 0.22f; tmp.outlineColor = MpNameFx.Edge(look); }
		else if (look.Glow) { var g = MpNameFx.Glow(look, stops, solid); g.a = 0.6f; tmp.outlineWidth = 0.28f; tmp.outlineColor = g; }
		else if (!outlined) tmp.outlineWidth = 0f;
	}

	private string NameMarkup() => MpNameFx.Markup(_safeName, _stops, _solid, _look, Time.unscaledTime, 1f);

	private void Update() => Tick(force: false);

	private void Tick(bool force)
	{
		if (_unresolved != null && Time.unscaledTime >= _nextResolve)
		{
			_nextResolve = Time.unscaledTime + 0.5f;
			if (MpLooks.TryFindSender(_unresolved, out _, out _, out _, out _)) { _unresolved = null; ResolveVersion++; }
			else if (Time.unscaledTime > _resolveUntil) _unresolved = null; // they left; keep the plain line
		}
		if (_face != null && !_face.enabled)
		{
			var shape = MpAvatarArt.ShapeOf(_look);
			MpImageCache.Request(_avatarPath);
			var face = MpAvatarArt.Face(_avatarPath, shape);
			if (face != null)
			{
				_face.sprite = face;
				_face.enabled = true;
				float full = ((RectTransform)_face.transform).sizeDelta.x;
				((RectTransform)_face.transform).sizeDelta = Vector2.one * full * MpAvatarArt.FaceFraction(_look);
				var ring = MpAvatarArt.Ring(_look);
				if (ring != null) { _ring.sprite = ring; _ring.enabled = true; }
			}
		}
		if (_ringRt != null && _ring.enabled && _look != null && _look.RingSpin)
			_ringRt.localRotation = Quaternion.Euler(0, 0, MpAvatarArt.SpinAngle(_look));
		if (_name == null || _look == null || !_look.AnimatedName) return;
		if (!force && Time.unscaledTime < _nextTick) return;
		_nextTick = Time.unscaledTime + 1f / 20f;
		_name.text = NameMarkup();
		float s = MpNameFx.PulseScale(_look, Time.unscaledTime);
		_name.transform.localScale = new Vector3(s, s, 1f);
	}
}
