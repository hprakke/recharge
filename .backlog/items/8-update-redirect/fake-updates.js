(async () => {
  const fake = { game: 'C:/fake', mods: [{ id: 'Tas.Studio', displayName: 'Tas Studio', version: '0.10.0', enabled: true, folder: 'Tas.Studio', hubId: '85a9fa4a-8b2d-4cda-92b3-bb274495a167', revision: 1 }],
    maps: [{ folder: 'CortexPistis', name: 'CortexPistis.exe v0.2', hubId: 'a47342d1-5a10-4253-9d95-d1545215ef93', revision: 0, uid: null }],
    skins: [{ folder: 'Stickman', name: 'Stickman', hubId: '071717e6-800b-4b38-84d8-c8d2fd3cd80e', revision: 0 }],
    backgrounds: [{ folder: 'wyI', name: 'wyI background', hubId: '2797cac8-9553-43ec-b9a6-8666becc576a', revision: 0 }], playlists: [] };
  const r = window.recharge; if (!r.__fake) { const orig = r.call.bind(r);
    r.call = (cmd, args) => cmd === 'library.installed' ? Promise.resolve(JSON.parse(JSON.stringify(fake)))
      : cmd === 'library.update' || cmd === 'library.install' || cmd === 'library.remove' ? Promise.reject(new Error('blocked in test: ' + cmd)) : orig(cmd, args);
    r.__fake = true; }
  const h = await import('./lib/hub.js'); h.clearCache(); await h.loadInstalled(true);
  location.hash = '#/settings'; await new Promise((s) => setTimeout(s, 300)); location.hash = '#/home';
  await new Promise((s) => setTimeout(s, 2500));
  return [...document.querySelectorAll('.updates-strip a')].map((a) => a.textContent + ' -> ' + a.getAttribute('href')).join('\n');
})()
