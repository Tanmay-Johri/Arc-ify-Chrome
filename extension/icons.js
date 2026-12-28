// The icons a space can have, drawn on a 20 by 20 grid. Shapes marked `f` get a
// see-through fill behind their outline. No chrome.* calls here.

const f = d => `<path class="f" d="${d}"/>`, p = d => `<path d="${d}"/>`;
const ring = (x, y, r, c = '') => `<circle${c && ` class="${c}"`} cx="${x}" cy="${y}" r="${r}"/>`;

/** name: [label, drawing, words in a space's name that suggest it] */
export const ICONS = {
  briefcase: ['Briefcase', f('M4.500 6.500h11A1.500 1.500 0 0 1 17 8v6.500a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 14.500V8a1.500 1.500 0 0 1 1.500-1.500z') + p('M7.500 6.500V5.200A1.200 1.200 0 0 1 8.700 4h2.600a1.200 1.200 0 0 1 1.200 1.200v1.300M3 10.800h14'), 'work office job business client'],
  house: ['House', f('M3.500 9.300L10 3.800l6.500 5.500v5.700a1.200 1.200 0 0 1-1.200 1.200H4.700A1.200 1.200 0 0 1 3.500 15z') + p('M8.200 16v-4h3.600v4'), 'home personal family life'],
  palette: ['Palette', f('M10 3.500a6.600 6.600 0 1 0 0 13.200c1.300 0 1.700-.9 1.300-1.900-.5-1.300.2-2.300 1.500-2.300h1.700c1.400 0 2.200-1 2.200-2.500C16.700 6.300 13.700 3.500 10 3.500z') + p('M6.700 10.300h.01M8.300 7h.01M12 6.800h.01'), 'creative design art draw make'],
  cube: ['Cube', f('M10 3.200l6 3.300v7L10 16.800l-6-3.300v-7z') + p('M4 6.500l6 3.400 6-3.400M10 9.900v6.900'), '3d print maker model cad product'],
  code: ['Code', f('M4.500 4h11A1.500 1.500 0 0 1 17 5.500v9a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 14.500v-9A1.500 1.500 0 0 1 4.500 4z') + p('M8 7.700L5.800 10 8 12.300M12 7.700l2.200 2.300-2.200 2.300'), 'code dev engineering github software tech'],
  book: ['Book', f('M10 5.800C8.500 4.600 6.300 4.200 3.500 4.300v10.400c2.800-.1 5 .3 6.500 1.500 1.500-1.200 3.700-1.600 6.500-1.500V4.300c-2.800-.1-5 .3-6.500 1.500z') + p('M10 5.800v10.400'), 'read reading book learn notes'],
  cap: ['Study', f('M10 4.500l7.500 3.700L10 12 2.500 8.200z') + p('M5.500 9.900v3.600c1.200 1.200 2.700 1.800 4.500 1.800s3.300-.6 4.500-1.800V9.900M17.500 8.200v4'), 'study school college course exam class'],
  bulb: ['Idea', f('M10 3.200a4.900 4.900 0 0 0-2.900 8.900c.6.500.9 1.100.9 1.700h4c0-.6.3-1.200.9-1.700A4.900 4.900 0 0 0 10 3.200z') + p('M8.300 16.500h3.400'), 'idea ideas brainstorm think'],
  search: ['Research', ring(9, 9, 5.2, 'f') + p('M13 13l3.700 3.700'), 'research search explore'],
  chart: ['Chart', f('M4 11h2.600v5H4zM8.700 7.500h2.600V16H8.700zM13.400 4H16v12h-2.600z'), 'data metrics analytics dashboard growth report'],
  coin: ['Money', ring(10, 10, 6.6, 'f') + p('M12.200 7.700c-.5-.7-1.300-1-2.200-1-1.300 0-2.200.7-2.200 1.700 0 2.200 4.500 1 4.500 3.200 0 1-1 1.700-2.300 1.700-1 0-1.900-.4-2.400-1.100M10 5.500v1.200M10 13.300v1.200'), 'money finance bank invest tax budget'],
  cart: ['Shopping', f('M5 6.500h11.500l-1.300 6H6.300z') + p('M2.800 4h1.700l1.800 8.500') + ring(7.5, 15.5, 1) + ring(13.8, 15.5, 1), 'shop shopping buy store'],
  plane: ['Travel', f('M17 3.300L3 8.800l4.900 2.300zM17 3.300l-5.600 13.200-3.500-5.400z'), 'travel trip trips flight holiday vacation'],
  globe: ['Globe', ring(10, 10, 6.6, 'f') + p('M3.400 10h13.200M10 3.400c2 1.900 2.900 4.100 2.900 6.600S12 14.700 10 16.600C8 14.700 7.100 12.500 7.100 10S8 5.300 10 3.400z'), 'web world news browse'],
  film: ['Video', f('M4.500 4.500h11A1.500 1.500 0 0 1 17 6v8a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 14V6a1.500 1.500 0 0 1 1.500-1.500z') + p('M8.500 7.600v4.800l4-2.400z'), 'video youtube movie movies watch entertainment'],
  music: ['Music', p('M7.700 14V5.300l8-1.600v8.600') + ring(5.8, 14, 2, 'f') + ring(13.8, 12.3, 2, 'f'), 'music audio spotify songs'],
  game: ['Games', f('M6.300 6h7.400a3.800 3.800 0 0 1 3.700 3.100l.6 3.300a2 2 0 0 1-3.500 1.600L13 12.300H7L5.500 14A2 2 0 0 1 2 12.400l.6-3.300A3.800 3.800 0 0 1 6.300 6z') + p('M7 8.200v2M6 9.200h2M13 9.200h.01'), 'game games gaming play'],
  camera: ['Photos', f('M4.500 6.300h2l1.200-1.800h4.600l1.200 1.800h2A1.500 1.500 0 0 1 17 7.800V14a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 14V7.800a1.500 1.500 0 0 1 1.500-1.500z') + ring(10, 10.7, 2.5), 'photo photos camera'],
  heart: ['Heart', f('M10 16.200C5.300 12.900 3.200 10.500 3.200 7.900a3.600 3.600 0 0 1 6.800-1.700 3.600 3.600 0 0 1 6.800 1.700c0 2.600-2.100 5-6.800 8.300z'), 'love favourite favorites wedding'],
  star: ['Star', f('M10 3.200l2.100 4.300 4.700.7-3.400 3.300.8 4.700-4.200-2.200-4.200 2.200.8-4.700L3.200 8.200l4.700-.7z'), 'star best important'],
  bolt: ['Bolt', f('M11.200 2.800L4.500 11.300h4.700l-.9 5.900 6.900-8.600h-4.800z'), 'fast energy focus sprint'],
  rocket: ['Rocket', f('M10 2.800c2.400 1.700 3.600 4 3.600 6.700 0 1.300-.3 2.600-.8 3.900H7.200c-.5-1.300-.8-2.600-.8-3.900 0-2.700 1.200-5 3.600-6.700z') + ring(10, 8.3, 1.3) + p('M6.500 10.500l-2.300 2.300v2.700l2.700-1.500M13.500 10.500l2.300 2.300v2.700l-2.700-1.500M10 15.500v1.700'), 'launch startup project side'],
  chat: ['Chat', f('M4.800 4h10.400A1.800 1.800 0 0 1 17 5.800v6a1.800 1.800 0 0 1-1.800 1.800H9.800L6.300 16.500v-2.900H4.800A1.800 1.800 0 0 1 3 11.800v-6A1.800 1.800 0 0 1 4.800 4z') + p('M6.500 7.500h7M6.500 10.200h4.500'), 'chat social friends people'],
  mail: ['Mail', f('M4.500 4.500h11A1.500 1.500 0 0 1 17 6v8a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 14V6a1.500 1.500 0 0 1 1.500-1.500z') + p('M3.500 6l6.500 5 6.500-5'), 'mail email inbox'],
  calendar: ['Calendar', f('M4.700 5h10.600a1.200 1.200 0 0 1 1.200 1.200v9a1.200 1.200 0 0 1-1.200 1.200H4.700a1.200 1.200 0 0 1-1.200-1.200v-9A1.200 1.200 0 0 1 4.700 5z') + p('M3.500 8.700h13M7 3.300v3M13 3.300v3'), 'calendar plan planning today'],
  check: ['Tasks', f('M5 3.500h10A1.500 1.500 0 0 1 16.500 5v10a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 15V5A1.500 1.500 0 0 1 5 3.500z') + p('M6.800 10.200l2.200 2.200 4.300-4.700'), 'todo tasks admin errands'],
  wrench: ['Tools', f('M16.300 6.300a4 4 0 0 1-5.400 4.500l-4.700 4.900a1.700 1.700 0 0 1-2.400-2.400l4.900-4.700a4 4 0 0 1 4.500-5.400L10.900 5.500l.4 2.700 2.700.4z'), 'tools fix repair hardware diy'],
  leaf: ['Leaf', f('M16.500 3.500c.6 6.500-2 11-7.200 11-3 0-4.900-1.900-4.900-4.600 0-4.400 4.700-6.300 12.100-6.400z') + p('M3.500 16.700c1.700-4 4.400-6.700 8.300-8.200'), 'garden nature plants green'],
  cup: ['Coffee', f('M4 7.500h9.500v4.700a3.300 3.300 0 0 1-3.300 3.300H7.300A3.300 3.300 0 0 1 4 12.200z') + p('M13.500 8.800h1.200a2 2 0 0 1 0 4h-1.400M7 3.300v1.700M10.300 3.300v1.700'), 'coffee break relax casual'],
  fork: ['Food', p('M6 3.500v4a2 2 0 0 0 4 0v-4M8 3.500v13') + f('M14 3.500c-1.500.8-2.200 2.700-2.200 5.500H14z') + p('M14 9v7.500'), 'food recipes recipe cooking kitchen'],
  dumbbell: ['Fitness', f('M4.500 6.500h2v7h-2zM13.500 6.500h2v7h-2z') + p('M6.500 10h7M2.800 8.500v3M17.200 8.500v3'), 'fitness gym health sport workout'],
  flask: ['Lab', f('M7.200 11h5.600l2.500 4a1 1 0 0 1-.9 1.500H5.600a1 1 0 0 1-.9-1.500z') + p('M8.300 3.500v5.200L4.700 15M11.700 3.500v5.200l3.600 6.300M7.300 3.500h5.400'), 'lab test testing experiment science'],
  sun: ['Sun', ring(10, 10, 3.4, 'f') + p('M10 2.800v1.400M10 15.800v1.400M2.800 10h1.400M15.800 10h1.400M4.900 4.900l1 1M14.100 14.100l1 1M4.900 15.100l1-1M14.100 5.900l1-1'), 'summer day'],
  moon: ['Moon', f('M15.800 11.800A6.500 6.500 0 0 1 8.200 4.200a6.500 6.500 0 1 0 7.600 7.600z'), 'night evening sleep'],
  cloud: ['Cloud', f('M6.300 15a3.500 3.500 0 0 1-.4-7 4.500 4.500 0 0 1 8.600 1.200A2.900 2.900 0 0 1 14.200 15z'), 'cloud misc other'],
  flame: ['Flame', f('M10 2.800c.4 2.600 4.700 4.500 4.700 8.700A4.700 4.700 0 0 1 10 16.700a4.700 4.700 0 0 1-4.700-4.900c0-1.700.8-3 1.900-4 .2 1.200.7 1.900 1.500 2.200-.3-2.800-.2-5.200 1.300-7.200z'), 'hot urgent'],
  gift: ['Gift', f('M4.200 9.500h11.600v5.700a1.300 1.300 0 0 1-1.300 1.300h-9a1.300 1.300 0 0 1-1.300-1.300z') + p('M3.200 6.500h13.600v3H3.200zM10 6.500v10M10 6.500C8.500 6.500 6.500 6 6.500 4.500S9.300 3.200 10 6.500c.7-3.300 3.500-3.500 3.500-2S11.500 6.500 10 6.500z'), 'gift gifts birthday christmas'],
  paw: ['Pets', f('M10 9.800c2 0 4 2.200 4 4.200 0 1.300-.9 2-2 2-.8 0-1.300-.4-2-.4s-1.200.4-2 .4c-1.100 0-2-.7-2-2 0-2 2-4.200 4-4.200z') + ring(4.7, 9.3, 1.3, 'f') + ring(8, 5.6, 1.4, 'f') + ring(12, 5.6, 1.4, 'f') + ring(15.3, 9.3, 1.3, 'f'), 'pet pets dog cat'],
  flag: ['Flag', f('M5 4c3-1.500 6 1.500 10.500 0v7.500C11 13 8 10 5 11.500z') + p('M5 3v14'), 'goal goals'],
  key: ['Private', ring(7, 12.8, 3.4, 'f') + p('M9.500 10.300l6.300-6.300M13.300 6.500l2 2'), 'private secret accounts passwords'],
  person: ['Person', ring(10, 7, 3.2, 'f') + f('M3.900 16.300c.5-3 2.900-4.600 6.100-4.600s5.600 1.600 6.100 4.600z'), 'me self'],
  spark: ['Spark', f('M9 3.500l1.500 4.300 4.300 1.500-4.300 1.500L9 15.100l-1.500-4.300-4.300-1.500 4.300-1.500z') + p('M15.300 13v3.500M13.500 14.800H17'), 'ai magic new claude gemini'],
};
/** Tabs in no space. Not offered for others. */
export const TABS_ICON = f('M4.700 6.700h8.100a1.200 1.200 0 0 1 1.200 1.200v7.400a1.200 1.200 0 0 1-1.200 1.200H4.700a1.200 1.200 0 0 1-1.200-1.200V7.900a1.200 1.200 0 0 1 1.200-1.200z') + p('M6.500 4h8.600a1.400 1.400 0 0 1 1.400 1.400v8');

/** An icon that suits a name, or one picked from the name so it stays the same. */
export function guessIcon(name = '') {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const all = Object.keys(ICONS);
  const hit = words.length && all.find(k => ICONS[k][2].split(' ').some(w => words.includes(w)));
  if (hit) return hit;
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return all[h % all.length];
}
export const iconOf = s => (s.id === 'home' ? 'tabs' : Object.hasOwn(ICONS, s.icon || '') ? s.icon : guessIcon(s.name));
