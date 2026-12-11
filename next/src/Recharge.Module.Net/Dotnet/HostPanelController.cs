using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using Newtonsoft.Json.Linq;
using Recharge.ModApi;
using TMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UI;

internal class HostPanelController : MonoBehaviour
{
	private IRechargeHost _host;
	private pauseMenuScript _menu;
	private TMP_FontAsset _font;
	private GameObject _hostPanel;
	private Button _toggleButton;
	private bool _autoReadyTried;
	private int _lastKnownPlayerId;
	private bool _localReadyIntent;

	private Button _modeButton;
	private Button _mapButton;
	private Button _saveButton;
	private RectTransform _rosterRows; // one MpChatRow per player: picture, name colours and effects as in chat
	private string _rosterKey;
	private int _rosterResolveVersion = -1;
	private Button _startButton;
	private TMP_Text _statusText;

	private GameObject _mainContent;
	private enum PickerKind { None, Map, Save }
	private PickerKind _activePicker = PickerKind.None;
	private GameObject _pickerSection;
	private TMP_Text _pickerHeader;
	private readonly List<GameObject> _pickerRows = new List<GameObject>();
	private int _pickerPage;
	private TMP_Text _pickerPageLabel;
	private Button _pickerPrevButton;
	private Button _pickerNextButton;
	private string _selectedSaveName;

	private readonly (string Key, string Label)[] _abilityDefs =
	{
		("dash", "Dash"), ("wallJump", "Wall Jump"), ("doubleJump", "Double Jump"),
		("blockSwap", "Block Swap"),
	};
	private readonly Dictionary<string, bool> _abilityEnabled = new Dictionary<string, bool>
	{
		["dash"] = true, ["wallJump"] = true, ["doubleJump"] = true, ["blockSwap"] = true,
	};
	private readonly List<(string Key, Button Btn)> _abilityButtons = new List<(string, Button)>();

	private List<MpMapLibrary.HostableMap> _hostableMaps = new List<MpMapLibrary.HostableMap>();
	private int _selectedMapIndex = -1;
	private string _lastLoggedMapLabel;
	private volatile bool _mapListLoading;

	private readonly Dictionary<int, bool> _readyStates = new Dictionary<int, bool>();

	public static HostPanelController Instance { get; private set; }

	public void Init(IRechargeHost host)
	{
		_host = host;
		Instance = this;
	}

	// ---- entering the world after a host / join from the Recharge app ----
	// In the in-game menu the host or guest enters the world by pressing Ready (TryConsumePendingMapLoad). From the app nobody presses it, so
	// the lobby would sit on the title screen; this does that step once the title menu is really up (the app's intent can arrive while the
	// game is still starting, before its menu exists, and a scene change that early leaves a black screen).
	private bool _enterWorldPending;
	private float _enterWorldAfter, _enterWorldGiveUp;
	private static readonly System.Reflection.FieldInfo StartHasRunField = Reflect.FieldOf<pauseMenuScript>("startHasRun");

	/// <summary>Main thread. Called after the relay accepted lobby.host or lobby.join.</summary>
	// leavingScene: the world scene being left for the title screen; until it has gone, it doesn't count as "already in
	// a world" (a slow fade or load would otherwise cancel the request and leave everyone on the title screen, #4).
	private string _enterWorldLeaving;

	public void RequestEnterWorld(string leavingScene = null)
	{
		_enterWorldLeaving = leavingScene;
		_enterWorldPending = true;
		_enterWorldAfter = Time.unscaledTime + 3f;
		_enterWorldGiveUp = Time.unscaledTime + 120f;
	}

