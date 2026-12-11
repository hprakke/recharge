using System;
using System.IO;
using Newtonsoft.Json.Linq;
using Recharge.Core.Json;
using Recharge.Net;
using TMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.SceneManagement;
using JsonObject = Recharge.Core.Json.JsonObject;

/// <summary>
/// Small always-on DOTnet extras, each on a function key (the others: F4 lobby panel, F6 ranks). Keys are the defaults;
/// all come from keys.txt (<see cref="MpKeys"/>, M8):
/// <list type="bullet">
/// <item>F5 / F9: practice save / load position (only outside multiplayer, Recharge.Net's PracticeRules).</item>
/// <item>F7: the speedrun timer overlay, with a split per map and the best kept per map (Recharge.Net's SpeedrunSplits);
/// Ctrl+F7 restarts the current map's timer. The clock compares against the map's best (Recharge.Net's SplitPace):
/// green while ahead, red once behind, with the gap.</item>
/// <item>F8: an FPS / ping corner readout.</item>
/// </list>
/// It also runs the lobby pings (Recharge.Net's PingTracker; the lobby panel's ping column reads <see cref="Pings"/>)
/// and announces this player's featured rank badge to the lobby.
/// Friend-online toasts would live here too, but the game side gets no presence from the app link, so there are none.
/// </summary>
internal sealed class MpExtras : MonoBehaviour
{
	public static MpExtras Instance { get; private set; }
	public static readonly PingTracker Pings = new PingTracker();

	private const string TimerPref = "RechargeSpeedrunTimer", ReadoutPref = "RechargeFpsReadout";
	private const float BadgeInterval = 10f;

	private Recharge.ModApi.IRechargeHost _host;
	private GameObject _hud;
	private TextMeshProUGUI _timer, _readout, _toast;
	private float _toastUntil;
	private bool _showTimer, _showReadout;
	private readonly FrameRateMeter _fps = new FrameRateMeter();
	private SpeedrunSplits _splits;
	private string _customMap;
	private float _badgeAcc = BadgeInterval;
	private bool _wasInLobby;

	// practice slot
	private bool _hasSlot;
	private Vector2 _slotWorld;
	private string _slotScene;

	public static void Install(Recharge.ModApi.IRechargeHost host)
	{
		if (Instance != null) return;
		var go = new GameObject("MpExtras");
		DontDestroyOnLoad(go);
		var x = go.AddComponent<MpExtras>();
		x._host = host;
		x.Wire();
	}

	private string SplitsPath => Path.Combine(Application.persistentDataPath, "RechargeSplits.json");

	private void Wire()
	{
		Instance = this;
		_showTimer = PlayerPrefs.GetInt(TimerPref, 0) == 1;
		_showReadout = PlayerPrefs.GetInt(ReadoutPref, 0) == 1;
		try { _splits = File.Exists(SplitsPath) ? SpeedrunSplits.FromJson(JsonReader.Parse(File.ReadAllText(SplitsPath)) as JsonObject) : new SpeedrunSplits(); }
		catch (Exception e) { Debug.LogWarning("[Speedrun] unreadable splits, starting fresh: " + e.Message); _splits = new SpeedrunSplits(); }

		_hud = MpHudKit.Canvas("MpExtrasHud", 405);
		var t = _hud.transform;
		_timer = MpHudKit.Text(t, "Timer", new Vector2(0f, 1f), new Vector2(24, -24), new Vector2(520, 130), 34, TextAlignmentOptions.TopLeft);
		_readout = MpHudKit.Text(t, "Readout", new Vector2(0f, 0f), new Vector2(16, 12), new Vector2(360, 30), 20, TextAlignmentOptions.BottomLeft);
		_toast = MpHudKit.Text(t, "Toast", new Vector2(0.5f, 0f), new Vector2(0, 120), new Vector2(1000, 44), 28, TextAlignmentOptions.Center);

		if (_host != null)
		{
			_host.Events.On("recharge.maps.loaded", p => { if (p is string folder) { _customMap = folder; StartMapRun(); } });
			_host.Events.On("recharge.maps.unloaded", _ => { _customMap = null; StartMapRun(); });
		}
		SceneManager.activeSceneChanged += (_, __) => StartMapRun();
		StartMapRun();
	}

	// --- speedrun timer (I2) ----------------------------------------------------------------------------------

	private static double Now => Time.realtimeSinceStartupAsDouble;

