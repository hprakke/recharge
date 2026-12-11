using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// Shared bits for the newer DOTnet HUDs (King of the Hill, Race, the corner readout, the speedrun timer): a screen
/// overlay canvas at 1920x1080 reference like the other HUDs, outlined labels, and world-space circles drawn with a
/// LineRenderer (as Battle Royale draws its zone).
/// </summary>
internal static class MpHudKit
{
	private static Material _lineMat;

	public static GameObject Canvas(string name, int sortingOrder)
	{
		var go = new GameObject(name, typeof(Canvas), typeof(CanvasScaler));
		Object.DontDestroyOnLoad(go);
		var canvas = go.GetComponent<Canvas>();
		canvas.renderMode = RenderMode.ScreenSpaceOverlay;
		canvas.sortingOrder = sortingOrder;
		var scaler = go.GetComponent<CanvasScaler>();
		scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
		scaler.referenceResolution = new Vector2(1920, 1080);
		scaler.matchWidthOrHeight = 0.5f;
		return go;
	}

	public static TextMeshProUGUI Text(Transform parent, string name, Vector2 anchor, Vector2 pos, Vector2 size, float fontSize, TextAlignmentOptions align)
	{
		var go = new GameObject(name, typeof(RectTransform));
		go.transform.SetParent(parent, false);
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
		t.raycastTarget = false;
		return t;
	}

	public static Image Box(Transform parent, string name, Vector2 anchor, Vector2 pos, Vector2 size, Color color)
	{
		var go = new GameObject(name, typeof(RectTransform), typeof(Image));
		go.transform.SetParent(parent, false);
		var rt = (RectTransform)go.transform;
		rt.anchorMin = rt.anchorMax = anchor;
		rt.pivot = anchor;
		rt.anchoredPosition = pos;
		rt.sizeDelta = size;
		var img = go.GetComponent<Image>();
		img.color = color;
		img.raycastTarget = false;
		return img;
	}

	public static LineRenderer Line(string name, float width, int sort)
	{
		var go = new GameObject(name);
		Object.DontDestroyOnLoad(go);
		var lr = go.AddComponent<LineRenderer>();
		lr.useWorldSpace = true;
		lr.widthMultiplier = width;
		lr.sortingOrder = sort;
		if (_lineMat == null)
		{
			var shader = Shader.Find("Sprites/Default");
			_lineMat = shader != null ? new Material(shader) : null;
		}
		if (_lineMat != null) lr.material = _lineMat;
		return lr;
	}

	/// <summary>Draws a closed circle (local space centre) on a LineRenderer made by <see cref="Line"/>.</summary>
	public static void Circle(LineRenderer lr, Vector3 centre, float radius, Color color, int segments = 64)
	{
		if (lr == null) return;
		lr.loop = true;
		if (lr.positionCount != segments) lr.positionCount = segments;
		lr.startColor = lr.endColor = color;
		for (int i = 0; i < segments; i++)
		{
			float a = i / (float)segments * Mathf.PI * 2f;
			lr.SetPosition(i, centre + new Vector3(Mathf.Cos(a) * radius, Mathf.Sin(a) * radius, 0f));
		}
	}

	/// <summary>The local player's height in game units (from its collider), for sizes given in player heights.</summary>
	public static float PlayerHeight(Movement m)
	{
		if (m == null) return 1f;
		var col = m.GetComponent<Collider2D>();
		return col != null && col.bounds.size.y > 0.01f ? col.bounds.size.y : 1f;
	}

	public static string NameOf(int id, int localId)
	{
		if (id == localId) return "You";
		var mgr = MpNetworkManager.Instance;
		if (mgr != null)
			foreach (var p in mgr.LastSnapshotPlayers)
				if (p.id == id && !string.IsNullOrEmpty(p.name)) return MpNetworkManager.SanitizeForRichText(p.name);
		return "Player " + id;
	}
}

/// <summary>
/// The round results screen (I7, M6): a dimmed overlay with a row per player (place, name, the mode's number, a detail),
/// the round's MVP for that mode (Recharge.Net's RoundMvp) and a footer. Race, King of the Hill, Tag, Infection and
/// Hide &amp; Seek show it. Closes on a click or after <see cref="Seconds"/>.
/// </summary>
internal static class MpResultsScreen
{
	public const float Seconds = 12f;
	private static GameObject _root;