	private void TryEnterWorld()
	{
		if (!_enterWorldPending) return;
		if (Time.unscaledTime > _enterWorldGiveUp) { _enterWorldPending = false; Debug.Log("[HostPanel] enter-world gave up (no title menu)"); return; }
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || !mgr.InLobby || _menu == null || Time.unscaledTime < _enterWorldAfter) return;
		var active = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
		if (active != "MainMenu")
		{
			if (active == _enterWorldLeaving) return; // still on the way out to the title screen
			_enterWorldPending = false; // already in a world
			return;
		}
		_enterWorldLeaving = null;
		if (StartHasRunField != null && StartHasRunField.GetValue(_menu) is bool started && !started) return;
		_enterWorldPending = false;
		Debug.Log("[HostPanel] entering the lobby's world from the title screen");
		TryConsumePendingMapLoad();
	}

	private const float PanelHeight = 560f;
	private const float PanelTitleY = 245f;
	private const float PanelCloseY = -250f; // below the picker's Cancel (-205, 46 tall) and the status line (-185)

	public void InstallMenuRow(pauseMenuScript menu)
	{
		_menu = menu;
		if (MpNetworkManager.LatestInLobbyRow == null) return;

		if (MpNetworkManager.LatestInLobbyRow.transform.Find("HostPanelToggle") == null)
		{
			_font = FindFont(MpNetworkManager.LatestMpPanel) ?? FindFont(PauseMenuHelper.MainBit(menu));
			var toggleGo = AddButton(MpNetworkManager.LatestInLobbyRow.transform, "HostPanelToggle",
				new Vector2(150, -160), new Vector2(270, 60), "Host Panel", 18f,
				PanelWidgets.DefaultAccentColor, TextAlignmentOptions.Center, OnToggleOrReadyClicked);
			_toggleButton = toggleGo.GetComponent<Button>();
		}

		var settingsBit = PauseMenuHelper.SettingsBit(menu);
		if (settingsBit == null || settingsBit.transform.parent.Find("HostPanelBit") != null) return;

		var panel = BuildStandalonePanel(menu);
		if (panel == null) return;
		_font = FindFont(panel) ?? _font;
		BuildPanelContent(panel);
		RefreshMapList();
	}

	/// <summary>All panel chrome is built from PanelWidgets so this panel reads as a sibling of the Map/Mods panels.</summary>
	private void BuildPanelContent(GameObject panel)
	{
		var root = panel.transform;
		// 560 tall like the DOTnet panel: 640 (title at 300, Back at -300) ran off a 1080p screen. The window title
		// already reads "Host Panel", so there is no second heading.
		PauseMenuHelper.NormalizePanelLayout(panel, PanelTitleY, PanelCloseY);
		var panelRt = panel.GetComponent<RectTransform>();
		if (panelRt != null) panelRt.sizeDelta = new Vector2(620f, PanelHeight);

		PanelWidgets.CreateDivider(root, new Vector2(0, 212), 580);

		_modeButton = AddButton(root, "HostPanel_Mode", new Vector2(-152, 150), new Vector2(148, 60), "Mode: Normal",
			16f, Color.white, TextAlignmentOptions.Center, OnCycleModeClicked).GetComponent<Button>();
		_mapButton = AddButton(root, "HostPanel_Map", new Vector2(0, 150), new Vector2(148, 60), "Map: Current Map",
			16f, Color.white, TextAlignmentOptions.Center, OnOpenMapPickerClicked).GetComponent<Button>();
		_saveButton = AddButton(root, "HostPanel_Save", new Vector2(152, 150), new Vector2(148, 60), "Save: New Save",
			16f, Color.white, TextAlignmentOptions.Center, OnOpenSavePickerClicked).GetComponent<Button>();

		BuildPickerSection(root);

		_mainContent = PanelWidgets.CreateContainer(root, "HostPanel_MainContent", Vector2.zero).gameObject;
		var content = _mainContent.transform;

		PanelWidgets.CreateDivider(content, new Vector2(0, 110), 420);
		AddLabel(content, "HostPanel_AbilityCaption", new Vector2(0, 85), new Vector2(380, 26), "Abilities (tap to toggle)",
			15f, new Color(1f, 1f, 1f, 0.65f), TextAlignmentOptions.Center);

		float[] xs = { -174, -58, 58, 174 };
		for (int i = 0; i < _abilityDefs.Length; i++)
		{
			var key = _abilityDefs[i].Key;
			var go = AddButton(content, "HostPanel_Ability_" + key, new Vector2(xs[i], 45), new Vector2(110, 44),
				_abilityDefs[i].Label, 14f, Color.white, TextAlignmentOptions.Center,
				() => _abilityEnabled[key] = !_abilityEnabled[key]);
			_abilityButtons.Add((key, go.GetComponent<Button>()));
		}

		PanelWidgets.CreateDivider(content, new Vector2(0, 5), 420);
		var boxSprite = PanelWidgets.FindPanelSprite(root, out var boxType);
		PanelWidgets.CreateBox(content, new Vector2(0, -40), new Vector2(420, 80), boxSprite, boxType, 2.5f);
		var rosterGo = new GameObject("HostPanelRoster", typeof(RectTransform));
		rosterGo.transform.SetParent(content, false);
		_rosterRows = (RectTransform)rosterGo.transform;
		_rosterRows.anchoredPosition = new Vector2(0, -40);
		_rosterRows.sizeDelta = new Vector2(400, 72);
		_rosterKey = null;

		_rankedButton = AddButton(content, "HostPanel_Ranked", new Vector2(-212, -125), new Vector2(140, 60), "Ranked: Off",
			16f, Color.white, TextAlignmentOptions.Center, () => _rankedNext = !_rankedNext).GetComponent<Button>();
		AddButton(content, "HostPanel_Ranks", new Vector2(212, -125), new Vector2(140, 60), "Ranks (F6)",
			16f, Color.white, TextAlignmentOptions.Center, RankedUi.TogglePanel);
		_startButton = AddButton(content, "HostPanel_Start", new Vector2(0, -125), new Vector2(260, 60), "Start Playing",
			22f, PanelWidgets.DefaultAccentColor, TextAlignmentOptions.Center, OnStartOrStopClicked).GetComponent<Button>();
		_statusText = AddLabel(content, "HostPanelStatus", new Vector2(0, -185), new Vector2(560, 40), "",
			16f, new Color(1f, 1f, 1f, 0.8f), TextAlignmentOptions.Center);
	}

	private void OnToggleOrReadyClicked()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr != null && mgr.IsHost) OnToggleHostPanelClicked();
		else OnReadyClicked();
	}

	private void OnToggleHostPanelClicked()
	{
		if (_hostPanel == null) return;
		if (MpNetworkManager.LatestMpPanel != null) MpNetworkManager.LatestMpPanel.SetActive(false);
		_hostPanel.SetActive(true);
	}

	// Not a top-level pause-menu row - only reachable via the "Host Panel"
	// toggle button installed inside the DOTnet panel (InstallMenuRow
	// below), so its Back button/Escape return there rather than to the
	// main pause menu.
	private GameObject BuildStandalonePanel(pauseMenuScript menu)
	{
		var panel = PauseMenuHelper.GetOrCreatePanel(menu, "HostPanel", "Host Panel", backTarget: MpNetworkManager.LatestMpPanel);
		if (panel == null) return null;

		var closer = panel.GetComponent<PanelEscapeCloser>();
		if (closer != null)
		{
			// Escape backs out of an open map/save picker first (same as
			// hitting its own Cancel button), and only closes the whole
			// Host Panel once no picker is open.
			closer.ConsumeEscapeFirst = () =>
			{
				if (_activePicker == PickerKind.None) return false;
				_activePicker = PickerKind.None;
				return true;
			};
		}

		_hostPanel = panel;
		return panel;
	}

	private void OnCycleModeClicked()
	{
		_mode = _mode switch
		{
			Mode.Normal => Mode.Coop,
			Mode.Coop => Mode.HideAndSeek,
			Mode.HideAndSeek => Mode.Tag,
			Mode.Tag => Mode.Infection,
			Mode.Infection => Mode.BattleRoyale,
			Mode.BattleRoyale => Mode.KingOfTheHill,
			Mode.KingOfTheHill => Mode.Race,
			_ => Mode.Normal,
		};
		_selectedSaveName = null;
	}

	private void BuildPickerSection(Transform panel)
	{
		_pickerSection = PanelWidgets.CreateContainer(panel, "HostPanel_PickerSection", Vector2.zero).gameObject;
		PanelWidgets.CreateDivider(_pickerSection.transform, new Vector2(0, 190), 420);
		_pickerHeader = AddLabel(_pickerSection.transform, "HostPanel_PickerHeader", new Vector2(0, 165),
			new Vector2(400, 34), "", 22f, PanelWidgets.DefaultAccentColor, TextAlignmentOptions.Center);

		_pickerPrevButton = AddButton(_pickerSection.transform, "HostPanel_PickerPrev", new Vector2(-150, -160),
			new Vector2(56, 40), "<", 18f, PanelWidgets.DefaultAccentColor, TextAlignmentOptions.Center, () => ChangePickerPage(-1)).GetComponent<Button>();
		_pickerNextButton = AddButton(_pickerSection.transform, "HostPanel_PickerNext", new Vector2(150, -160),
			new Vector2(56, 40), ">", 18f, PanelWidgets.DefaultAccentColor, TextAlignmentOptions.Center, () => ChangePickerPage(1)).GetComponent<Button>();
		_pickerPageLabel = AddLabel(_pickerSection.transform, "HostPanel_PickerPageLabel", new Vector2(0, -160),
			new Vector2(180, 30), "", 14f, new Color(1f, 1f, 1f, 0.6f), TextAlignmentOptions.Center);

		AddButton(_pickerSection.transform, "HostPanel_PickerCancel", new Vector2(0, -205), new Vector2(260, 46),
			"Cancel", 20f, Color.white, TextAlignmentOptions.Center, () => _activePicker = PickerKind.None);
		_pickerSection.SetActive(false);
	}

	private void OnOpenMapPickerClicked()
	{
		_activePicker = PickerKind.Map;
		_pickerPage = 0;
		RefreshPickerRows();
	}

	private void OnOpenSavePickerClicked()
	{
		_activePicker = PickerKind.Save;
		_pickerPage = 0;
		RefreshPickerRows();
	}

	private static string SaveRootFolder(Mode mode) => mode == Mode.Coop ? "/SavedataCoop" : null;

	private List<string> ListSavesForCurrentMode()
	{
		var root = SaveRootFolder(_mode);
		if (root == null) return new List<string>();
		var path = Application.persistentDataPath + root;
		if (!Directory.Exists(path)) return new List<string>();
		return Directory.GetDirectories(path).Select(Path.GetFileName).OrderBy(n => n).ToList();
	}

	private const int PickerRowsPerPage = 5;

	private void RefreshPickerRows()
	{
		foreach (var row in _pickerRows) Object.DestroyImmediate(row);
		_pickerRows.Clear();

		var entries = new List<(string Label, System.Action OnClick)>();
		if (_activePicker == PickerKind.Map)
		{
			SetText(_pickerHeader, "Choose a Map");
			entries.Add(("Base Game", () => { _selectedMapIndex = -2; _activePicker = PickerKind.None; Debug.Log("[HostPanel] map picker: selected Base Game (-2)"); }));
			if (MpMapLibrary.HasBSide) entries.Add(("B-Side", () => { _selectedMapIndex = -3; _activePicker = PickerKind.None; Debug.Log("[HostPanel] map picker: selected B-Side (-3)"); }));
			for (int i = 0; i < _hostableMaps.Count; i++)
			{
				var idx = i;
				entries.Add((_hostableMaps[i].Name, () => { _selectedMapIndex = idx; _activePicker = PickerKind.None; Debug.Log($"[HostPanel] map picker: selected hub map idx={idx} name={_hostableMaps[idx].Name}"); }));
			}
		}
		else if (_activePicker == PickerKind.Save)
		{
			SetText(_pickerHeader, "Choose a Save");
			entries.Add(("New Save", () => { _selectedSaveName = null; _activePicker = PickerKind.None; }));
			foreach (var name in ListSavesForCurrentMode())
			{
				var captured = name;
				entries.Add((captured, () => { _selectedSaveName = captured; _activePicker = PickerKind.None; }));
			}
		}

		var totalPages = Mathf.Max(1, Mathf.CeilToInt(entries.Count / (float)PickerRowsPerPage));
		_pickerPage = Mathf.Clamp(_pickerPage, 0, totalPages - 1);

		float y = 115f;
		const float spacing = 52f;
		var start = _pickerPage * PickerRowsPerPage;
		var end = Mathf.Min(start + PickerRowsPerPage, entries.Count);
		for (int i = start; i < end; i++)
		{
			if (i > start) _pickerRows.Add(PanelWidgets.CreateDivider(_pickerSection.transform, new Vector2(0, y + spacing / 2f), 380));
			_pickerRows.Add(CreatePickerRow(entries[i].Label, y, entries[i].OnClick));
			y -= spacing;
		}

		SetText(_pickerPageLabel, totalPages > 1 ? $"Page {_pickerPage + 1}/{totalPages}" : "");
		if (_pickerPrevButton != null) _pickerPrevButton.interactable = _pickerPage > 0;
		if (_pickerNextButton != null) _pickerNextButton.interactable = _pickerPage < totalPages - 1;
	}

	private void ChangePickerPage(int delta)
	{
		_pickerPage += delta;
		RefreshPickerRows();
	}

	private GameObject CreatePickerRow(string label, float y, System.Action onClick)
	{
		return AddButton(_pickerSection.transform, "HostPanel_PickerRow", new Vector2(0, y), new Vector2(380, 44),
			label, 18f, Color.white, TextAlignmentOptions.MidlineLeft, onClick);
	}

	// ---- PanelWidgets helpers: one look for the whole panel, with Juke's FitLabel on every label ----
	private TMP_Text AddLabel(Transform parent, string name, Vector2 pos, Vector2 size, string text,
		float fontSize, Color color, TextAlignmentOptions align)
	{
		var tmp = PanelWidgets.CreateLabel(parent, _font, pos, size, text, fontSize, color, align);
		tmp.name = name;
		tmp.fontSizeMin = PanelWidgets.MinFitFontSize;
		tmp.fontSizeMax = fontSize;
		SetText(tmp, text);
		return tmp;
	}

	private GameObject AddButton(Transform parent, string name, Vector2 pos, Vector2 size, string label,
		float fontSize, Color textColor, TextAlignmentOptions align, System.Action onClick)
	{
		var go = PanelWidgets.CreateButton(parent, _font, name, pos, size, label, fontSize, textColor, align);
		var tmp = LabelOf(go);
		if (tmp != null)
		{
			tmp.fontSizeMin = PanelWidgets.MinFitFontSize;
			tmp.fontSizeMax = fontSize;
			PanelWidgets.FitLabel(tmp);
		}
		var button = go.GetComponent<Button>();
		if (button != null && onClick != null)
			button.onClick.AddListener(() => { try { onClick(); } catch (System.Exception e) { Debug.LogWarning("[HostPanel] click failed: " + e.Message); } });
		return go;
	}

	// Rebuilt only when a line changes or a player's look arrives; the rows animate themselves in between.
	private void UpdateRoster(List<string> lines)
	{
		var key = string.Join("\n", lines);
		if (key == _rosterKey && MpChatRow.ResolveVersion == _rosterResolveVersion) return;
		_rosterKey = key;
		_rosterResolveVersion = MpChatRow.ResolveVersion;
		for (int i = _rosterRows.childCount - 1; i >= 0; i--) Destroy(_rosterRows.GetChild(i).gameObject);
		float y = 0f;
		foreach (var line in lines)
		{
			var row = MpChatRow.Build(_rosterRows, _font, line, _rosterRows.sizeDelta.x, 14f, false, y, true);
			y -= row.Height + 2f;
		}
	}

	private static void SetText(TMP_Text tmp, string text, Color? color = null)
	{
		if (tmp == null) return;
		string value = text ?? "";
		bool sameColor = !color.HasValue || (tmp.color == color.Value && tmp.faceColor == color.Value);
		if (tmp.text == value && sameColor) return; // FitLabel forces a mesh rebuild; skip it when nothing changed
		tmp.richText = false;
		tmp.text = value;
		if (color.HasValue) { tmp.color = color.Value; tmp.faceColor = color.Value; }
		PanelWidgets.FitLabel(tmp);
	}

	private static void SetButtonText(GameObject go, string text, Color? color = null) => SetText(LabelOf(go), text, color);

	private static TMP_Text LabelOf(GameObject go)
	{
		if (go == null) return null;
		var label = go.transform.Find("Text (TMP)");
		return label != null ? label.GetComponent<TMP_Text>() : null;
	}

	private static TMP_FontAsset FindFont(GameObject panel)
	{
		try
		{
			var title = panel != null ? panel.transform.Find("Settings") : null;
			if (title == null && panel != null && panel.transform.childCount > 0) title = panel.transform.GetChild(0);
			var tmp = title != null ? title.GetComponentInChildren<TMP_Text>(true) : null;
			return tmp != null && tmp.font != null ? tmp.font : TMP_Settings.defaultFontAsset;
		}
		catch (System.Exception)
		{
			return null; // TMP falls back to its own default asset
		}
	}

	private void RefreshMapList()
	{
		if (_mapListLoading) return;
		_mapListLoading = true;
		Debug.Log($"[HostPanel] RefreshMapList: starting fetch, current _selectedMapIndex={_selectedMapIndex}");
		var previouslySelectedHubId = _selectedMapIndex >= 0 && _selectedMapIndex < _hostableMaps.Count
			? _hostableMaps[_selectedMapIndex].HubId
			: null;
		new Thread(() =>
		{
			try { _hostableMaps = MpMapLibrary.GetHostableMaps(); }
			finally
			{
				_mapListLoading = false;
				Debug.Log($"[HostPanel] RefreshMapList: fetch completed, previouslySelectedHubId={previouslySelectedHubId ?? "null"} _selectedMapIndex(before any touch)={_selectedMapIndex}");
				if (previouslySelectedHubId != null)
					_selectedMapIndex = _hostableMaps.FindIndex(m => m.HubId == previouslySelectedHubId);
			}
		})
		{ IsBackground = true }.Start();
	}

	private bool AllReady(MpNetworkManager mgr)
	{
		if (!_readyStates.TryGetValue(mgr.LocalPlayerId, out var self) || !self) return false;
		foreach (var p in mgr.LastSnapshotPlayers)
			if (!_readyStates.TryGetValue(p.id, out var r) || !r) return false;
		return true;
	}

	private void RefreshMenu()
	{
		var mgr = MpNetworkManager.Instance;

		bool inLobby = mgr != null && mgr.InLobby;
		bool isHost = mgr != null && mgr.IsHost;
		bool canConfigure = isHost && inLobby && !_roundActive;

		if (!inLobby) { _autoReadyTried = false; _localReadyIntent = false; _lastKnownPlayerId = 0; }
		else if (isHost && !_autoReadyTried)
		{
			_autoReadyTried = true;
			if (mgr.PendingHostMapKind == "base") _selectedMapIndex = -2;
			else if (mgr.PendingHostMapKind == "bside") _selectedMapIndex = -3;
			mgr.PendingHostMapKind = null;
			SendAndApply(mgr, new JObject { ["k"] = "ready", ["ready"] = true });
		}

		if (mgr != null && mgr.LocalPlayerId != 0 && mgr.LocalPlayerId != _lastKnownPlayerId)
		{
			bool resumed = _lastKnownPlayerId != 0 && inLobby;
			_lastKnownPlayerId = mgr.LocalPlayerId;
			if (resumed)
			{
				_autoReadyTried = true;
				SendAndApply(mgr, new JObject { ["k"] = "ready", ["ready"] = isHost || _localReadyIntent });
			}
		}

		if (_toggleButton != null)
		{
			if (isHost) SetButtonText(_toggleButton.gameObject, "Host Panel", PanelWidgets.DefaultAccentColor);
			else
			{
				bool ready = mgr != null && _readyStates.TryGetValue(mgr.LocalPlayerId, out var tr) && tr;
				SetButtonText(_toggleButton.gameObject, ready ? "Unready" : "Ready", PanelWidgets.DefaultAccentColor);
			}
		}

		if (_hostPanel == null || !_hostPanel.activeInHierarchy) return;

		if (_modeButton != null)
		{
			_modeButton.interactable = canConfigure;
			SetButtonText(_modeButton.gameObject, "Mode:\n" + ModeLabel(_mode));
		}
		if (_rankedButton != null)
		{
			bool rankable = RankedModeOf(_mode) != null;
			_rankedButton.interactable = canConfigure && rankable;
			bool on = _roundActive ? _roundRanked : _rankedNext && rankable;
			SetButtonText(_rankedButton.gameObject, rankable ? "Ranked:\n" + (on ? "On" : "Off") : "Ranked:\nn/a");
		}
		if (_mapButton != null)
		{
			_mapButton.interactable = canConfigure;
			var mapLabel = _selectedMapIndex >= 0 && _selectedMapIndex < _hostableMaps.Count ? _hostableMaps[_selectedMapIndex].Name
				: _selectedMapIndex == -2 ? "Base Game"
				: _selectedMapIndex == -3 ? "B-Side"
				: "Current Map";
			if (mapLabel != _lastLoggedMapLabel)
			{
				_lastLoggedMapLabel = mapLabel;
				Debug.Log($"[HostPanel] map label changed to '{mapLabel}' (_selectedMapIndex={_selectedMapIndex})");
			}
			SetButtonText(_mapButton.gameObject, "Map:\n" + mapLabel);
		}
		if (_saveButton != null)
		{
			bool canPickSave = canConfigure && SaveRootFolder(_mode) != null;
			_saveButton.interactable = canPickSave;
			var saveLabel = _selectedSaveName ?? "New Save";
			if (saveLabel.Length > 14) saveLabel = saveLabel.Substring(0, 12) + "..";
			SetButtonText(_saveButton.gameObject, "Save:\n" + saveLabel);
		}

		bool showingPicker = _activePicker != PickerKind.None;
		if (_modeButton != null) _modeButton.gameObject.SetActive(!showingPicker);
		if (_mapButton != null) _mapButton.gameObject.SetActive(!showingPicker);
		if (_saveButton != null) _saveButton.gameObject.SetActive(!showingPicker);
		if (_mainContent != null) _mainContent.SetActive(!showingPicker);
		if (_pickerSection != null) _pickerSection.SetActive(showingPicker);
		if (showingPicker) return;

		bool canConfigureAbilities = canConfigure && _mode == Mode.Normal;
		foreach (var (key, btn) in _abilityButtons)
		{
			if (btn == null) continue;
			bool enabled = _abilityEnabled[key];
			btn.interactable = canConfigureAbilities;
			var label = _abilityDefs.First(d => d.Key == key).Label;
			SetButtonText(btn.gameObject, label + "\n" + (enabled ? "On" : "Off"),
				enabled ? PanelWidgets.DefaultAccentColor : new Color(1f, 1f, 1f, 0.55f));
		}

		if (_rosterRows != null)
		{
			var lines = new List<string>();
			if (mgr != null && inLobby)
			{
				bool selfReady = _readyStates.TryGetValue(mgr.LocalPlayerId, out var sr) && sr;
				var mine = RankedService.LocalBadgeMarkup();
				lines.Add(MpNetworkManager.SanitizeForRichText(MpNetworkManager.GetDisplayName()) + ": " + (selfReady ? "Ready" : "Waiting") + (mine != null ? "   " + mine : ""));
				double now = Time.realtimeSinceStartupAsDouble;
				foreach (var p in mgr.LastSnapshotPlayers)
				{
					bool ready = _readyStates.TryGetValue(p.id, out var rr) && rr;
					var badge = RankedService.BadgeMarkup(p.id);
					// Ping column (I6) and, for late joiners, their place in the spectator queue (D8).
					var ms = MpExtras.Pings.Ms(p.id, now);
					int inLine = _spectators.PositionOf(p.id);
					string state = inLine > 0 ? "Spectating, #" + inLine + " in line" : ready ? "Ready" : "Waiting";
					lines.Add(MpNetworkManager.SanitizeForRichText(p.name ?? ("Player " + p.id)) + ": " + state + (badge != null ? "   " + badge : "")
						+ "   <color=" + Recharge.Net.PingTracker.Color(ms) + ">" + Recharge.Net.PingTracker.Label(ms) + "</color>");
				}
			}
			UpdateRoster(lines);
		}

		bool roundActiveAsHost = _roundActive && isHost;
		if (_startButton != null)
		{
			if (!isHost)
			{
				_startButton.interactable = mgr != null && inLobby;
				bool selfReady = mgr != null && _readyStates.TryGetValue(mgr.LocalPlayerId, out var sready) && sready;
				SetButtonText(_startButton.gameObject, selfReady ? "Unready" : "Ready", PanelWidgets.DefaultAccentColor);
			}
			else if (roundActiveAsHost)
			{
				_startButton.interactable = true;
				SetButtonText(_startButton.gameObject, "Stop Playing", PanelWidgets.DefaultAccentColor);
			}
			else
			{
				_startButton.interactable = mgr != null && inLobby && isHost && !_roundActive && (_mode != Mode.Coop || AllReady(mgr));
				SetButtonText(_startButton.gameObject, "Start Playing", PanelWidgets.DefaultAccentColor);
			}
		}

		if (_statusText == null) return;
		string statusText;
		if (mgr == null || !inLobby) statusText = "Host or join a lobby to play.";
		else if (roundActiveAsHost) statusText = "Playing - click Stop Playing to end.";
		else if (_roundActive) statusText = "Playing.";
		else if (!isHost) statusText = "Waiting for the host to start.";
		else if (!string.IsNullOrEmpty(_statusMessage)) statusText = _statusMessage;
		else if (_mode == Mode.Coop && !AllReady(mgr)) statusText = "Waiting for everyone to ready up...";
		else statusText = "Ready - click Start Playing!";
		SetText(_statusText, statusText, roundActiveAsHost || (mgr != null && inLobby && isHost && (_mode != Mode.Coop || AllReady(mgr)))
			? PanelWidgets.DefaultAccentColor
			: new Color(1f, 1f, 1f, 0.8f));
	}

	private enum Mode { Normal, Coop, HideAndSeek, Tag, BattleRoyale, Infection, KingOfTheHill, Race }
	// Hide & Seek, Tag and Infection share the chase manager, the seeker pick and the round timings (#37).
	private bool IsChaseMode => _mode == Mode.HideAndSeek || _mode == Mode.Tag || _mode == Mode.Infection;
	private static string ModeLabel(Mode m) => m switch
	{
		Mode.Coop => "Co-op",
		Mode.HideAndSeek => "Hide & Seek",
		Mode.Tag => "Tag",
		Mode.Infection => "Infection",
		Mode.BattleRoyale => "Battle Royale",
		Mode.KingOfTheHill => "King of the Hill",
		Mode.Race => "Race",
		_ => "Normal",
	};
	private readonly KothMode _koth = new KothMode();
	private readonly RaceMode _race = new RaceMode();
	private bool _pendingKothStart, _pendingRaceStart;
	private const float InfectionCountdownSeconds = 5f;
	private readonly CoopManager _coop = new CoopManager();
	private readonly HideSeekManager _hideSeek = new HideSeekManager();
	private readonly NormalMode _normal = new NormalMode();
	// Hide & Seek round parameters (host picks the seeker + timings; resent to late joiners).
	private int _roundSeekerId = -1;
	private float _roundHideSeconds = 20f;
	private float _roundSeekSeconds = 120f;
	private bool _pendingHideSeekStart;
	private readonly BattleRoyaleMode _br = new BattleRoyaleMode();
	private bool _pendingBrStart;
	private List<int> _roundPlayers = new List<int>();
	private bool _rankedNext;          // host: the next round is ranked
	private bool _roundRanked;
	private bool _roundScored;
	private Button _rankedButton;

	// Ranked counts for the free-for-all modes only (#ranked).
	private static Recharge.Net.RankedMode? RankedModeOf(Mode m) => m switch
	{
		Mode.BattleRoyale => Recharge.Net.RankedMode.BattleRoyale,
		Mode.Tag => Recharge.Net.RankedMode.Tag,
		Mode.HideAndSeek => Recharge.Net.RankedMode.HideAndSeek,
		_ => null,
	};
	private const float TagCountdownSeconds = 3f; // Tag has no hiding phase: a short "get ready" before "it" can tag
	private Mode _mode = Mode.Normal;
	private bool _roundActive;
	private int _roundPlayerCount = 1;
	private float _cloneHideAccumulator;
	private const float CloneHideInterval = 0.5f;
	private int _lastAppliedRoundId = -1;
	private int _lastAppliedRoundFrom = -1;
	private int _sentRoundId;
	private float _roundResendAccumulator;
	private const float RoundResendInterval = 3f;
	private int _pendingStopResends;
	private float _stopResendAccumulator;
	private const float StopResendInterval = 1f;
	private float _readyResendAccumulator;
	private const float ReadyResendInterval = 2f;
	private string _roundMapHubId;
	private string _roundMapKind = "current";
	private volatile bool _mapDownloading;
	// Sharing a local, unpublished map to the hub (privately) before a round can start. The upload runs off the main
	// thread; when it returns, OnStartClicked is re-entered with the resulting private hub id ready.
	private volatile bool _sharingMap;
	private string _pendingPrivateId;
	private int _pendingPrivateMapIndex = -1;
	private string _statusMessage = "";
	// The host's position captured when the round starts: everyone teleports
	// here on start, and late joiners spawn here too (the host's first spawn).
	private double _roundSpawnX, _roundSpawnY;
	private bool _hasRoundSpawn;

	private Movement _localMovement;

	/// <summary>No pause-menu row for DOTnet: in a lobby, F4 in the pause menu opens its panel (Ready / Host Panel, Leave Lobby, Colour).</summary>
	public static string PanelKey => MpKeys.Name("lobbyPanel"); // F4 by default (keys.txt, M8)
	private bool _wasInLobby;

	private void HandlePanelKey(MpNetworkManager mgr)
	{
		bool inLobby = mgr.InLobby;
		if (inLobby && !_wasInLobby)
			mgr.ChatLines.Add("[DOTnet] In the pause menu, press " + PanelKey + " for Ready, the Host Panel and Leave Lobby.");
		_wasInLobby = inLobby;
		var kb = Keyboard.current;
		if (!inLobby || kb == null || !MpKeys.Pressed(kb, "lobbyPanel")) return;
		if (UnityEngine.SceneManagement.SceneManager.GetActiveScene().name == "MainMenu") return;
		var main = MpNetworkManager.LatestMainBit;
		var panel = MpNetworkManager.LatestMpPanel;
		if (main == null || panel == null || !main.activeInHierarchy) return; // only from the pause menu's main page
		main.SetActive(false);
		panel.SetActive(true);
	}

	private void Update()
	{
		RefreshMenu();

		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		HandlePanelKey(mgr);
		var kb6 = Keyboard.current;
		if (kb6 != null && MpKeys.Pressed(kb6, "ranks")) RankedUi.TogglePanel();
		if (RankedUi.PanelOpen && kb6 != null && kb6[Key.Escape].wasPressedThisFrame) RankedUi.ClosePanel();

		mgr.OnGameMessage -= OnGameMessage;
		mgr.OnGameMessage += OnGameMessage;

		if (_localMovement == null)
		{
			var playerGo = GameObject.FindGameObjectWithTag("Player");
			if (playerGo != null)
			{
				_localMovement = playerGo.GetComponent<Movement>();
				if (_mode == Mode.Coop && _localMovement != null) _coop.RefreshSceneReferences(_localMovement);				if (IsChaseMode && _localMovement != null) _hideSeek.RefreshLocalMovement(_localMovement);
				if (_mode == Mode.BattleRoyale && _localMovement != null) _br.RefreshLocalMovement(_localMovement);
				if (_mode == Mode.KingOfTheHill && _localMovement != null) _koth.RefreshLocalMovement(_localMovement);
				if (_mode == Mode.Race && _localMovement != null) _race.RefreshLocalMovement(_localMovement);
				if (_mode != Mode.Coop && _localMovement != null && _lastAppliedAbilities != null)
					_normal.Apply(_localMovement, _lastAppliedAbilities);
				if (_roundActive && _localMovement != null) TeleportLocalPlayerToStartSpawn();
			}
		}
		TryApplyPendingAbilities();
		TryStartModeEconomy();
		TryCloseMenuIfNeeded();
		TryEnterWorld();
		TryApplyPendingSceneChange();
		TryTeleportToStartSpawn();

		if (mgr.IsHost && _pendingStopResends > 0)
		{
			_stopResendAccumulator += Time.unscaledDeltaTime;
			if (_stopResendAccumulator >= StopResendInterval)
			{
				_stopResendAccumulator = 0f;
				_pendingStopResends--;
				mgr.SendGameMessage(new JObject { ["k"] = "stop" });
			}
		}

		if (!mgr.InLobby) { EndRoundLocally("left the lobby"); if (_check != null) CloseReadyCheck(); return; }
		TrackSpectators(mgr);
		TickVote(mgr);
		TickReadyCheck(mgr);

		if (!_roundActive)
		{
			_readyResendAccumulator += Time.unscaledDeltaTime;
			if (_readyResendAccumulator >= ReadyResendInterval)
			{
				_readyResendAccumulator = 0f;
				SendAndApply(mgr, new JObject { ["k"] = "ready", ["ready"] = mgr.IsHost || _localReadyIntent });
			}
			return;
		}

		if (mgr.IsHost)
		{
			_roundResendAccumulator += Time.unscaledDeltaTime;
			if (_roundResendAccumulator >= RoundResendInterval)
			{
				_roundResendAccumulator = 0f;
				ResendCurrentRoundState();
			}
		}

		if (_mode == Mode.Coop)
		{
			_cloneHideAccumulator += Time.unscaledDeltaTime;
			if (_cloneHideAccumulator >= CloneHideInterval)
			{
				_cloneHideAccumulator = 0f;
				_coop.HideCloneUpgradeBoxes();
			}
			_coop.Tick(Time.unscaledDeltaTime, mgr.IsHost, mgr.SendGameMessage);
		}
		else if (IsChaseMode && _hideSeek.Active)
		{
			_hideSeek.Tick(Time.unscaledDeltaTime, mgr.SendGameMessage);
			if (_hideSeek.IsOver) ScoreRound(_hideSeek.Placements());
		}
		else if (_mode == Mode.BattleRoyale && _br.Active)
		{
			_br.Tick(Time.unscaledDeltaTime, mgr.SendGameMessage);
			if (_br.Over) ScoreRound(_br.Placements());
		}
		else if (_mode == Mode.KingOfTheHill && _koth.Active)
		{
			_koth.Tick(Time.unscaledDeltaTime, mgr.SendGameMessage);
			if (_koth.Over) ScoreRound(_koth.Placements());
		}
		else if (_mode == Mode.Race && _race.Active)
		{
			_race.Tick(Time.unscaledDeltaTime, mgr.SendGameMessage);
			if (_race.Over) ScoreRound(_race.Placements());
		}
	}

	private void ScoreRound(Dictionary<int, int> placements)
	{
		if (_roundScored) return;
		_roundScored = true;
		if (_roundRanked) RankedService.Finish(MpNetworkManager.Instance?.LocalPlayerId ?? -1, placements);
	}

	private static void mgrSend(JObject msg) => MpNetworkManager.Instance?.SendGameMessage(msg);

	private void OnGameMessage(int from, JObject payload)
	{
		var kind = (string)payload["k"];
		if (kind == "ready")
		{
			_readyStates[from] = (bool)payload["ready"];
		}
		else if (kind == "start")
		{
			var roundId = payload["roundId"]?.Value<int>() ?? -1;
			Debug.Log($"[HostPanel] recv start: from={from} roundId={roundId} lastApplied={_lastAppliedRoundId} localId={MpNetworkManager.Instance?.LocalPlayerId}");
			// The host resends its start; apply each (host, round) once. Keyed by sender too, so another host's round 1
			// (a new lobby, or a host change) is not mistaken for a repeat of the last one.
			if (roundId == _lastAppliedRoundId && from == _lastAppliedRoundFrom) return;
			_lastAppliedRoundId = roundId;
			_lastAppliedRoundFrom = from;

			var modeStr = (string)payload["mode"];
			_mode = ModeFromWire(modeStr);
			if (IsChaseMode)
			{
				_roundSeekerId = payload["seekerId"]?.Value<int>() ?? -1;
				_roundHideSeconds = payload["hideSeconds"]?.Value<float>() ?? 20f;
				_roundSeekSeconds = payload["seekSeconds"]?.Value<float>() ?? 120f;
			}
			_readyStates.Clear();
			_roundActive = true;
			if (MpNetworkManager.LatestMpPanel != null) MpNetworkManager.LatestMpPanel.SetActive(false);
			if (_mode == Mode.Coop) _coop.HideCloneUpgradeBoxes();
			_roundMapHubId = (string)payload["mapHubId"];
			_roundMapKind = payload["mapKind"]?.Value<string>() ?? "current";
			_selectedSaveName = payload["saveName"]?.Value<string>();
			_roundPlayerCount = payload["playerCount"]?.Value<int>() ?? (MpNetworkManager.Instance?.LastSnapshotPlayers.Count + 1 ?? 1);
			if (payload["spawnX"] != null && payload["spawnY"] != null)
			{
				_roundSpawnX = payload["spawnX"].Value<double>();
				_roundSpawnY = payload["spawnY"].Value<double>();
				_hasRoundSpawn = true;
			}
			else _hasRoundSpawn = false;
			_pendingAbilities = _mode != Mode.Coop ? payload["abilities"] as JObject : null;
			_lastAppliedAbilities = _pendingAbilities;
			_pendingModeStart = _mode == Mode.Coop;
			_roundPlayers = (payload["players"] as JArray)?.Select(t => t.Value<int>()).ToList() ?? new List<int>();
			_roundSettings = SettingsFromWire(payload["set"] as JObject);
			CloseReadyCheck();
			// Left out of a full round (D8): watch this one; the host's queue puts us in the next.
			int me = MpNetworkManager.Instance?.LocalPlayerId ?? -1;
			_spectating = UsesRoster(_mode) && _roundPlayers.Count > 0 && !_roundPlayers.Contains(me);
			if (_spectating) MpNetworkManager.Instance?.ChatLines.Add("[DOTnet] The round is full: you're spectating, and first in line for the next one.");
			_pendingHideSeekStart = IsChaseMode && !_spectating;
			_pendingBrStart = _mode == Mode.BattleRoyale && !_spectating;
			_pendingKothStart = _mode == Mode.KingOfTheHill && !_spectating;
			_pendingRaceStart = _mode == Mode.Race && !_spectating;
			_roundRanked = payload["ranked"]?.Value<bool>() == true && RankedModeOf(_mode) != null && !_spectating;
			_roundScored = false;
			if (_roundRanked) RankedService.BeginRound(RankedModeOf(_mode).Value, mgrSend);
			else RankedService.EndRound();
			TryStartModeEconomy();
			TryApplyPendingAbilities();
			_pendingTeleportToStart = true;
			_statusMessage = "Playing!";
			if (_roundMapKind == "base" || _roundMapKind == "bside")
			{
				_pendingSceneChangeKind = _roundMapKind;
			}
			else
			{
				EnsureMapLoaded(_roundMapHubId, closeMenuWhenReady: true);
				TryCloseMenuIfNeeded();
			}
		}
		else if (kind == "stop")
		{
			EndRoundLocally("host ended the session");
		}
		else if (kind == "coopSync" || kind == "coopDelta")
		{
			_coop.HandleMessage(kind, payload, from, MpNetworkManager.Instance.LocalPlayerId);
		}
		else if (kind == "hs_tag")
		{
			_hideSeek.OnMessage(payload);
		}
		else if (kind == "br_shot" || kind == "br_hit" || kind == "br_dead")
		{
			_br.OnMessage(from, payload, mgrSend);
		}
		else if (kind == "koth")
		{
			_koth.OnMessage(from, payload);
		}
		else if (kind == "race_cp")
		{
			_race.OnMessage(from, payload);
		}
		else if (kind == "mv_open" || kind == "mv_cast" || kind == "mv_result" || kind == "teams")
		{
			OnLobbyToolMessage(from, kind, payload);
		}
		else if (kind == "rk")
		{
			RankedService.OnRk(from, payload, _roundRanked ? mgrSend : null);
		}
		else if (kind == "rc_open" || kind == "rc_ans" || kind == "rc_end")
		{
			OnReadyCheckMessage(from, kind, payload);
		}
	}

	private void EnsureMapLoaded(string mapHubId, bool closeMenuWhenReady)
	{
		if (string.IsNullOrEmpty(mapHubId) || _host == null) { if (closeMenuWhenReady) _pendingMenuClose = true; return; }
		if (MpMapLibrary.IsDownloaded(mapHubId))
		{
			_host.Events.Emit("recharge.maps.load_requested", mapHubId);
			if (closeMenuWhenReady) _pendingMenuClose = true;
			return;
		}
		if (_mapDownloading) return;
		_mapDownloading = true;
		_statusMessage = "Downloading map...";
		new Thread(() =>
		{
			try
			{
				MpMapLibrary.DownloadAndExtract(mapHubId);
				_host.Events.Emit("recharge.maps.load_requested", mapHubId);
				if (closeMenuWhenReady) _pendingMenuClose = true;
			}
			catch (System.Exception e) { _statusMessage = "Map download failed: " + e.Message; }
			finally { _mapDownloading = false; }
		})
		{ IsBackground = true }.Start();
	}

	private JObject _pendingAbilities;
	private JObject _lastAppliedAbilities;

	private void TryApplyPendingAbilities()
	{
		if (_pendingAbilities == null || _localMovement == null) return;
		_normal.Apply(_localMovement, _pendingAbilities);
		_pendingAbilities = null;
	}

	private bool _pendingModeStart;

	private void TryStartModeEconomy()
	{
		if (_localMovement == null) return;
		if (_pendingModeStart)
		{
			_pendingModeStart = false;
			try
			{
				var mgrInst = MpNetworkManager.Instance;
				_coop.Begin(mgrInst.IsHost, _roundPlayerCount, _localMovement, _selectedSaveName);
			}
			catch (System.Exception e) { Debug.LogError("[HostPanel] Coop.Begin failed: " + e); }
		}
		if (_pendingBrStart)
		{
			_pendingBrStart = false;
			try
			{
				var mgrInst = MpNetworkManager.Instance;
				double zx = _roundSpawnX, zy = _roundSpawnY;
				if (!_hasRoundSpawn) MpOrigin.ToWorld(_localMovement.transform.position, out zx, out zy);
				var others = _roundPlayers.Where(id => id != mgrInst.LocalPlayerId);
				if (!others.Any()) others = mgrInst.LastSnapshotPlayers.Select(p => p.id).ToList();
				_br.ZoneSpeed = _roundSettings.ZoneSpeed;
				_br.Begin(mgrInst.LocalPlayerId, _localMovement, others, zx, zy);
			}
			catch (System.Exception e) { Debug.LogError("[HostPanel] BattleRoyale.Begin failed: " + e); }
		}
		if (_pendingHideSeekStart)
		{
			_pendingHideSeekStart = false;
			try
			{
				var mgrInst = MpNetworkManager.Instance;
				_hideSeek.Begin(mgrInst.LocalPlayerId, _localMovement, _roundSeekerId,
					_mode == Mode.Tag ? TagCountdownSeconds : _mode == Mode.Infection ? InfectionCountdownSeconds : _roundHideSeconds,
					_roundSeekSeconds, tag: _mode == Mode.Tag, infection: _mode == Mode.Infection, players: RoundOthers(mgrInst));
			}
			catch (System.Exception e) { Debug.LogError("[HostPanel] HideSeek.Begin failed: " + e); }
		}
		if (_pendingKothStart)
		{
			_pendingKothStart = false;
			try
			{
				var mgrInst = MpNetworkManager.Instance;
				double hx = _roundSpawnX, hy = _roundSpawnY;
				if (!_hasRoundSpawn) MpOrigin.ToWorld(_localMovement.transform.position, out hx, out hy);
				_koth.Begin(mgrInst.LocalPlayerId, mgrInst.IsHost, _localMovement, RoundOthers(mgrInst), hx, hy,
					_roundSettings.KothTarget, _roundSettings.KothTimeLimit);
			}
			catch (System.Exception e) { Debug.LogError("[HostPanel] Koth.Begin failed: " + e); }
		}
		if (_pendingRaceStart)
		{
			_pendingRaceStart = false;
			try
			{
				var mgrInst = MpNetworkManager.Instance;
				_race.Begin(mgrInst.LocalPlayerId, _localMovement, RoundOthers(mgrInst), _roundSettings.Laps);
			}
			catch (System.Exception e) { Debug.LogError("[HostPanel] Race.Begin failed: " + e); }
		}
	}

	// The round's other players: the start message's list, or (an older host) whoever is in the snapshot.
	private List<int> RoundOthers(MpNetworkManager mgrInst)
	{
		var others = _roundPlayers.Where(id => id != mgrInst.LocalPlayerId).ToList();
		return others.Count > 0 ? others : mgrInst.LastSnapshotPlayers.Select(p => p.id).ToList();
	}

	private void EndRoundLocally(string reason)
	{
		if (!_roundActive) return;
		_roundActive = false;
		_roundMapHubId = null;
		_roundMapKind = "current";
		_statusMessage = "Round over: " + reason;
		_autoReadyTried = false;
		_normal.Restore();
		_lastAppliedAbilities = null;
		if (_mode == Mode.Coop) _coop.HideCloneUpgradeBoxes();
		_coop.RestoreCloneUpgradeBoxes();
		if (_mode == Mode.Coop) _coop.End(MpNetworkManager.Instance?.IsHost ?? false);
		_hideSeek.End();
		_pendingHideSeekStart = false;
		_br.End();
		_pendingBrStart = false;
		_koth.End();
		_race.End();
		_pendingKothStart = _pendingRaceStart = false;
		_spectating = false;
		_roundRanked = false;
		RankedService.EndRound();
	}

	private bool _pendingMenuClose;

	private void TryCloseMenuIfNeeded()
	{
		if (!_pendingMenuClose || _menu == null) return;
		_pendingMenuClose = false;
		if (_menu.menuOpen) { _menu.menuButtonPressed(); Debug.Log("[HostPanel] TryCloseMenuIfNeeded: closed"); }
		else Debug.Log("[HostPanel] TryCloseMenuIfNeeded: no-op, menu already closed");
	}

	private string _pendingSceneChangeKind;

	private void TryApplyPendingSceneChange()
	{
		if (_pendingSceneChangeKind == null || _menu == null) return;
		var kind = _pendingSceneChangeKind;
		_pendingSceneChangeKind = null;
		var mgrForScene = MpNetworkManager.Instance;
		if (mgrForScene != null) mgrForScene.PendingBaseGameHard = kind == "bside";
		var leaving = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
		bool fromWorld = leaving != "MainMenu";
		if (kind == "bside") _menu.changeSceneHard(); else _menu.changeScene();
		// From inside a world, changeScene goes to the title screen first; nothing then entered the round's world, so a
		// base/B-side round left everyone stuck on the title (#4). Enter it from there like a join does.
		if (fromWorld) RequestEnterWorld(leaving);
	}

	private bool _pendingTeleportToStart;
	private static readonly System.Reflection.FieldInfo StartGateResetPointField = Reflect.FieldOf<startGate>("resetPoint");

	private void TryTeleportToStartSpawn()
	{
		if (!_pendingTeleportToStart || _localMovement == null) return;
		_pendingTeleportToStart = false;
		TeleportLocalPlayerToStartSpawn();
	}

	private void TeleportLocalPlayerToStartSpawn()
	{
		if (_localMovement == null) return;
		Vector2 pos;
		if (_hasRoundSpawn)
		{
			// The host's first-spawn coordinate (world space -> this client's local space).
			pos = (Vector2)MpOrigin.ToLocal(_roundSpawnX, _roundSpawnY);
		}
		else
		{
			// No host spawn (older host, or base game): fall back to the map's start gate.
			courseScript firstCourse = null;
			foreach (var c in CoopManager.SceneObjects<courseScript>())
				if (c != null && (firstCourse == null || c.courseNumber < firstCourse.courseNumber)) firstCourse = c;
			if (firstCourse == null) return;
			var gate = firstCourse.GetComponentInChildren<startGate>(true);
			if (gate == null) return;
			var resetPointGo = StartGateResetPointField?.GetValue(gate) as GameObject;
			if (resetPointGo == null) return;
			pos = resetPointGo.transform.position;
		}
		_localMovement.transform.position = pos;
		// respawnPoint is world space: the game adds FloatingOrigin.currentOrigin back on respawn.
		_localMovement.respawnPoint = pos - (Vector2)MpOrigin.Current;
		var body = _localMovement.GetComponent<Rigidbody2D>();
		if (body != null) body.position = pos;
	}

	private void OnReadyClicked()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || !mgr.InLobby) return;
		bool currentlyReady = _readyStates.TryGetValue(mgr.LocalPlayerId, out var r) && r;
		_localReadyIntent = !currentlyReady;
		SendAndApply(mgr, new JObject { ["k"] = "ready", ["ready"] = !currentlyReady });
		if (!currentlyReady) TryConsumePendingMapLoad();
	}

	private void TryConsumePendingMapLoad()
	{
		var m = MpNetworkManager.GetOrCreate();
		if (!string.IsNullOrEmpty(m.PendingLocalMapId)) { m.LoadPendingLocalMap(); return; }
		if (m.PendingBaseGameHard.HasValue)
		{
			bool hard = m.PendingBaseGameHard.Value;
			m.PendingBaseGameHard = null;
			_pendingSceneChangeKind = hard ? "bside" : "base";
			return;
		}
		if (!string.IsNullOrEmpty(m.PendingMapHubId))
		{
			_statusMessage = "Downloading map...";
			m.DownloadPendingMap();
		}
	}

	private void OnStartOrStopClicked()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr != null && _roundActive && mgr.IsHost) OnStopClicked();
		else OnStartClicked();
	}

	private void OnStopClicked()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || !mgr.InLobby || !mgr.IsHost) return;
		mgr.SendGameMessage(new JObject { ["k"] = "stop" });
		_pendingStopResends = 4;
		_stopResendAccumulator = 0f;
		EndRoundLocally("host ended the session");
	}

	// Uploads a local, unpublished map to the hub privately (via the app, which holds the login), off the main thread.
	// On success it stores the returned id and re-enters OnStartClicked so the round starts with that id as its mapHubId.
	private void BeginShareLocalMap(int mapIndex, MpMapLibrary.HostableMap map)
	{
		if (_sharingMap) return;
		var link = Recharge.Module.Net.RechargeNetModule.SharedLink;
		if (link == null) { _statusMessage = "Can't share this map: the app link isn't connected."; return; }
		_sharingMap = true;
		_statusMessage = "Sharing map...";
		string folder = map.LocalId;
		string name = map.Name;
		System.Threading.Tasks.Task.Run(async () =>
		{
			string id = null, error = null;
			try
			{
				var args = new Recharge.Core.Json.JsonObject();
				args["folder"] = new Recharge.Core.Json.JsonString(folder);
				args["name"] = new Recharge.Core.Json.JsonString(name);
				args["author"] = new Recharge.Core.Json.JsonString("");
				var result = await link.RequestAsync("map.sharePrivate", args, System.TimeSpan.FromMinutes(5)).ConfigureAwait(false);
				if (result is Recharge.Core.Json.JsonObject ro && ro.TryGetValue("id", out var idn) && idn is Recharge.Core.Json.JsonString ids && ids.Value.Length > 0)
					id = ids.Value;
				else error = "the app did not return a map id";
			}
			catch (System.Exception e) { error = e.Message; }

			var m = MpNetworkManager.Instance;
			if (m == null) { _sharingMap = false; return; }
			m.RunOnMain(() =>
			{
				_sharingMap = false;
				if (id != null) { _pendingPrivateId = id; _pendingPrivateMapIndex = mapIndex; OnStartClicked(); }
				else _statusMessage = "Couldn't share map: " + (error ?? "unknown error");
			});
		});
	}

	private void OnStartClicked()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || !mgr.InLobby || !mgr.IsHost || _roundActive) return;
		if (_sharingMap) { _statusMessage = "Sharing map..."; return; }
		// Co-op waits for everyone to ready up; normal mode starts on demand.
		if (_mode == Mode.Coop && !AllReady(mgr)) { _statusMessage = "Waiting for everyone to be ready."; return; }
		// Ready check first (F8, "/set check on"): the round starts once everyone answers ready.
		if (_settings.ReadyCheck && !_readyCheckPassed && mgr.LastSnapshotPlayers.Count > 0) { OpenReadyCheck(mgr); return; }

		TryConsumePendingMapLoad();

		// The host's current position becomes the round's spawn: everyone lands
		// here on start, and late joiners spawn here too (the host's first spawn).
		if (_localMovement != null) { MpOrigin.ToWorld(_localMovement.transform.position, out _roundSpawnX, out _roundSpawnY); _hasRoundSpawn = true; }
		else _hasRoundSpawn = false;

		string mapHubId = null, mapName = null;
		if (_selectedMapIndex >= 0 && _selectedMapIndex < _hostableMaps.Count)
		{
			var map = _hostableMaps[_selectedMapIndex];
			mapName = map.Name;
			if (map.LocalOnly)
			{
				// A local map that isn't on the hub: upload it privately first, then re-enter with its id. The upload
				// is slow and off-thread, so bail out of this start and let the completion re-call OnStartClicked.
				if (_pendingPrivateId != null && _pendingPrivateMapIndex == _selectedMapIndex)
				{
					mapHubId = _pendingPrivateId;
					_pendingPrivateId = null;
					_pendingPrivateMapIndex = -1;
				}
				else
				{
					BeginShareLocalMap(_selectedMapIndex, map);
					return;
				}
			}
			else
			{
				mapHubId = map.HubId;
			}
		}
		var mapKind = _selectedMapIndex == -2 ? "base" : _selectedMapIndex == -3 ? "bside" : "current";

		var abilities = new JObject();
		foreach (var kv in _abilityEnabled) abilities[kv.Key] = kv.Value;

		var everyone = PickRoundPlayers(mgr);

		// Past any round this client already applied (as a joiner, or before a host change), or its own start
		// would be dropped as a repeat by OnGameMessage and the host would sit the round out.
		_sentRoundId = Mathf.Max(_sentRoundId, _lastAppliedRoundId) + 1;
		_roundResendAccumulator = 0f;
		_roundPlayerCount = everyone.Count;
		if (IsChaseMode)
			_roundSeekerId = everyone[Random.Range(0, everyone.Count)];
		_roundSeekSeconds = (float)_settings.RoundTime; // the host's round time (F4)
		_roundPlayers = everyone;
		Debug.Log($"[HostPanel] sending start: roundId={_sentRoundId} mode={_mode} everyone=[{string.Join(",", everyone)}] localId={mgr.LocalPlayerId}");
		var startMsg = new JObject
		{
			["k"] = "start",
			["mode"] = ModeWire(_mode),
			["mapHubId"] = mapHubId,
			["mapName"] = mapName,
			["mapKind"] = mapKind,
			["abilities"] = abilities,
			["saveName"] = _selectedSaveName,
			["roundId"] = _sentRoundId,
			["playerCount"] = _roundPlayerCount,
			["ranked"] = _rankedNext && RankedModeOf(_mode) != null,
			["players"] = new JArray(everyone),
			["set"] = SettingsWire(_settings),
		};
		if (IsChaseMode)
		{
			startMsg["seekerId"] = _roundSeekerId;
			startMsg["hideSeconds"] = _roundHideSeconds;
			startMsg["seekSeconds"] = _roundSeekSeconds;
		}
		if (_hasRoundSpawn) { startMsg["spawnX"] = _roundSpawnX; startMsg["spawnY"] = _roundSpawnY; }
		_readyCheckPassed = false;
		SendAndApply(mgr, startMsg);
	}

	// NetClient drops game messages echoed back from our own id, but this panel learns its own ready state and the
	// host's own round start from OnGameMessage. Without applying them here the local player stayed "Waiting" and a
	// co-op round could never start (#4). Both are idempotent: ready overwrites, start is de-duplicated by roundId.
	private void SendAndApply(MpNetworkManager mgr, JObject msg)
	{
		mgr.SendGameMessage(msg);
		OnGameMessage(mgr.LocalPlayerId, msg);
	}

	private void ResendCurrentRoundState()
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		var abilities = new JObject();
		foreach (var kv in _abilityEnabled) abilities[kv.Key] = kv.Value;
		var resend = new JObject
		{
			["k"] = "start",
			["mode"] = ModeWire(_mode),
			["mapHubId"] = _roundMapHubId,
			["mapName"] = null,
			["mapKind"] = _roundMapKind,
			["abilities"] = abilities,
			["saveName"] = _selectedSaveName,
			["roundId"] = _sentRoundId,
			["playerCount"] = _roundPlayerCount,
			["ranked"] = _roundRanked,
			["players"] = new JArray(_roundPlayers),
			["set"] = SettingsWire(_roundSettings),
		};
		if (IsChaseMode)
		{
			// Keep the same seeker and timings so a late joiner slots into the round already in progress.
			resend["seekerId"] = _roundSeekerId;
			resend["hideSeconds"] = _roundHideSeconds;
			resend["seekSeconds"] = _roundSeekSeconds;
		}
		// Late joiners get the host's first-spawn coordinate, unchanged.
		if (_hasRoundSpawn) { resend["spawnX"] = _roundSpawnX; resend["spawnY"] = _roundSpawnY; }
		mgr.SendGameMessage(resend);
	}

	// ---- spectator queue (D8) -----------------------------------------------------------------------------------
	// Modes with a fixed roster (their rules count the players from the start message) keep late joiners out of the
	// round in progress: they spectate and queue for the next one, in Recharge.Net's SpectatorQueue order. The cap
	// matters only for those modes; Normal, Co-op, Hide & Seek and Tag still let a late joiner straight in.
	private const int MaxRoundPlayers = 16;
	private readonly Recharge.Net.SpectatorQueue _spectators = new Recharge.Net.SpectatorQueue();
	private bool _spectating;

	private static bool UsesRoster(Mode m) => m == Mode.BattleRoyale || m == Mode.KingOfTheHill || m == Mode.Race || m == Mode.Infection;

	/// <summary>Host, every frame: queue whoever arrived during a roster round, drop whoever left.</summary>
	private void TrackSpectators(MpNetworkManager mgr)
	{
		if (!mgr.IsHost) return;
		var present = new HashSet<int>(mgr.LastSnapshotPlayers.Select(p => p.id));
		foreach (var id in _spectators.Order()) if (!present.Contains(id)) _spectators.Remove(id);
		if (_roundActive && UsesRoster(_mode) && _roundPlayers.Count > 0)
			foreach (var id in present) if (!_roundPlayers.Contains(id)) _spectators.Enqueue(id);
	}

	/// <summary>Host: the next round's players: the host, then the queue first, then the rest, up to the cap.</summary>
	private List<int> PickRoundPlayers(MpNetworkManager mgr)
	{
		var present = mgr.LastSnapshotPlayers.Select(p => p.id).ToList();
		var everyone = new List<int> { mgr.LocalPlayerId };
		if (!UsesRoster(_mode)) { everyone.InsertRange(0, present); _spectators.Take(int.MaxValue); return everyone; }
		var regulars = present.Where(id => !_spectators.Contains(id)).ToList();
		int room = MaxRoundPlayers - 1;
		var queued = _spectators.Take(Mathf.Min(room, _spectators.Count));
		everyone.AddRange(queued);
		room -= queued.Count;
		everyone.AddRange(regulars.Take(room));
		foreach (var id in regulars.Skip(room)) _spectators.Enqueue(id); // over the cap: they sit this one out
		return everyone;
	}

	// ---- lobby tools: map vote (D6) and team balance (D7) ---------------------------------------------------------
	// Chat commands, so they need no room in the panel: the host types /vote to open a vote between up to three maps
	// and everyone answers /vote 1..3; /teams posts a rating-balanced two-team split. Results show as chat lines.
	private const float VoteSeconds = 20f;
	private Recharge.Net.MapVote _vote;
	private List<int> _voteMapIndices;   // the map picker index of each option (-1 current, -2 base, -3 B-side, >= 0 hub maps)
	private float _voteEndsAt;
	private int _voteId;

	/// <summary>Called by the chat box for text starting with "/"; true when it was one of ours (then it isn't sent as chat).</summary>
	public bool TryChatCommand(string text)
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null || !mgr.InLobby) return false;
		var parts = text.Trim().Split(new[] { ' ' }, System.StringSplitOptions.RemoveEmptyEntries);
		if (parts.Length == 0) return false;
		switch (parts[0].ToLowerInvariant())
		{
			case "/vote":
				if (parts.Length > 1 && int.TryParse(parts[1], out var n)) { SendAndApply(mgr, new JObject { ["k"] = "mv_cast", ["n"] = n - 1, ["id"] = _voteId }); return true; }
				if (!mgr.IsHost) { mgr.ChatLines.Add("[DOTnet] Only the host can open a map vote. Vote with /vote 1, /vote 2 ..."); return true; }
				OpenVote(mgr);
				return true;
			case "/teams":
				if (!mgr.IsHost) { mgr.ChatLines.Add("[DOTnet] Only the host can split teams."); return true; }
				PostTeams(mgr);
				return true;
			case "/set":
				if (!mgr.IsHost) { mgr.ChatLines.Add("[DOTnet] Only the host can change the round settings."); return true; }
				if (parts.Length < 3) { mgr.ChatLines.Add("[Settings] /set time 3:00 · zone 1.5 · target 90 · laps 3 · check on"); return true; }
				var done = _settings.TrySet(parts[1], parts[2], out var err);
				mgr.ChatLines.Add(done != null ? "[Settings] " + done + (_roundActive ? " (from the next round)" : "") : "[Settings] " + MpNetworkManager.SanitizeForRichText(err));
				return true;
			case "/settings":
				mgr.ChatLines.Add("[Settings] " + (mgr.IsHost ? _settings : _roundSettings).Describe() + (mgr.IsHost ? "   - change with /set" : ""));
				return true;
			case "/readycheck":
			case "/rc":
				if (!mgr.IsHost) { mgr.ChatLines.Add("[DOTnet] Only the host can run a ready check."); return true; }
				if (_roundActive) { mgr.ChatLines.Add("[DOTnet] Ready check after the round."); return true; }
				if (mgr.LastSnapshotPlayers.Count == 0) { mgr.ChatLines.Add("[Ready] Nobody else is here."); return true; }
				OpenReadyCheck(mgr);
				return true;
			case "/timestamps":
			case "/ts":
				MpInGameChatHud.ToggleTimestamps();
				mgr.ChatLines.Add("[DOTnet] Chat timestamps " + (MpInGameChatHud.ShowTimestamps ? "on" : "off"));
				return true;
		}
		return false;
	}

	private void OpenVote(MpNetworkManager mgr)
	{
		if (_roundActive) { mgr.ChatLines.Add("[DOTnet] Vote after the round."); return; }
		var picks = new List<int>();
		if (_selectedMapIndex != -1) picks.Add(_selectedMapIndex);
		var hub = Enumerable.Range(0, _hostableMaps.Count).Where(i => !_hostableMaps[i].LocalOnly && i != _selectedMapIndex).ToList();
		var rng = new System.Random(_sentRoundId * 7919 + _voteId);
		while (picks.Count < 3 && hub.Count > 0) { int k = rng.Next(hub.Count); picks.Add(hub[k]); hub.RemoveAt(k); }
		foreach (var fallback in new[] { -2, -3 }) if (picks.Count < 3 && !picks.Contains(fallback)) picks.Add(fallback);
		var labels = picks.Select(MapLabel).ToList();
		SendAndApply(mgr, new JObject { ["k"] = "mv_open", ["id"] = _voteId + 1, ["options"] = new JArray(labels), ["seconds"] = VoteSeconds });
		_voteMapIndices = picks;
	}

	private string MapLabel(int index) => index >= 0 && index < _hostableMaps.Count ? _hostableMaps[index].Name : index == -2 ? "Base Game" : index == -3 ? "B-Side" : "Current Map";

	private void PostTeams(MpNetworkManager mgr)
	{
		var ratings = new Dictionary<int, int> { [mgr.LocalPlayerId] = RankedService.KnownRating(mgr.LocalPlayerId, mgr.LocalPlayerId) ?? Recharge.Net.RankMath.StartRating };
		foreach (var p in mgr.LastSnapshotPlayers) ratings[p.id] = RankedService.KnownRating(p.id, mgr.LocalPlayerId) ?? Recharge.Net.RankMath.StartRating;
		var teams = Recharge.Net.TeamBalancer.Split(ratings);
		var msg = new JObject { ["k"] = "teams", ["a"] = new JArray(teams[0]), ["b"] = new JArray(teams[1]), ["gap"] = Recharge.Net.TeamBalancer.Gap(ratings, teams) };
		SendAndApply(mgr, msg);
	}

	private void OnLobbyToolMessage(int from, string kind, JObject payload)
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		string Name(int id) => id == mgr.LocalPlayerId ? MpNetworkManager.SanitizeForRichText(MpNetworkManager.GetDisplayName())
			: MpNetworkManager.SanitizeForRichText(mgr.LastSnapshotPlayers.FirstOrDefault(p => p.id == id)?.name ?? ("Player " + id));
		switch (kind)
		{
			case "mv_open":
			{
				var options = (payload["options"] as JArray)?.Select(t => MpNetworkManager.SanitizeForRichText((string)t ?? "?")).Take(5).ToList();
				if (options == null || options.Count == 0) return;
				_voteId = payload["id"]?.Value<int>() ?? _voteId + 1;
				_vote = new Recharge.Net.MapVote(options);
				_voteEndsAt = Time.unscaledTime + Mathf.Clamp(payload["seconds"]?.Value<float>() ?? VoteSeconds, 5f, 60f);
				mgr.ChatLines.Add("[Vote] " + string.Join("   ", options.Select((o, i) => (i + 1) + ") " + o)) + "   - type /vote 1.." + options.Count);
				break;
			}
			case "mv_cast":
				if (_vote == null || (payload["id"]?.Value<int>() ?? -1) != _voteId) return;
				if (!_vote.Cast(from, payload["n"]?.Value<int>() ?? -1)) { if (from == mgr.LocalPlayerId) mgr.ChatLines.Add("[Vote] Pick 1.." + _vote.Options.Count); return; }
				if (from == mgr.LocalPlayerId) mgr.ChatLines.Add("[Vote] You voted " + _vote.Options[payload["n"].Value<int>()]);
				break;
			case "mv_result":
				_vote = null;
				mgr.ChatLines.Add("[Vote] " + MpNetworkManager.SanitizeForRichText((string)payload["map"] ?? "?") + " wins" + ((string)payload["tally"] is string t && t.Length > 0 ? " (" + MpNetworkManager.SanitizeForRichText(t) + ")" : ""));
				break;
			case "teams":
			{
				var a = (payload["a"] as JArray)?.Select(x => x.Value<int>()).ToList() ?? new List<int>();
				var b = (payload["b"] as JArray)?.Select(x => x.Value<int>()).ToList() ?? new List<int>();
				mgr.ChatLines.Add("[Teams] A: " + string.Join(", ", a.Select(Name)) + "   |   B: " + string.Join(", ", b.Select(Name))
					+ "   (rating gap " + (payload["gap"]?.Value<long>() ?? 0) + ")");
				break;
			}
		}
	}

	/// <summary>Host: closes the vote when its time is up, applies the winner to the map picker and tells everyone.</summary>
	private void TickVote(MpNetworkManager mgr)
	{
		if (_vote == null || !mgr.IsHost || Time.unscaledTime < _voteEndsAt) return;
		int w = _vote.Winner(_sentRoundId * 31 + _voteId);
		var tally = _vote.Tally();
		if (_voteMapIndices != null && w < _voteMapIndices.Count) _selectedMapIndex = _voteMapIndices[w];
		SendAndApply(mgr, new JObject { ["k"] = "mv_result", ["map"] = _vote.Options[w], ["tally"] = string.Join(" / ", tally) });
	}

	// ---- round settings (F4) -------------------------------------------------------------------------------------
	// The host's next-round settings, changed with /set in chat (the panel has no room), and the ones the current round
	// started with (from the start message, so a joiner and a resend agree).
	private readonly Recharge.Net.RoundSettings _settings = new Recharge.Net.RoundSettings();
	private Recharge.Net.RoundSettings _roundSettings = new Recharge.Net.RoundSettings();

	private static JObject SettingsWire(Recharge.Net.RoundSettings s) => new JObject
	{
		["time"] = s.RoundTime, ["zone"] = s.ZoneSpeed, ["target"] = s.KothTarget, ["laps"] = s.Laps,
	};

	private static Recharge.Net.RoundSettings SettingsFromWire(JObject o) => o == null ? new Recharge.Net.RoundSettings()
		: Recharge.Net.RoundSettings.From(o["time"]?.Value<double>() ?? double.NaN, o["zone"]?.Value<double>() ?? double.NaN,
			o["target"]?.Value<double>() ?? double.NaN, o["laps"]?.Value<int>() ?? 1);

	// ---- ready check (F8) ----------------------------------------------------------------------------------------
	// The host asks; everyone answers with Y (ready) or N (not ready) while the prompt shows. Every client keeps the
	// same Recharge.Net ReadyCheck from the answers; the host decides the outcome (rc_end) and starts the round on a pass.
	// Y / N by default (keys.txt, M8).
	public static string ReadyYesKey => MpKeys.Name("readyYes");
	public static string ReadyNoKey => MpKeys.Name("readyNo");
	private Recharge.Net.ReadyCheck _check;
	private int _checkSeq;
	private bool _readyCheckPassed;
	private GameObject _checkHud;
	private TextMeshProUGUI _checkText;

	private void OpenReadyCheck(MpNetworkManager mgr)
	{
		if (_check != null && _check.Result == Recharge.Net.ReadyCheck.State.Pending) { _statusMessage = "Ready check running..."; return; }
		var players = new List<int> { mgr.LocalPlayerId };
		players.AddRange(mgr.LastSnapshotPlayers.Select(p => p.id));
		_checkSeq = Mathf.Max(_checkSeq, _check?.Id ?? 0) + 1;
		SendAndApply(mgr, new JObject { ["k"] = "rc_open", ["id"] = _checkSeq, ["players"] = new JArray(players), ["seconds"] = Recharge.Net.ReadyCheck.DefaultSeconds });
		SendAndApply(mgr, new JObject { ["k"] = "rc_ans", ["id"] = _checkSeq, ["ok"] = true }); // the host asked: it is ready
		_statusMessage = "Ready check...";
	}

	private void OnReadyCheckMessage(int from, string kind, JObject payload)
	{
		var mgr = MpNetworkManager.Instance;
		if (mgr == null) return;
		int id = payload["id"]?.Value<int>() ?? -1;
		double now = Time.realtimeSinceStartupAsDouble;
		switch (kind)
		{
			case "rc_open":
			{
				var players = (payload["players"] as JArray)?.Select(t => t.Value<int>()).ToList();
				if (players == null || players.Count == 0 || (_check != null && _check.Id == id)) return;
				double seconds = Mathf.Clamp(payload["seconds"]?.Value<float>() ?? 15f, 5f, 60f);
				_check = new Recharge.Net.ReadyCheck(id, players, now, seconds);
				if (from != mgr.LocalPlayerId && players.Contains(mgr.LocalPlayerId))
					mgr.ChatLines.Add("[Ready] Ready check: press " + ReadyYesKey + " if you're ready, " + ReadyNoKey + " if not.");
				break;
			}
			case "rc_ans":
				if (_check != null && _check.Id == id) _check.Answer(from, payload["ok"]?.Value<bool>() == true);
				break;
			case "rc_end":
			{
				if (_check == null || _check.Id != id) return;
				var result = (string)payload["result"] ?? "";
				string Name(int pid) => MpHudKit.NameOf(pid, mgr.LocalPlayerId);
				var waiting = (payload["who"] as JArray)?.Select(t => Name(t.Value<int>())).ToList() ?? new List<string>();
				mgr.ChatLines.Add(result == "passed" ? "[Ready] Everyone's ready!"
					: result == "declined" ? "[Ready] Not ready: " + string.Join(", ", waiting)
					: "[Ready] No answer from " + string.Join(", ", waiting));
				CloseReadyCheck();
				break;
			}
		}
	}

	private void TickReadyCheck(MpNetworkManager mgr)
	{
		if (_check == null) { DrawReadyCheck(mgr); return; }
		double now = Time.realtimeSinceStartupAsDouble;
		var kb = Keyboard.current;
		bool mine = _check.Players.Contains(mgr.LocalPlayerId);
		if (mine && _check.Result == Recharge.Net.ReadyCheck.State.Pending && _check.AnswerOf(mgr.LocalPlayerId) == null && kb != null && !TypingInChat())
		{
			if (MpKeys.Pressed(kb, "readyYes")) SendAndApply(mgr, new JObject { ["k"] = "rc_ans", ["id"] = _check.Id, ["ok"] = true });
			else if (MpKeys.Pressed(kb, "readyNo")) SendAndApply(mgr, new JObject { ["k"] = "rc_ans", ["id"] = _check.Id, ["ok"] = false });
		}
		if (mgr.IsHost)
		{
			var present = new HashSet<int>(mgr.LastSnapshotPlayers.Select(p => p.id)) { mgr.LocalPlayerId };
			foreach (var pid in _check.Players.ToList()) if (!present.Contains(pid)) _check.Leave(pid);
			var state = _check.Tick(now);
			if (state != Recharge.Net.ReadyCheck.State.Pending)
			{
				var who = state == Recharge.Net.ReadyCheck.State.Declined ? _check.Declined : _check.Waiting;
				string result = state == Recharge.Net.ReadyCheck.State.Passed ? "passed" : state == Recharge.Net.ReadyCheck.State.Declined ? "declined" : "timeout";
				SendAndApply(mgr, new JObject { ["k"] = "rc_end", ["id"] = _check?.Id ?? -1, ["result"] = result, ["who"] = new JArray(who.ToList()) });
				if (state == Recharge.Net.ReadyCheck.State.Passed && !_roundActive)
				{
					_readyCheckPassed = true;
					OnStartClicked();
				}
				else _statusMessage = state == Recharge.Net.ReadyCheck.State.Declined ? "Someone isn't ready." : "Ready check timed out.";
			}
		}
		else if (now > _check.Deadline + 5) CloseReadyCheck(); // the host's verdict never came
		DrawReadyCheck(mgr);
	}

	private void CloseReadyCheck()
	{
		_check = null;
		if (_checkHud != null) Destroy(_checkHud);
		_checkHud = null;
		_checkText = null;
	}

	private void DrawReadyCheck(MpNetworkManager mgr)
	{
		if (_check == null) { if (_checkHud != null) CloseReadyCheck(); return; }
		if (_checkHud == null)
		{
			_checkHud = MpHudKit.Canvas("ReadyCheckHud", 470);
			MpHudKit.Box(_checkHud.transform, "Back", new Vector2(0.5f, 0.7f), Vector2.zero, new Vector2(640, 150), new Color(0.07f, 0.08f, 0.09f, 0.9f));
			_checkText = MpHudKit.Text(_checkHud.transform, "Text", new Vector2(0.5f, 0.7f), Vector2.zero, new Vector2(620, 140), 26, TextAlignmentOptions.Center);
		}
		double now = Time.realtimeSinceStartupAsDouble;
		var answer = _check.AnswerOf(mgr.LocalPlayerId);
		string prompt = !_check.Players.Contains(mgr.LocalPlayerId) ? ""
			: answer == true ? "<color=#5bf08f>You're ready</color>"
			: answer == false ? "<color=#ff6b6b>You're not ready</color>"
			: "Press <b>" + ReadyYesKey + "</b> ready   ·   <b>" + ReadyNoKey + "</b> not ready";
		_checkText.text = "<color=#ffd166>READY CHECK</color>  <size=70%>" + Mathf.CeilToInt((float)_check.SecondsLeft(now)) + "s</size>\n"
			+ prompt + "\n<size=70%><color=#ffffffaa>" + _check.ReadyCount + "/" + _check.Players.Count + " ready</color></size>";
	}

	private static bool TypingInChat()
	{
		var es = UnityEngine.EventSystems.EventSystem.current;
		var sel = es != null ? es.currentSelectedGameObject : null;
		return sel != null && sel.GetComponent<TMP_InputField>() != null;
	}

	// ---- what the Tab list (F3) and the spectator camera (F5) read ------------------------------------------------

	public bool RoundActive => _roundActive;
	public string ModeName => ModeLabel(_mode);

	/// <summary>Whether the local player is playing a competitive round right now (and so may not spectate).</summary>
	public bool LocalPlaying
	{
		get
		{
			var mgr = MpNetworkManager.Instance;
			if (!_roundActive || _spectating || mgr == null) return false;
			switch (_mode)
			{
				case Mode.BattleRoyale: return _br.Active && !_br.Over && _br.IsAlive(mgr.LocalPlayerId);
				case Mode.KingOfTheHill: return _koth.Active && !_koth.Over;
				case Mode.Race: return _race.Active && !_race.Over;
				case Mode.HideAndSeek:
				case Mode.Tag:
				case Mode.Infection: return _hideSeek.Active && !_hideSeek.IsOver;
				default: return false; // Normal and co-op: nothing to give away
			}
		}
	}

	/// <summary>The players still in play, for the spectator camera: everyone else present, less those knocked out.</summary>
	public List<int> LivePlayers(MpNetworkManager mgr)
	{
		var ids = mgr.LastSnapshotPlayers.Select(p => p.id).ToList();
		if (_roundActive && UsesRoster(_mode) && _roundPlayers.Count > 0) ids = ids.Where(_roundPlayers.Contains).ToList();
		if (_roundActive && _mode == Mode.BattleRoyale && _br.Active) ids = ids.Where(_br.IsAlive).ToList();
		return ids;
	}

	/// <summary>A player's row score for the Tab list in the current round.</summary>
	public void ScoreFor(int id, Recharge.Net.PlayerListRow row)
	{
		if (!_roundActive) return;
		if (_roundPlayers.Count > 0 && UsesRoster(_mode) && !_roundPlayers.Contains(id)) { row.Out = true; row.ScoreText = "spectating"; return; }
		switch (_mode)
		{
			case Mode.BattleRoyale when _br.Active:
			{
				int kills = _br.KillsOf(id);
				bool alive = _br.IsAlive(id);
				row.Out = !alive;
				row.Score = kills;
				row.ScoreText = kills + " elim" + (kills == 1 ? "" : "s") + (alive ? "" : " · out");
				break;
			}
			case Mode.KingOfTheHill when _koth.Active:
			{
				var s = _koth.ScoreOf(id) ?? 0;
				row.Score = s;
				row.ScoreText = s.ToString("0") + "/" + _koth.Target.ToString("0") + "s";
				break;
			}
			case Mode.Race when _race.Active:
			{
				var total = _race.TotalOf(id);
				int taken = _race.TakenBy(id);
				row.Score = taken * 100000.0 - (total ?? 0);
				row.ScoreText = total.HasValue ? Recharge.Net.RaceMath.Format(total.Value) : taken + "/" + _race.CheckpointCount + " cp";
				break;
			}
			case Mode.Infection when _hideSeek.Active:
			{
				bool inf = _hideSeek.IsSeeker(id);
				int caught = _hideSeek.CatchesOf(id);
				row.Score = (inf ? 0 : 1000) + caught;
				row.ScoreText = (inf ? "infected" : "survivor") + (caught > 0 ? " · " + caught + " caught" : "");
				break;
			}
			case Mode.Tag when _hideSeek.Active:
			{
				float it = _hideSeek.ItSeconds(id);
				row.Score = -it;
				row.ScoreText = (_hideSeek.IsSeeker(id) ? "IT · " : "") + Mathf.FloorToInt(it) + "s as it";
				break;
			}
			case Mode.HideAndSeek when _hideSeek.Active:
				row.ScoreText = _hideSeek.IsSeeker(id) ? "seeker" : "hider";
				break;
		}
	}

	private static string ModeWire(Mode mode) => mode switch
	{
		Mode.Coop => "coop", Mode.HideAndSeek => "hideseek", Mode.Tag => "tag", Mode.BattleRoyale => "br",
		Mode.Infection => "infection", Mode.KingOfTheHill => "koth", Mode.Race => "race", _ => "normal",
	};

	private static Mode ModeFromWire(string s) => s switch
	{
		"coop" => Mode.Coop, "hideseek" => Mode.HideAndSeek, "tag" => Mode.Tag, "br" => Mode.BattleRoyale,
		"infection" => Mode.Infection, "koth" => Mode.KingOfTheHill, "race" => Mode.Race, _ => Mode.Normal,
	};

}