	private string MapKey()
	{
		var scene = SceneManager.GetActiveScene().name;
		if (string.IsNullOrEmpty(scene) || scene == "MainMenu") return null;
		return _customMap != null ? "map:" + _customMap : scene;
	}

	private static string MapName(string key) => key.StartsWith("map:") ? key.Substring(4) : key;

	private void StartMapRun()
	{
		var key = MapKey();
		var done = key == null ? _splits.End(Now) : _splits.Begin(key, Now);
		if (done == null) return;
		SaveSplits();
		if (!_showTimer) return;
		string delta = done.Delta.HasValue ? "  <color=" + (done.Delta.Value < 0 ? "#5bf08f" : "#ff6b6b") + ">" + RaceMath.Format(done.Delta.Value, true) + "</color>" : "";
		Toast("Split · " + MpNetworkManager.SanitizeForRichText(MapName(done.Map)) + "  " + RaceMath.Format(done.Time) + delta + (done.IsBest ? "  <color=#ffd166>PB</color>" : ""), 5f);
	}

	private void SaveSplits()
	{
		try
		{
			var tmp = SplitsPath + ".tmp";
			File.WriteAllText(tmp, JsonWriter.Write(_splits.ToJson(), 2));
			if (File.Exists(SplitsPath)) File.Delete(SplitsPath);
			File.Move(tmp, SplitsPath);
		}
		catch (Exception e) { Debug.LogWarning("[Speedrun] couldn't save splits: " + e.Message); }
	}

	private void DrawTimer()
	{
		_timer.gameObject.SetActive(_showTimer);
		if (!_showTimer) return;
		var map = _splits.CurrentMap;
		if (map == null) { _timer.text = "<size=60%><color=#ffffffaa>Speedrun timer: load a world</color></size>"; return; }
		var best = _splits.Best(map);
		var last = _splits.Recent.Count > 0 ? _splits.Recent[0] : null;
		// Split comparison (F6, Recharge.Net's SplitPace): the clock is green while under this map's best, red past it,
		// with the gap beside it; the last split shows its own gap to the best it had then.
		double elapsed = _splits.Elapsed(Now);
		var pace = SplitPace.Delta(elapsed, best);
		_timer.text = "<color=" + (pace.HasValue ? SplitPace.Color(pace) : "#ffffff") + ">" + RaceMath.Format(elapsed) + "</color>"
			+ (pace.HasValue ? "  <size=55%>" + SplitPace.Markup(pace) + "</size>" : "")
			+ "\n<size=55%><color=#ffffffcc>" + MpNetworkManager.SanitizeForRichText(MapName(map)) + "  ·  best " + (best.HasValue ? RaceMath.Format(best.Value) : "-") + "</color></size>"
			+ (last != null ? "\n<size=50%><color=#ffffff88>last split " + MpNetworkManager.SanitizeForRichText(MapName(last.Map)) + " " + RaceMath.Format(last.Time) + "</color>"
				+ (last.Delta.HasValue ? "  " + SplitPace.Markup(last.Delta) : "") + "</size>" : "");
	}

	// --- practice save / load (I5) ----------------------------------------------------------------------------

	private void Practice(bool save)
	{
		var mgr = MpNetworkManager.Instance;
		var scene = SceneManager.GetActiveScene().name;
		if (!PracticeRules.CanUse(mgr != null && mgr.InLobby, scene))
		{
			if (mgr != null && mgr.InLobby) Toast("<color=#ff6b6b>Practice save/load is off in multiplayer</color>", 2f);
			return;
		}
		var player = GameObject.FindGameObjectWithTag("Player");
		var movement = player != null ? player.GetComponent<Movement>() : null;
		if (movement == null) return;
		if (save)
		{
			MpOrigin.ToWorld(movement.transform.position, out double x, out double y);
			_slotWorld = new Vector2((float)x, (float)y);
			_slotScene = scene;
			_hasSlot = true;
			Toast("Position saved  <color=#ffffff88>(" + MpKeys.Name("practiceLoad") + " to load)</color>", 1.5f);
			return;
		}
		if (!_hasSlot || _slotScene != scene) { Toast("No saved position here  <color=#ffffff88>(" + MpKeys.Name("practiceSave") + " to save)</color>", 1.5f); return; }
		var pos = (Vector2)MpOrigin.ToLocal(_slotWorld.x, _slotWorld.y);
		movement.transform.position = pos;
		var body = movement.GetComponent<Rigidbody2D>();
		if (body != null) { body.position = pos; body.velocity = Vector2.zero; }
		Toast("Position loaded", 1f);
	}

