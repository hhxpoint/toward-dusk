// The places a road passes through. Gameplay facts only (what blocks the road, how it bends);
// the renderer keys its scenery off `id`. Zones change at junctions: turning a corner turns into a new place.

export const ZONES = {
  meadow: {
    id: 'meadow',
    name: '草甸',
    en: 'Meadow',
    lines: ['风从草尖上走过', '云的影子在山坡上散步', '野花开到了路边'],
    linesEn: ['The wind walks on the grass tips', 'Cloud shadows stroll the hillside', 'Wildflowers come right up to the road'],
    surface: 'dirt',
    wiggle: 1,
    hills: 1,
    weights: { jump: 3, slide: 2, block: 3, gap: 1 },
    gapStyle: 'ditch',
  },
  orchard: {
    id: 'orchard',
    name: '果园',
    en: 'Orchard',
    lines: ['果子在枝头慢慢变甜', '树和树之间，是一样长的路'],
    linesEn: ['Fruit sweetens slowly on the bough', 'Between the trees, the same long road'],
    surface: 'dirt',
    wiggle: 0.35,
    hills: 0.6,
    weights: { jump: 3, slide: 3, block: 3, gap: 0 },
    gapStyle: 'none',
  },
  brook: {
    id: 'brook',
    name: '溪谷',
    en: 'Brook',
    lines: ['水声近了', '溪水替你记得来时的路'],
    linesEn: ['The sound of water draws near', 'The brook remembers the way you came'],
    surface: 'dirt',
    wiggle: 0.8,
    hills: 0.7,
    weights: { jump: 2, slide: 2, block: 2, gap: 4 },
    gapStyle: 'brook',
  },
  village: {
    id: 'village',
    name: '村落',
    en: 'Village',
    lines: ['谁家晾的衣裳在风里招手', '屋顶上有猫，烟囱里有晚饭'],
    linesEn: ['Someone’s washing waves in the wind', 'A cat on the roof, supper in the chimney'],
    surface: 'cobble',
    wiggle: 0.15,
    hills: 0.3,
    weights: { jump: 3, slide: 4, block: 4, gap: 0 },
    gapStyle: 'none',
  },
  woods: {
    id: 'woods',
    name: '林间',
    en: 'Woods',
    lines: ['光从叶子的缝里漏下来', '林子里的风，走得很轻'],
    linesEn: ['Light leaks between the leaves', 'In the woods the wind walks softly'],
    surface: 'leaf',
    wiggle: 1,
    hills: 0.8,
    weights: { jump: 4, slide: 4, block: 3, gap: 0 },
    gapStyle: 'none',
  },
  wheat: {
    id: 'wheat',
    name: '麦田',
    en: 'Wheatfield',
    lines: ['麦浪一直涌到天边', '风车慢慢地转，像在数时间'],
    linesEn: ['Waves of wheat roll to the sky', 'The windmill turns slowly, counting time'],
    surface: 'dirt',
    wiggle: 0.6,
    hills: 0.9,
    weights: { jump: 4, slide: 2, block: 3, gap: 0 },
    gapStyle: 'none',
  },
  lake: {
    id: 'lake',
    name: '湖畔',
    en: 'Lakeside',
    lines: ['湖把天空借去照了照', '木栈道上，脚步声很好听'],
    linesEn: ['The lake borrows the sky for a look', 'Footsteps sound lovely on the boardwalk'],
    surface: 'planks',
    wiggle: 0,
    hills: 0,
    weights: { jump: 3, slide: 2, block: 2, gap: 3 },
    gapStyle: 'planks',
  },
  ridge: {
    id: 'ridge',
    name: '山脊',
    en: 'Ridge',
    lines: ['站高一点，看得见来时的路', '远山把云托在肩上'],
    linesEn: ['A little higher, and you can see the way you came', 'Far mountains carry clouds on their shoulders'],
    surface: 'stone',
    wiggle: 0.7,
    hills: 1.2,
    weights: { jump: 3, slide: 1, block: 4, gap: 1 },
    gapStyle: 'ditch',
  },
};

export const ZONE_IDS = Object.keys(ZONES);

// How likely each place follows another. Rows need not sum to anything; the current zone is never repeated.
const NEXT = {
  meadow: { orchard: 3, brook: 3, village: 2, woods: 2, wheat: 3, lake: 1, ridge: 2 },
  orchard: { meadow: 3, village: 3, wheat: 2, brook: 2, woods: 1, lake: 1, ridge: 1 },
  brook: { meadow: 3, woods: 3, lake: 3, village: 2, orchard: 1, ridge: 1, wheat: 1 },
  village: { meadow: 3, orchard: 3, wheat: 3, brook: 2, lake: 2, woods: 1, ridge: 1 },
  woods: { brook: 3, meadow: 3, ridge: 3, lake: 2, village: 1, orchard: 1, wheat: 1 },
  wheat: { meadow: 3, village: 3, orchard: 2, ridge: 2, brook: 1, woods: 1, lake: 1 },
  lake: { brook: 3, meadow: 3, village: 2, woods: 2, ridge: 1, orchard: 1, wheat: 1 },
  ridge: { meadow: 3, woods: 3, lake: 2, wheat: 2, brook: 1, village: 1, orchard: 1 },
};

/** Pick the zone after `cur`, avoiding `avoid` (e.g. the other arm of a fork) when possible. */
export function nextZone(rng, cur, avoid = null) {
  const row = NEXT[cur] || NEXT.meadow;
  const items = [];
  for (const id of ZONE_IDS) {
    if (id === cur || id === avoid) continue;
    const w = row[id] || 0.5;
    items.push([id, w]);
  }
  return rng.weighted(items);
}