	public struct Row
	{
		public int Place;
		public string Name;
		public string Time;
		public string Detail;
		public bool Mine;
	}

	public static bool Open => _root != null;

	public static void Close()
	{
		if (_root != null) Object.Destroy(_root);
		_root = null;
	}

	/// <param name="mvp">the MVP line ("MVP · Most tags: Ana (5 tags)"), or null for none</param>
	public static void Show(string title, string subtitle, IList<Row> rows, string footer, string mvp = null)
	{
		Close();
		_root = new GameObject("MpResults", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
		Object.DontDestroyOnLoad(_root);
		var canvas = _root.GetComponent<Canvas>();
		canvas.renderMode = RenderMode.ScreenSpaceOverlay;
		canvas.sortingOrder = 480;
		var scaler = _root.GetComponent<CanvasScaler>();
		scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
		scaler.referenceResolution = new Vector2(1920, 1080);
		scaler.matchWidthOrHeight = 0.5f;

		var dim = new GameObject("Dim", typeof(RectTransform), typeof(Image), typeof(Button));
		dim.transform.SetParent(_root.transform, false);
		var drt = (RectTransform)dim.transform;
		drt.anchorMin = Vector2.zero; drt.anchorMax = Vector2.one;
		drt.offsetMin = drt.offsetMax = Vector2.zero;
		dim.GetComponent<Image>().color = new Color(0f, 0f, 0f, 0.65f);
		dim.GetComponent<Button>().onClick.AddListener(Close);

		var centre = new Vector2(0.5f, 0.5f);
		var t = _root.transform;
		int shown = Mathf.Min(rows.Count, 10);
		float mvpRoom = string.IsNullOrEmpty(mvp) ? 0f : 48f;
		float height = 200 + mvpRoom + shown * 44 + 60;
		MpHudKit.Box(t, "Window", centre, Vector2.zero, new Vector2(900, height), new Color(0.07f, 0.08f, 0.09f, 0.96f));
		float top = height / 2f;
		MpHudKit.Text(t, "Title", centre, new Vector2(0, top - 50), new Vector2(860, 60), 52, TextAlignmentOptions.Center).text = "<color=#ffd166>" + title + "</color>";
		MpHudKit.Text(t, "Subtitle", centre, new Vector2(0, top - 100), new Vector2(860, 34), 24, TextAlignmentOptions.Center).text = "<color=#ffffffaa>" + subtitle + "</color>";
		if (mvpRoom > 0f)
			MpHudKit.Text(t, "Mvp", centre, new Vector2(0, top - 148), new Vector2(860, 40), 28, TextAlignmentOptions.Center).text = "<color=#ffd166>" + mvp + "</color>";
		for (int i = 0; i < shown; i++)
		{
			var r = rows[i];
			float y = top - 160 - mvpRoom - i * 44;
			string color = r.Mine ? "#ffd166" : "#ffffff";
			string medal = r.Place == 1 ? "#ffd166" : r.Place == 2 ? "#d9dde2" : r.Place == 3 ? "#e0a070" : "#ffffff99";
			MpHudKit.Text(t, "Place", centre, new Vector2(-380, y), new Vector2(80, 40), 30, TextAlignmentOptions.Center).text = "<color=" + medal + ">" + r.Place + "</color>";
			MpHudKit.Text(t, "Name", centre, new Vector2(-150, y), new Vector2(360, 40), 28, TextAlignmentOptions.Left).text = "<color=" + color + ">" + r.Name + "</color>";
			MpHudKit.Text(t, "Time", centre, new Vector2(150, y), new Vector2(200, 40), 28, TextAlignmentOptions.Right).text = r.Time;
			MpHudKit.Text(t, "Detail", centre, new Vector2(340, y), new Vector2(170, 40), 22, TextAlignmentOptions.Right).text = "<color=#ffffff88>" + r.Detail + "</color>";
		}
		var foot = MpHudKit.Text(t, "Footer", centre, new Vector2(0, -top + 40), new Vector2(860, 60), 20, TextAlignmentOptions.Center);
		foot.enableWordWrapping = true;
		foot.text = "<color=#ffffffaa>" + footer + "</color>";
		_root.AddComponent<AutoClose>();
	}

	private sealed class AutoClose : MonoBehaviour
	{
		private float _t;
		private void Update()
		{
			_t += Time.unscaledDeltaTime;
			if (_t > Seconds) Close();
		}
	}
}
