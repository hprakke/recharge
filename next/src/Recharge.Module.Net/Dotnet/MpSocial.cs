using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using Recharge.Net;
using TMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

/// <summary>
/// DOTnet's lobby social layer, on letter keys clear of the F-key extras (F4 panel, F5/F9 practice, F6 ranks, F7 timer,
/// F8 readout):
/// <list type="bullet">
/// <item>B (hold): the emote wheel (F1). Point with the mouse (or press 1-8) and let go; the emote shows over your head
/// for everyone, sent as an "emo" game message. Rules: Recharge.Net's <see cref="Emotes"/> / <see cref="EmoteBoard"/>.</item>
/// <item>Tab (hold): the player list (F3) with ping, rank badge and the round's score (<see cref="PlayerList"/>).</item>
/// <item>V / Shift+V: the spectator camera (F5), cycling through the players still in play. Only while you aren't
/// playing a competitive round yourself (<see cref="SpectateCycle"/>). The camera is moved for rendering only and put
/// back afterwards, so the game's own camera follow never sees it.</item>
/// <item>Alt (hold) + 1-8: quick chat (M4), a phrase from keys.txt sent as an ordinary chat line (so older clients
/// show it too), rate limited by Recharge.Net's <see cref="QuickChat"/>.</item>
/// </list>
/// The keys are the defaults; all come from keys.txt (<see cref="MpKeys"/>, M8).
/// Only in a lobby, and never while typing in chat.
/// </summary>
internal sealed class MpSocial : MonoBehaviour
{
	public static MpSocial Instance { get; private set; }

	private const float WheelRadius = 190f;   // canvas units (1080 reference height)
	private const float DeadZone = 45f;

	private GameObject _hud;
	private RectTransform _wheel;
	private readonly List<TextMeshProUGUI> _slots = new List<TextMeshProUGUI>();
	private TextMeshProUGUI _wheelHint, _listText, _spectateText, _quickHint;
	private QuickChat _quick;
	private UnityEngine.UI.Image _listBack;
	private readonly Dictionary<int, TextMeshProUGUI> _bubbles = new Dictionary<int, TextMeshProUGUI>();
	private readonly EmoteBoard _emotes = new EmoteBoard();
	private readonly SpectateCycle _spectate = new SpectateCycle();
	private bool _wheelOpen, _waitRelease;
	private int _wheelPick = -1;

	// the spectator camera's render-time move
	private Camera _movedCam;
	private Vector3 _camRestore;

	public static void Install()
	{
		if (Instance != null) return;
		var go = new GameObject("MpSocial");
		DontDestroyOnLoad(go);
		Instance = go.AddComponent<MpSocial>();
		Instance.Build();
	}

	private void Build()
	{
		_hud = MpHudKit.Canvas("MpSocialHud", 460);
		var t = _hud.transform;
		var centre = new Vector2(0.5f, 0.5f);

		var wheelGo = new GameObject("EmoteWheel", typeof(RectTransform));
		wheelGo.transform.SetParent(t, false);
		_wheel = (RectTransform)wheelGo.transform;
		_wheel.anchorMin = _wheel.anchorMax = centre;
		_wheel.sizeDelta = new Vector2(WheelRadius * 2 + 200, WheelRadius * 2 + 120);
		MpHudKit.Box(_wheel, "Back", centre, Vector2.zero, new Vector2(WheelRadius * 2 + 160, WheelRadius * 2 + 90), new Color(0f, 0f, 0f, 0.45f));
		for (int i = 0; i < Emotes.All.Count; i++)
		{
			var (x, y) = Emotes.SlotPosition(i, Emotes.All.Count, WheelRadius);
			var s = MpHudKit.Text(_wheel, "Emote" + i, centre, new Vector2((float)x, (float)y), new Vector2(170, 50), 30, TextAlignmentOptions.Center);
			s.text = Emotes.All[i];
			_slots.Add(s);
		}
		_wheelHint = MpHudKit.Text(_wheel, "Hint", centre, Vector2.zero, new Vector2(260, 60), 18, TextAlignmentOptions.Center);
		_wheelHint.text = "<color=#ffffffaa>point and let go\nor press 1-" + Emotes.All.Count + "</color>";
		wheelGo.SetActive(false);

		_listBack = MpHudKit.Box(t, "ListBack", new Vector2(0.5f, 0.62f), Vector2.zero, new Vector2(900, 520), new Color(0.06f, 0.07f, 0.08f, 0.88f));
		_listText = MpHudKit.Text(t, "List", new Vector2(0.5f, 0.62f), Vector2.zero, new Vector2(860, 500), 24, TextAlignmentOptions.Top);
		_listBack.gameObject.SetActive(false);
		_listText.gameObject.SetActive(false);

		_spectateText = MpHudKit.Text(t, "Spectate", new Vector2(0.5f, 0f), new Vector2(0, 80), new Vector2(1000, 40), 24, TextAlignmentOptions.Center);
		_spectateText.gameObject.SetActive(false);

		_quick = new QuickChat(MpKeys.Bindings.Phrases);
		_quickHint = MpHudKit.Text(t, "QuickChat", new Vector2(0.5f, 0f), new Vector2(0, 130), new Vector2(1700, 40), 22, TextAlignmentOptions.Center);
		_quickHint.gameObject.SetActive(false);

		RenderPipelineManager.beginCameraRendering += BeforeRender;
		RenderPipelineManager.endCameraRendering += AfterRender;
	}

