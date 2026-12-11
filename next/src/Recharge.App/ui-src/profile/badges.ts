/** Profile badges and the profile share link. DOM-free. */
import { profileRoute } from '../community/format.js';

export interface BadgeSource { admin: boolean; moderator: boolean; uploads: Array<{ kind: string }> }
export interface Badge { id: 'admin' | 'moderator' | 'mapmaker'; label: string; title: string }

/** Role badges from the hub profile: Admin (or Moderator), and Map maker with the number of published maps. */
export function profileBadges(p: BadgeSource): Badge[] {
  const out: Badge[] = [];
  if (p.admin) out.push({ id: 'admin', label: 'Admin', title: 'Runs the Recharge hub' });
  else if (p.moderator) out.push({ id: 'moderator', label: 'Moderator', title: 'Keeps the community tidy' });
  const maps = p.uploads.filter((u) => u.kind === 'map' || u.kind === 'maps').length;
  const what = maps === 1 ? ' map' : ' maps';
  if (maps > 0) out.push({ id: 'mapmaker', label: 'Map maker · ' + maps + what, title: 'Has published ' + maps + what + ' on the hub' });
  return out;
}

/** The link to share for a profile: the app's own address for it (opens the player page inside Recharge). */
export function profileLink(username: string): string {
  return profileRoute(username);
}
