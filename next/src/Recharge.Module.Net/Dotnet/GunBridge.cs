using System;
using System.Reflection;
using UnityEngine;

/// <summary>
/// Reads the Gun mod (recharge.gun, RechargeGun.dll) from outside, for Battle Royale. The mod has no public API, so this
/// reaches its fields by name and fails soft: every member is looked up once, and a missing one (a different Gun build)
/// just turns the feature off with a log line. Nothing here changes how the gun fires; it only watches the shot count,
/// the aim and the gun name, and can unlock the gun for the round (restored afterwards).
/// </summary>
internal static class GunBridge
{
	private const BindingFlags Any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;

	private static bool _resolved;
	private static FieldInfo _instance, _gun, _shots;
	private static PropertyInfo _aim, _pivot, _muzzleDist, _def, _visible;
	private static FieldInfo _defName;
	private static MethodInfo _isUnlocked, _setUnlocked, _onUnlocked;
	private static bool? _unlockedBefore;

	public static bool Available { get { Resolve(); return _instance != null && _gun != null && _shots != null && _aim != null; } }

	private static void Resolve()
	{
		if (_resolved) return;
		_resolved = true;
		try
		{
			Type mod = null, controller = null, def = null;
			foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
			{
				if (asm.GetName().Name != "RechargeGun") continue;
				mod = asm.GetType("GunMod");
				controller = asm.GetType("GunController");
				def = asm.GetType("GunDef");
			}
			if (mod == null || controller == null) { Debug.Log("[BattleRoyale] the Gun mod isn't loaded"); return; }
			_instance = mod.GetField("Instance", Any);
			_gun = mod.GetField("Gun", Any);
			_isUnlocked = mod.GetMethod("IsUnlocked", Any, null, Type.EmptyTypes, null);
			_setUnlocked = mod.GetMethod("SetUnlocked", Any, null, new[] { typeof(bool) }, null);
			_shots = controller.GetField("Shots", Any);
			_aim = controller.GetProperty("Aim", Any);
			_pivot = controller.GetProperty("PivotPoint", Any);
			_muzzleDist = controller.GetProperty("MuzzleDist", Any);
			_def = controller.GetProperty("Def", Any);
			_visible = controller.GetProperty("Visible", Any);
			_onUnlocked = controller.GetMethod("OnUnlocked", Any, null, Type.EmptyTypes, null);
			_defName = def?.GetField("Name", Any);
			if (_shots == null || _aim == null) Debug.LogWarning("[BattleRoyale] this Gun build has no Shots/Aim; Battle Royale is off");
		}
		catch (Exception e) { Debug.LogWarning("[BattleRoyale] couldn't read the Gun mod: " + e.Message); }
	}

	private static object Mod => Available ? _instance.GetValue(null) : null;
	private static object Controller { get { var m = Mod; return m != null ? _gun.GetValue(m) : null; } }

	/// <summary>How many shots the local gun has fired since the game started (it only ever goes up).</summary>
	public static int Shots { get { try { var c = Controller; return c != null ? (int)_shots.GetValue(c) : 0; } catch { return 0; } } }

	public static bool Visible { get { try { var c = Controller; return c != null && _visible != null && (bool)_visible.GetValue(c); } catch { return false; } } }

	public static string GunName
	{
		get
		{
			try { var c = Controller; var d = c != null ? _def?.GetValue(c) : null; return d != null ? (string)_defName?.GetValue(d) ?? "Pistol" : "Pistol"; }
			catch { return "Pistol"; }
		}
	}

	/// <summary>The muzzle and aim of the local gun in scene space; false when there is no gun.</summary>
	public static bool TryMuzzle(out Vector2 origin, out Vector2 dir)
	{
		origin = dir = Vector2.zero;
		try
		{
			var c = Controller;
			if (c == null) return false;
			dir = (Vector2)_aim.GetValue(c);
			if (dir.sqrMagnitude < 1e-6f) return false;
			dir.Normalize();
			var pivot = _pivot != null ? (Vector2)_pivot.GetValue(c) : Vector2.zero;
			float dist = _muzzleDist != null ? (float)_muzzleDist.GetValue(c) : 0f;
			origin = pivot + dir * dist;
			return true;
		}
		catch { return false; }
	}

	/// <summary>Everyone gets the gun for the round; <see cref="RestoreUnlock"/> puts the purchase record back.</summary>
	public static void UnlockForRound()
	{
		try
		{
			var m = Mod;
			if (m == null || _setUnlocked == null) return;
			if (_unlockedBefore == null && _isUnlocked != null) _unlockedBefore = (bool)_isUnlocked.Invoke(m, null);
			_setUnlocked.Invoke(m, new object[] { true });
			var c = Controller;
			if (c != null) _onUnlocked?.Invoke(c, null);
		}
		catch (Exception e) { Debug.LogWarning("[BattleRoyale] couldn't hand out the gun: " + e.Message); }
	}

	public static void RestoreUnlock()
	{
		try
		{
			var m = Mod;
			if (m != null && _setUnlocked != null && _unlockedBefore == false) _setUnlocked.Invoke(m, new object[] { false });
		}
		catch (Exception e) { Debug.LogWarning("[BattleRoyale] couldn't restore the gun unlock: " + e.Message); }
		_unlockedBefore = null;
	}

	/// <summary>Damage per hit and range per gun (the Gun mod has no damage: bullets only push and break blocks).</summary>
	public static void Stats(string gun, out int damage, out float range, out int pellets, out float spreadDeg)
	{
		pellets = 1; spreadDeg = 0f;
		switch (gun)
		{
			case "Blaster": damage = 12; range = 26f; break;
			case "Shotgun": damage = 9; range = 12f; pellets = 5; spreadDeg = 18f; break;
			case "Ray gun": damage = 28; range = 40f; break;
			case "Rocket launcher": damage = 45; range = 30f; break;
			default: damage = 18; range = 24f; break; // Pistol
		}
	}
}
