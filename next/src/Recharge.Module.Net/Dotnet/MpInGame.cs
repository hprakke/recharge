using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Recharge.Net;
using TMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;
using UnityEngine.SceneManagement;

/// <summary>
/// The Recharge in-game keys (M8): Recharge.Net's <see cref="KeyBindings"/> read once from
/// <c>&lt;game&gt;/Recharge/Mods/recharge.multiplayer/keys.txt</c> when the module loads (written with the defaults when
/// missing). Every DOTnet key goes through here. Problems in the file and keys the game itself also uses are logged and
/// shown once on entering a world.
/// </summary>
internal static class MpKeys
{
	public static KeyBindings Bindings { get; private set; } = KeyBindings.Defaults();
	private static readonly Dictionary<string, Key> _keys = new Dictionary<string, Key>();

	public static string FilePath => Path.Combine(Path.GetDirectoryName(Application.dataPath) ?? ".", "Recharge", "Mods", "recharge.multiplayer", "keys.txt");

	public static void Load()
	{
		string text = null;
		try
		{
			var path = FilePath;
			if (!File.Exists(path))
			{
				Directory.CreateDirectory(Path.GetDirectoryName(path));
				File.WriteAllText(path, KeyBindings.DefaultFile());
			}
			text = File.ReadAllText(path);
		}
		catch (Exception e) { Debug.LogWarning("[Keys] couldn't read " + FilePath + ", using the defaults: " + e.Message); }
		Bindings = KeyBindings.Parse(text, Normalize);
		_keys.Clear();
		foreach (var a in KeyBindings.Actions)
		{
			var name = Bindings.KeyOf(a.Name);
			_keys[a.Name] = name != KeyBindings.None && Enum.TryParse<Key>(name, out var k) ? k : Key.None;
		}
		foreach (var p in Bindings.Problems) Debug.LogWarning("[Keys] keys.txt: " + p);
	}

	/// <summary>A key name as the Input System's <see cref="Key"/> spells it, or null.</summary>
	private static string Normalize(string s)
	{
		if (string.IsNullOrEmpty(s) || !char.IsLetter(s[0])) return null; // no numeric enum values
		return Enum.TryParse<Key>(s, true, out var k) && k != Key.None && Enum.IsDefined(typeof(Key), k) ? k.ToString() : null;
	}

	public static Key Of(string action) => _keys.TryGetValue(action, out var k) ? k : Key.None;

	/// <summary>The key's name for hints ("B"), or "unbound".</summary>
	public static string Name(string action) { var k = Of(action); return k == Key.None ? "unbound" : k.ToString(); }

	public static bool Pressed(Keyboard kb, string action) { var k = Of(action); return kb != null && k != Key.None && kb[k].wasPressedThisFrame; }
	public static bool Held(Keyboard kb, string action) { var k = Of(action); return kb != null && k != Key.None && kb[k].isPressed; }

	/// <summary>Keyboard keys the game's own enabled actions (movement, jump, dash, reset ..) are bound to, UI maps aside.</summary>
	public static List<string> GameKeys()
	{
		var keys = new List<string>();
		try
		{
			foreach (var action in InputSystem.ListEnabledActions())
			{
				if (action.actionMap != null && action.actionMap.name.IndexOf("UI", StringComparison.OrdinalIgnoreCase) >= 0) continue;
				foreach (var c in action.controls)
					if (c is KeyControl kc && kc.keyCode != Key.None) keys.Add(kc.keyCode.ToString());
			}
		}
		catch (Exception e) { Debug.LogWarning("[Keys] couldn't list the game's bindings: " + e.Message); }
		return keys.Distinct().ToList();
	}
}

/// <summary>
/// Name tag visibility (M3): fade with distance (default), always, or hidden; cycled with the nameTags key, kept in
/// PlayerPrefs. Ghosts.cs multiplies each nameplate's opacity by <see cref="Alpha"/>.
/// </summary>
internal static class MpNameTags
{
	private const string Pref = "RechargeNameTags";
	public static NameTagMode Mode = (NameTagMode)Mathf.Clamp(PlayerPrefs.GetInt(Pref, 0), 0, 2);

	public static void Cycle()
	{
		Mode = NameTags.Next(Mode);
		PlayerPrefs.SetInt(Pref, (int)Mode);
		PlayerPrefs.Save();
	}

	public static float Alpha(Vector3 ghostPos)
	{
		if (Mode != NameTagMode.Fade) return (float)NameTags.Alpha(Mode, 0, 1);
		var local = MpNetworkManager.LocalPlayer;
		if (local == null) return 1f;
		var d = Vector2.Distance(local.transform.position, ghostPos);
		return (float)NameTags.Alpha(Mode, d, MpHudKit.PlayerHeight(local));
	}
}

