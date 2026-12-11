import { h } from '../dom.js';
import { describeError } from '../bridge.js';
import { button } from '../components/button.js';
import { toast } from '../components/toast.js';
import { isSidebarCollapsed, setSidebarCollapsed, onSidebarChange } from '../shell.js';
import { getSettings, saveSettings } from './api.js';
import { applyTheme, isEventOn, isChristmasOn, onThemeChange, type ThemeChoice } from './theme.js';
import { navAnimEnabled, setNavAnim } from './navAnim.js';
import { glyphNavEnabled, setGlyphNav } from './glyphNav.js';
import { panel, row, setSwitch, switchControl, type Section } from './ui.js';
import { backgroundSection } from './appearanceBackground.js';
import { selectControl } from '../components/select.js';
import { ACCENTS, SCALES, START_PAGES, DEFAULT_DISPLAY, applyDisplay, displayPrefs, saveDisplay, type FontChoice, type StartPage } from './display.js';
import { APPEARANCE_KEYS, makeBackup, readBackup } from './prefsTools.js';
import { applyNavAnim } from './navAnim.js';
import { applyGlyphNav } from './glyphNav.js';
import { setSounds, soundsEnabled } from '../shellExtras.js';

export function appearanceSection(): Section {
  const toggle = switchControl('Collapse the sidebar', isSidebarCollapsed(), (next) => setSidebarCollapsed(next));
  const off = onSidebarChange((collapsed) => {
    setSwitch(toggle, collapsed);
    void saveSettings({ sidebarCollapsed: collapsed }).catch(() => undefined);
  });

  const navAnim = switchControl('Animated menu navigation', navAnimEnabled(), (next) => { setNavAnim(next); setSwitch(navAnim, next); });
  const glyphNav = switchControl('Icons-only navigation', glyphNavEnabled(), (next) => { setGlyphNav(next); setSwitch(glyphNav, next); });

  const choice = h('div', { className: 'theme-choice' });
  const auto = button('Automatic', { kind: 'secondary', title: 'Follows Recharge events: Halloween while the Halloween event runs', onClick: () => void pickTheme('auto') });
  const classic = button('Classic', { kind: 'secondary', onClick: () => void pickTheme('classic') });
  const halloween = button('Halloween', { kind: 'secondary', onClick: () => void pickTheme('halloween') });
  const christmas = button('Christmas', { kind: 'secondary', onClick: () => void pickTheme('christmas') });
  choice.append(auto, classic, halloween);
  if (isChristmasOn()) choice.append(christmas);
  const eventNote = h('span', { className: 'dim' });
  let picked = 'auto';
  function paintTheme(theme: string): void {
    picked = theme;
    // The Christmas button only appears while the Christmas event runs; it shows/hides as the event flips.
    if (isChristmasOn() && !christmas.isConnected) choice.append(christmas);
    else if (!isChristmasOn() && christmas.isConnected) christmas.remove();
    auto.setAttribute('aria-pressed', theme === 'auto' ? 'true' : 'false');
    classic.setAttribute('aria-pressed', theme === 'classic' ? 'true' : 'false');
    halloween.setAttribute('aria-pressed', theme === 'halloween' ? 'true' : 'false');
    christmas.setAttribute('aria-pressed', theme === 'christmas' ? 'true' : 'false');
    let note = '';
    if (isChristmasOn()) note = picked === 'classic' ? 'The Christmas event is on; you picked Classic.' : 'The Christmas event is on. 🎄';
    else if (isEventOn()) note = picked === 'classic' ? 'The Halloween event is on; you picked Classic.' : 'The Halloween event is on.';
    eventNote.textContent = note;
  }
  const offTheme = onThemeChange(() => paintTheme(picked));
  async function pickTheme(theme: ThemeChoice): Promise<void> {
    applyTheme(theme);
    paintTheme(theme);
    try {
      await saveSettings({ theme });
    } catch (e) {
      toast(describeError(e), 'error');
    }
  }
  void getSettings().then((s) => paintTheme(s.theme), () => paintTheme('auto'));

  // Accent, scale, contrast, font and start page (settings/display.ts), kept on this device.
  const prefs = displayPrefs();
  const accents = h('div', { className: 'accent-choice', attrs: { role: 'radiogroup', 'aria-label': 'Accent colour' } });
  const paintAccents = (value: string): void => {
    for (const swatch of Array.from(accents.children) as HTMLElement[]) swatch.setAttribute('aria-checked', swatch.dataset.value === value ? 'true' : 'false');
  };
  for (const accent of ACCENTS) {
    const swatch = h('button', { className: 'accent-swatch', title: accent.label, attrs: { type: 'button', role: 'radio', 'aria-label': accent.label }, dataset: { value: accent.value } });
    swatch.style.setProperty('--swatch', accent.color);
    swatch.addEventListener('click', () => { saveDisplay({ accent: accent.value }); paintAccents(accent.value); });
    accents.appendChild(swatch);
  }
  paintAccents(prefs.accent);
  const scale = selectControl(SCALES.map((v) => ({ value: String(v), label: v + ' %' })), { label: 'Scale', value: String(prefs.scale), onChange: (v) => { saveDisplay({ scale: Number(v) }); } });
  const contrast = switchControl('High contrast', prefs.contrast, (next) => { saveDisplay({ contrast: next }); setSwitch(contrast, next); });
  const font = selectControl([{ value: 'pixel', label: 'Pixel (VT323)' }, { value: 'system', label: 'System' }], { label: 'Font', value: prefs.font, onChange: (v) => { saveDisplay({ font: v as FontChoice }); } });
  const start = selectControl(START_PAGES.map((p) => ({ value: p.value, label: p.label })), { label: 'Start page', value: prefs.start, onChange: (v) => { saveDisplay({ start: v as StartPage }); } });

  const sounds = switchControl('UI sounds', soundsEnabled(), (next) => { setSounds(next); setSwitch(sounds, next); });
  const compactNav = switchControl('Compact sidebar', prefs.compactNav, (next) => { saveDisplay({ compactNav: next }); setSwitch(compactNav, next); });

  // Backup (G5): every Recharge preference kept on this device, never credentials.
  const exportPrefs = button('Export', { kind: 'secondary', icon: 'download', onClick: () => {
    const entries: Array<[string, string]> = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) entries.push([k, localStorage.getItem(k) || '']); } } catch { /* storage off */ }
    const backup = makeBackup(entries);
    const link = h('a', { attrs: { href: 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backup, null, 2)), download: 'recharge-preferences.json' } });
    document.body.appendChild(link); link.click(); link.remove();
    toast(Object.keys(backup.values).length + ' preferences exported', 'success');
  } });
  const picker = h('input', { attrs: { type: 'file', accept: '.json,application/json' }, hidden: true }) as HTMLInputElement;
  picker.addEventListener('change', () => {
    const file = picker.files && picker.files[0];
    if (!file) return;
    void file.text().then((text) => {
      const result = readBackup(text);
      if ('error' in result) { toast(result.error, 'error'); return; }
      try { for (const [k, v] of result.entries) localStorage.setItem(k, v); } catch { toast('Preferences could not be saved.', 'error'); return; }
      toast(result.entries.length + ' preferences imported; reloading', 'success');
      window.setTimeout(() => window.location.reload(), 900);
    });
    picker.value = '';
  });
  const importPrefs = button('Import', { kind: 'secondary', icon: 'folder', onClick: () => picker.click() });
  // Reset (G6): the appearance choices on this device go back to their defaults.
  const reset = button('Reset appearance', { kind: 'ghost', icon: 'refresh', onClick: () => {
    try { for (const k of APPEARANCE_KEYS) localStorage.removeItem(k); } catch { /* storage off */ }
    applyDisplay(DEFAULT_DISPLAY); applyNavAnim(); applyGlyphNav(); setSidebarCollapsed(false);
    void pickTheme('auto');
    toast('Appearance reset', 'success');
    window.setTimeout(() => window.location.reload(), 600);
  } });

  const background = backgroundSection();
  const node = h('div', { className: 'appearance-stack' });
  node.append(
    panel(
      { title: 'Appearance', icon: 'image' },
      row('Collapse sidebar', 'Show only icons in the sidebar. It also collapses by itself in narrow windows.', toggle),
      row('Animated navigation', 'Pages slide in from the direction you move through the sidebar; tabs and panels fade. Respects your system’s reduced-motion setting.', navAnim),
      row('Icons-only navigation', 'Menus, tabs and buttons with an icon show only the icon; hover for the name. For players who don’t read English.', glyphNav),
      row('Theme', 'Automatic follows Recharge events, like Halloween.', h('div', { className: 'settings-row-wrap' }, eventNote, choice)),
      row('Accent colour', 'Buttons, highlights and links. Event themes keep their own colours while they run.', accents),
      row('Interface scale', 'Makes everything bigger or smaller.', scale),
      row('High contrast', 'Brighter secondary text and stronger outlines.', contrast),
      row('Font', 'The pixel font, or your system font for easier reading.', font),
      row('Start page', 'The page Recharge opens on.', start),
      row('Compact sidebar', 'Smaller, tighter sidebar entries.', compactNav),
      row('UI sounds', 'Tiny clicks when you press buttons and tabs.', sounds),
      row('Back up preferences', 'Save your Recharge preferences to a file, or load them on another computer. Never includes your login.', h('div', { className: 'settings-row-wrap' }, exportPrefs, importPrefs, picker)),
      row('Reset appearance', 'Theme, accent, scale, font and navigation back to their defaults.', reset)
    ),
    ...background.nodes
  );
  node.style.display = 'flex';
  node.style.flexDirection = 'column';
  node.style.gap = '16px';
  return {
    node,
    dispose: () => {
      off();
      offTheme();
      background.dispose();
    },
  };
}
