import { h } from '../dom.js';
import { call, describeError, type AppInfo } from '../bridge.js';
import { panel, type Section } from './ui.js';
import { button } from '../components/button.js';
import { gatherDiagnostics, openDiagnostics, startTour } from '../shellExtras.js';
import { openBugReport } from '../shellRound3.js';

export function aboutSection(): Section {
  const list = h('dl', { className: 'about-list' });
  const add = (label: string, value: string): void => {
    list.appendChild(h('dt', { text: label }));
    list.appendChild(h('dd', { text: value }));
  };
  const node = panel({ title: 'About', icon: 'info' }, list);
  add('App', '…');
  void call<AppInfo>('app.info').then(
    (info) => {
      list.replaceChildren();
      add('App', info.name || 'Recharge');
      add('Version', info.version || 'unknown');
      add('.NET', info.dotnet || 'unknown');
      add('Web engine', info.engine || 'unknown');
    },
    (error) => {
      list.replaceChildren();
      add('App', 'unavailable (' + describeError(error) + ')');
    }
  );
  node.appendChild(h('div', { className: 'about-actions' },
    button('Diagnostics report', { kind: 'secondary', icon: 'info', onClick: () => { void openDiagnostics(); } }),
    button('Report a bug', { kind: 'secondary', icon: 'info', onClick: () => { void openBugReport(gatherDiagnostics); } }),
    button('Show the tour', { kind: 'ghost', icon: 'sparkles', onClick: () => startTour() })));
  node.appendChild(h('p', { className: 'credits', text: 'Recharge by Flipped and contributors. Thanks to everyone who makes maps, mods and skins.' }));
  return { node };
}