/// <summary>
/// Single-player-friendly overlays on their own keys (defaults in brackets, see keys.txt):
/// <list type="bullet">
/// <item>[F2] the course personal bests table (M2): every course in the loaded world with the game's own best time,
/// the course being run with its clock and pace, and the sum of bests (Recharge.Net's <see cref="CoursePbTable"/>).</item>
/// <item>[F3] the input display (M7): the movement directions and jump / dash / reset as the game's own input actions
/// read them (so rebinds and controllers count), with presses per second.</item>
/// <item>[F1] name tags: fade / always / hidden (M3, <see cref="MpNameTags"/>).</item>
/// </list>
/// It also reports key problems and clashes with the game's keys once per world (M8).
/// </summary>
internal sealed class MpInGame : MonoBehaviour
{
	public static MpInGame Instance { get; private set; }

	private const string PbPref = "RechargePbTable", InputPref = "RechargeInputDisplay";
	private const float PbRefresh = 0.25f;

	private static readonly FieldInfo BestField = Recharge.ModApi.Reflect.FieldOf<courseScript>("bestPathTime");
	private static readonly FieldInfo CurrentField = Recharge.ModApi.Reflect.FieldOf<courseScript>("currentPathTime");
	private static readonly FieldInfo TrackingField = Recharge.ModApi.Reflect.FieldOf<courseScript>("tracking");
	private static readonly FieldInfo MoveField = Recharge.ModApi.Reflect.FieldOf<Movement>("moveAction");
	private static readonly FieldInfo JumpField = Recharge.ModApi.Reflect.FieldOf<Movement>("jumpAction");
	private static readonly FieldInfo Jump2Field = Recharge.ModApi.Reflect.FieldOf<Movement>("jumpAction2");
	private static readonly FieldInfo DashField = Recharge.ModApi.Reflect.FieldOf<Movement>("dashAction");
	private static readonly FieldInfo Dash2Field = Recharge.ModApi.Reflect.FieldOf<Movement>("dashAction2");
	private static readonly FieldInfo ResetField = Recharge.ModApi.Reflect.FieldOf<Movement>("resetAction");

	private GameObject _hud;
	private TextMeshProUGUI _pb, _input, _toast;
	private UnityEngine.UI.Image _pbBack, _inputBack;
	private float _toastUntil, _pbAcc = PbRefresh;
	private bool _showPb, _showInput;
	private readonly InputDisplay.PressRate _rate = new InputDisplay.PressRate();
	private courseScript[] _courses = new courseScript[0];
	private string _coursesScene;
	private Movement _player;
	private bool _reportedProblems;
	private string _reportedClashes = "";
	private string _clashScene;
	private float _clashAt;

	public static void Install()
	{
		if (Instance != null) return;
		var go = new GameObject("MpInGame");
		DontDestroyOnLoad(go);
		Instance = go.AddComponent<MpInGame>();
		Instance.Build();
	}

	private void Build()
	{
		_showPb = PlayerPrefs.GetInt(PbPref, 0) == 1;
		_showInput = PlayerPrefs.GetInt(InputPref, 0) == 1;
		_hud = MpHudKit.Canvas("MpInGameHud", 404);
		var t = _hud.transform;
		_pbBack = MpHudKit.Box(t, "PbBack", new Vector2(1f, 0.5f), new Vector2(-16, 0), new Vector2(460, 640), new Color(0.06f, 0.07f, 0.08f, 0.7f));
		_pb = MpHudKit.Text(t, "Pb", new Vector2(1f, 0.5f), new Vector2(-32, 0), new Vector2(430, 620), 22, TextAlignmentOptions.MidlineLeft);
		_inputBack = MpHudKit.Box(t, "InputBack", new Vector2(1f, 0f), new Vector2(-16, 16), new Vector2(250, 150), new Color(0.06f, 0.07f, 0.08f, 0.6f));
		_input = MpHudKit.Text(t, "Input", new Vector2(1f, 0f), new Vector2(-16, 22), new Vector2(250, 140), 34, TextAlignmentOptions.Bottom);
		_toast = MpHudKit.Text(t, "Toast", new Vector2(0.5f, 0f), new Vector2(0, 170), new Vector2(1400, 44), 24, TextAlignmentOptions.Center);
		_toast.enableWordWrapping = true;
	}

	private static bool Typing()
	{
		var es = UnityEngine.EventSystems.EventSystem.current;
		var sel = es != null ? es.currentSelectedGameObject : null;
		return sel != null && sel.GetComponent<TMP_InputField>() != null;
	}

	private void Toast(string text, float seconds)
	{
		_toast.text = text;
		_toastUntil = Time.unscaledTime + seconds;
	}