	private void OnDestroy()
	{
		RenderPipelineManager.beginCameraRendering -= BeforeRender;
		RenderPipelineManager.endCameraRendering -= AfterRender;
	}

	private static double Now => Time.realtimeSinceStartupAsDouble;

	private static bool Typing()
	{
		var es = UnityEngine.EventSystems.EventSystem.current;
		var sel = es != null ? es.currentSelectedGameObject : null;
		return sel != null && sel.GetComponent<TMP_InputField>() != null;
	}

	private void Update()
	{
		var mgr = MpNetworkManager.Instance;
		bool inLobby = mgr != null && mgr.InLobby;
		bool inWorld = SceneManager.GetActiveScene().name != "MainMenu";
		bool paused = Time.timeScale <= 0f;
		if (mgr != null) { mgr.OnGameMessage -= OnGameMessage; mgr.OnGameMessage += OnGameMessage; }

		var kb = Keyboard.current;
		bool keys = inLobby && inWorld && !paused && kb != null && !Typing();

		TickWheel(mgr, keys ? kb : null);
		TickQuickChat(mgr, keys ? kb : null);
		DrawList(mgr, keys && MpKeys.Held(kb, "playerList"));
		TickSpectate(mgr, keys ? kb : null, inLobby && inWorld);
		DrawBubbles(mgr, inLobby && inWorld);
	}

	// --- emote wheel (F1) --------------------------------------------------------------------------------------

	private void TickWheel(MpNetworkManager mgr, Keyboard kb)
	{
		bool held = kb != null && MpKeys.Held(kb, "emote");
		if (!held) _waitRelease = false;
		if (_waitRelease) held = false; // picked with a number key: closed until B is let go
		if (held && !_wheelOpen) { _wheelOpen = true; _wheelPick = -1; }
		if (_wheelOpen && kb != null)
		{
			var mouse = Mouse.current;
			if (mouse != null)
			{
				var p = mouse.position.ReadValue();
				float scale = 1080f / Mathf.Max(1, Screen.height);
				float dx = (p.x - Screen.width / 2f) * scale, dy = (p.y - Screen.height / 2f) * scale;
				_wheelPick = Emotes.Pick(dx, dy, DeadZone, Emotes.All.Count);
			}
			for (int i = 0; i < Emotes.All.Count && i < 9; i++)
				if (kb[Key.Digit1 + i].wasPressedThisFrame) { _wheelPick = i; held = false; _waitRelease = true; break; }
		}
		if (_wheelOpen && !held)
		{
			_wheelOpen = false;
			if (_wheelPick >= 0 && kb != null) SendEmote(mgr, _wheelPick);
			_wheelPick = -1;
		}
		_wheel.gameObject.SetActive(_wheelOpen);
		if (!_wheelOpen) return;
		for (int i = 0; i < _slots.Count; i++)
		{
			bool on = i == _wheelPick;
			_slots[i].color = on ? new Color(1f, 0.82f, 0.4f) : Color.white;
			_slots[i].transform.localScale = Vector3.one * (on ? 1.25f : 1f);
		}
	}