	// --- pings (I6, I8) and rank badges (I3) ------------------------------------------------------------------

	private void OnGameMessage(int from, JObject payload)
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		switch ((string)payload["k"])
		{
			case "png":
				if (from != mgr.LocalPlayerId && payload["t"] != null)
					mgr.SendGameMessage(new JObject { ["k"] = "pog", ["to"] = from, ["t"] = payload["t"] });
				break;
			case "pog":
				if ((payload["to"]?.Value<int>() ?? -1) == mgr.LocalPlayerId)
					Pings.Echo(from, payload["t"]?.Value<double>() ?? -1, Now);
				break;
			case "rkb":
				if (from != mgr.LocalPlayerId) RankedService.OnRkb(from, payload);
				break;
		}
	}

	private void LobbyTick(MpNetworkManager mgr)
	{
		mgr.OnGameMessage -= OnGameMessage;
		mgr.OnGameMessage += OnGameMessage;
		bool inLobby = mgr.InLobby;
		if (!inLobby)
		{
			if (_wasInLobby) RankedService.ForgetBadges();
			_wasInLobby = false;
			return;
		}
		if (!_wasInLobby) _badgeAcc = BadgeInterval; // announce at once on joining
		_wasInLobby = true;
		if (Pings.Due(Now)) mgr.SendGameMessage(new JObject { ["k"] = "png", ["t"] = Math.Round(Now, 4) });
		_badgeAcc += Time.unscaledDeltaTime;
		if (_badgeAcc >= BadgeInterval)
		{
			_badgeAcc = 0f;
			try { mgr.SendGameMessage(RankedService.BadgeAnnouncement()); } catch (Exception e) { Debug.LogWarning("[Ranked] badge: " + e.Message); }
		}
	}

	private void DrawReadout(MpNetworkManager mgr)
	{
		_readout.gameObject.SetActive(_showReadout);
		if (!_showReadout) return;
		int fps = (int)Math.Round(_fps.Fps);
		string fpsColor = fps >= 55 ? "#5bf08f" : fps >= 30 ? "#ffd166" : "#ff6b6b";
		string text = "<color=" + fpsColor + ">" + fps + " FPS</color>";
		if (mgr != null && mgr.InLobby)
		{
			var ms = Pings.Average(Now);
			text += "   <color=" + PingTracker.Color(ms) + ">" + (ms.HasValue ? PingTracker.Label(ms) : "ping -") + "</color>";
		}
		_readout.text = text;
	}

	// --- shared ----------------------------------------------------------------------------------------------

	private void Toast(string text, float seconds)
	{
		_toast.text = text;
		_toastUntil = Time.unscaledTime + seconds;
	}

	private static bool Typing()
	{
		var sel = UnityEngine.EventSystems.EventSystem.current != null ? UnityEngine.EventSystems.EventSystem.current.currentSelectedGameObject : null;
		return sel != null && sel.GetComponent<TMP_InputField>() != null;
	}

	private void Update()
	{
		_fps.Frame(Time.unscaledDeltaTime);
		var mgr = MpNetworkManager.Instance;
		if (mgr != null) LobbyTick(mgr);

		var kb = Keyboard.current;
		if (kb != null && !Typing())
		{
			bool ctrl = kb.leftCtrlKey.isPressed || kb.rightCtrlKey.isPressed;
			if (MpKeys.Pressed(kb, "speedrunTimer"))
			{
				if (ctrl) { _splits.Restart(Now); Toast("Timer restarted", 1f); }
				else { _showTimer = !_showTimer; PlayerPrefs.SetInt(TimerPref, _showTimer ? 1 : 0); PlayerPrefs.Save(); }
			}
			if (MpKeys.Pressed(kb, "fpsReadout")) { _showReadout = !_showReadout; PlayerPrefs.SetInt(ReadoutPref, _showReadout ? 1 : 0); PlayerPrefs.Save(); }
			if (MpKeys.Pressed(kb, "practiceSave")) Practice(true);
			if (MpKeys.Pressed(kb, "practiceLoad")) Practice(false);
		}

		bool inMenu = SceneManager.GetActiveScene().name == "MainMenu";
		_hud.SetActive(!inMenu || _toastUntil > Time.unscaledTime);
		DrawTimer();
		DrawReadout(mgr);
		_toast.gameObject.SetActive(_toastUntil > Time.unscaledTime);
	}
}