	private void Update()
	{
		var scene = SceneManager.GetActiveScene().name;
		bool inWorld = !string.IsNullOrEmpty(scene) && scene != "MainMenu";
		if (_player == null && inWorld)
		{
			var go = GameObject.FindGameObjectWithTag("Player");
			_player = go != null ? go.GetComponent<Movement>() : null;
		}

		var kb = Keyboard.current;
		if (kb != null && !Typing() && !Menus_IsRebinding())
		{
			if (MpKeys.Pressed(kb, "pbTable")) { _showPb = !_showPb; Save(PbPref, _showPb); _pbAcc = PbRefresh; }
			if (MpKeys.Pressed(kb, "inputDisplay")) { _showInput = !_showInput; Save(InputPref, _showInput); }
			if (MpKeys.Pressed(kb, "nameTags")) { MpNameTags.Cycle(); Toast(NameTags.Label(MpNameTags.Mode), 1.5f); }
		}

		if (inWorld) ReportKeys(scene);

		_hud.SetActive(inWorld || _toastUntil > Time.unscaledTime);
		DrawPb(inWorld, scene);
		DrawInput(inWorld);
		_toast.gameObject.SetActive(_toastUntil > Time.unscaledTime);
	}

	private static bool Menus_IsRebinding() => MpInGameChatHud.IsRebinding;

	private static void Save(string pref, bool on) { PlayerPrefs.SetInt(pref, on ? 1 : 0); PlayerPrefs.Save(); }

	// --- key problems and clashes (M8) ---------------------------------------------------------------------------

	private void ReportKeys(string scene)
	{
		if (_player == null) return;
		if (scene != _clashScene) { _clashScene = scene; _clashAt = Time.unscaledTime + 2f; } // let the game enable its actions
		if (_clashAt <= 0f || Time.unscaledTime < _clashAt) return;
		_clashAt = 0f;
		var lines = new List<string>();
		if (!_reportedProblems && MpKeys.Bindings.Problems.Count > 0)
		{
			_reportedProblems = true;
			lines.Add("keys.txt: " + MpKeys.Bindings.Problems.Count + " problem" + (MpKeys.Bindings.Problems.Count == 1 ? "" : "s") + " (" + MpNetworkManager.SanitizeForRichText(MpKeys.Bindings.Problems[0]) + ")");
		}
		var others = MpKeys.GameKeys();
		others.Add(MpInGameChatHud.ChatKeyName);
		var clashes = MpKeys.Bindings.ClashesWith(others);
		string sig = string.Join(",", clashes.Select(c => c.action + "=" + c.key));
		if (clashes.Count > 0 && sig != _reportedClashes)
		{
			foreach (var c in clashes) Debug.LogWarning("[Keys] " + c.action + " (" + c.key + ") is also a game or chat key; rebind it in " + MpKeys.FilePath);
			lines.Add("Recharge keys shared with the game: " + string.Join(", ", clashes.Select(c => c.key + " (" + c.action + ")")) + ". Rebind in Recharge/Mods/recharge.multiplayer/keys.txt");
		}
		_reportedClashes = sig;
		if (lines.Count > 0) Toast("<color=#ffd166>" + string.Join("\n", lines) + "</color>", 8f);
	}

	// --- course personal bests (M2) ------------------------------------------------------------------------------

	private void DrawPb(bool inWorld, string scene)
	{
		bool show = _showPb && inWorld;
		_pb.gameObject.SetActive(show);
		_pbBack.gameObject.SetActive(show);
		if (!show) return;
		_pbAcc += Time.unscaledDeltaTime;
		if (_pbAcc < PbRefresh) return;
		_pbAcc = 0f;
		if (_coursesScene != scene || _courses.Any(c => c == null))
		{
			_coursesScene = scene;
			_courses = FindObjectsOfType<courseScript>(true);
		}
		var rows = new List<CourseTime>();
		foreach (var c in _courses)
		{
			if (c == null) continue;
			double best = BestField?.GetValue(c) is float b ? b : 0;
			bool running = TrackingField?.GetValue(c) is bool tr && tr;
			double current = CurrentField?.GetValue(c) is float cur ? cur : 0;
			rows.Add(new CourseTime(c.area, c.courseNumber, best, running, current));
		}
		_pb.text = CoursePbTable.Render(rows) + "\n<size=70%><color=#ffffff66>" + MpKeys.Name("pbTable") + " to hide</color></size>";
	}

	// --- input display (M7) --------------------------------------------------------------------------------------

	private static bool Down(FieldInfo f, Movement m)
	{
		if (f?.GetValue(m) is InputAction a)
		{
			try { return a.IsPressed(); } catch { return false; }
		}
		return false;
	}

	private void DrawInput(bool inWorld)
	{
		bool show = _showInput && inWorld && _player != null;
		_input.gameObject.SetActive(show);
		_inputBack.gameObject.SetActive(show);
		if (!show) return;
		Vector2 move = Vector2.zero;
		if (MoveField?.GetValue(_player) is InputAction ma)
		{
			try { move = ma.ReadValue<Vector2>(); } catch { move = Vector2.zero; }
		}
		var state = InputState.From(move.x, move.y, Down(JumpField, _player) || Down(Jump2Field, _player),
			Down(DashField, _player) || Down(Dash2Field, _player), Down(ResetField, _player));
		_rate.Frame(state, Time.realtimeSinceStartupAsDouble);
		_input.text = InputDisplay.Render(state) + "\n<size=50%><color=#ffffff88>" + _rate.PerSecond + " /s</color></size>";
	}
}