	private void SendEmote(MpNetworkManager mgr, int emote)
	{
		if (mgr == null || !_emotes.CanSend(mgr.LocalPlayerId, Now)) return;
		if (!_emotes.Show(mgr.LocalPlayerId, emote, Now)) return;
		mgr.SendGameMessage(new JObject { ["k"] = "emo", ["e"] = emote });
	}

	private void OnGameMessage(int from, JObject payload)
	{
		if ((string)payload["k"] != "emo") return;
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || from == mgr.LocalPlayerId) return;
		_emotes.Show(from, payload["e"]?.Value<int>() ?? -1, Now);
	}

	private void DrawBubbles(MpNetworkManager mgr, bool show)
	{
		var showing = show && mgr != null ? new HashSet<int>(_emotes.Players(Now)) : new HashSet<int>();
		foreach (var id in _bubbles.Keys.ToList())
			if (!showing.Contains(id)) { if (_bubbles[id] != null) Destroy(_bubbles[id].gameObject); _bubbles.Remove(id); }
		if (showing.Count == 0) return;
		var cam = Camera.main;
		var local = MpNetworkManager.LocalPlayer;
		float height = MpHudKit.PlayerHeight(local);
		foreach (var id in showing)
		{
			var cur = _emotes.Current(id, Now);
			Transform anchor = id == mgr.LocalPlayerId ? (local != null ? local.transform : null) : MpGhostManager.GetGhostRoot(id)?.transform;
			if (cur == null || anchor == null || cam == null) { if (_bubbles.TryGetValue(id, out var gone) && gone != null) gone.gameObject.SetActive(false); continue; }
			if (!_bubbles.TryGetValue(id, out var label) || label == null)
				_bubbles[id] = label = MpHudKit.Text(_hud.transform, "Emote" + id, Vector2.zero, Vector2.zero, new Vector2(300, 60), 34, TextAlignmentOptions.Center);
			var sp = cam.WorldToScreenPoint(anchor.position + Vector3.up * height * 1.9f);
			label.gameObject.SetActive(sp.z > 0f);
			label.transform.position = new Vector3(sp.x, sp.y, 0f);
			var (text, progress) = cur.Value;
			label.text = "<color=#ffd166>" + text + "</color>";
			// pop in, hold, fade over the last fifth
			float pop = Mathf.Clamp01((float)progress * 12f);
			label.transform.localScale = Vector3.one * Mathf.Lerp(0.6f, 1f, pop);
			var c = label.color; c.a = progress > 0.8 ? Mathf.Clamp01((float)(1 - progress) * 5f) : 1f; label.color = c;
		}
	}

	// --- quick chat (M4) ----------------------------------------------------------------------------------------

	private void TickQuickChat(MpNetworkManager mgr, Keyboard kb)
	{
		bool held = kb != null && !_wheelOpen && MpKeys.Held(kb, "quickChat");
		_quickHint.gameObject.SetActive(held);
		if (!held) return;
		_quickHint.text = "<color=#ffd166>Quick chat</color>   <color=#ffffffcc>" + MpNetworkManager.SanitizeForRichText(_quick.Hint()) + "</color>";
		for (int i = 0; i < _quick.Phrases.Count && i < 9; i++)
		{
			if (!kb[Key.Digit1 + i].wasPressedThisFrame && !kb[Key.Numpad1 + i].wasPressedThisFrame) continue;
			var phrase = _quick.Send(i, Now);
			if (phrase != null) mgr?.SendChat(phrase);
			break;
		}
	}

	// --- player list (F3) --------------------------------------------------------------------------------------

	private void DrawList(MpNetworkManager mgr, bool show)
	{
		_listBack.gameObject.SetActive(show);
		_listText.gameObject.SetActive(show);
		if (!show || mgr == null) return;
		double now = Now;
		var panel = HostPanelController.Instance;
		var rows = new List<PlayerListRow>();
		var me = new PlayerListRow
		{
			Id = mgr.LocalPlayerId, Local = true,
			Name = MpNetworkManager.SanitizeForRichText(MpNetworkManager.GetDisplayName()),
			Rank = RankedService.LocalBadgeMarkup() ?? "",
		};
		panel?.ScoreFor(me.Id, me);
		rows.Add(me);
		foreach (var p in mgr.LastSnapshotPlayers)
		{
			var r = new PlayerListRow
			{
				Id = p.id,
				Name = MpNetworkManager.SanitizeForRichText(string.IsNullOrEmpty(p.name) ? "Player " + p.id : p.name),
				PingMs = MpExtras.Pings.Ms(p.id, now),
				Rank = RankedService.BadgeMarkup(p.id) ?? "",
			};
			panel?.ScoreFor(p.id, r);
			rows.Add(r);
		}
		var ordered = PlayerList.Order(rows);
		string mode = panel != null && panel.RoundActive ? panel.ModeName : "Lobby";
		var sb = new System.Text.StringBuilder();
		sb.Append("<color=#ffd166>").Append(MpNetworkManager.SanitizeForRichText(mgr.CurrentLobbyName ?? "Lobby")).Append("</color>  <size=70%><color=#ffffffaa>")
			.Append(mode).Append(" · ").Append(PlayerList.Header(ordered)).Append("</color></size>\n\n");
		foreach (var r in ordered.Take(14))
		{
			string name = (r.Local ? "<color=#ffd166>" : r.Out ? "<color=#ffffff77>" : "") + r.Name + (r.Local || r.Out ? "</color>" : "");
			string ping = r.Local ? "" : "<color=" + PingTracker.Color(r.PingMs) + ">" + PingTracker.Label(r.PingMs) + "</color>";
			sb.Append(name)
				.Append(r.Rank.Length > 0 ? "  " + r.Rank : "")
				.Append("<pos=58%>").Append(r.ScoreText)
				.Append("<pos=85%>").Append(ping).Append('\n');
		}
		_listText.text = sb.ToString();
	}

	// --- spectator camera (F5) ---------------------------------------------------------------------------------

	private void TickSpectate(MpNetworkManager mgr, Keyboard kb, bool active)
	{
		var panel = HostPanelController.Instance;
		bool allowed = active && mgr != null && SpectateCycle.Allowed(panel != null && panel.RoundActive, panel != null && panel.LocalPlaying);
		if (!allowed) { _spectate.Stop(); _spectateText.gameObject.SetActive(false); return; }
		var live = panel != null ? panel.LivePlayers(mgr) : mgr.LastSnapshotPlayers.Select(p => p.id).ToList();
		live = live.Where(id => MpGhostManager.GetGhostRoot(id) != null).ToList();
		if (kb != null && MpKeys.Pressed(kb, "spectate"))
		{
			bool back = kb.leftShiftKey.isPressed || kb.rightShiftKey.isPressed;
			_spectate.Step(live, !back);
		}
		else _spectate.Refresh(live);
		bool on = _spectate.Target >= 0;
		_spectateText.gameObject.SetActive(on);
		if (on)
			_spectateText.text = "Spectating <color=#ffd166>" + MpHudKit.NameOf(_spectate.Target, mgr.LocalPlayerId) + "</color>   <size=75%><color=#ffffffaa>"
				+ MpKeys.Name("spectate") + " next · Shift+" + MpKeys.Name("spectate") + " back · past the last: you</color></size>";
	}

	private void BeforeRender(ScriptableRenderContext ctx, Camera cam)
	{
		if (_spectate.Target < 0 || cam == null || cam != Camera.main) return;
		var ghost = MpGhostManager.GetGhostRoot(_spectate.Target);
		if (ghost == null) return;
		_movedCam = cam;
		_camRestore = cam.transform.position;
		var g = ghost.transform.position;
		cam.transform.position = new Vector3(g.x, g.y, _camRestore.z);
	}

	private void AfterRender(ScriptableRenderContext ctx, Camera cam)
	{
		if (_movedCam == null || cam != _movedCam) return;
		cam.transform.position = _camRestore;
		_movedCam = null;
	}
}
