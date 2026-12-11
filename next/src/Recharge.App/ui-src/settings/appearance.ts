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
import { ACCENTS, SCALES, START_PAGES, displayPrefs, saveDisplay, type FontChoice, type StartPage } from './display.js';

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
      row('Start page', 'The page Recharge opens on.', start)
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
