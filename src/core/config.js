// Every gameplay number lives here, so tuning never means hunting through logic.
// Units: metres, seconds, metres/second. Track coordinates: s = along the path, x = lateral (+ right), y = up.

export const CFG = {
  // --- road -----------------------------------------------------------------------------------------
  laneW: 1.8, // distance between lane centres
  pathHalf: 3.5, // half width of the walkable surface (three lanes + shoulders)
  junctionHalf: 3.5, // half size of the square where two roads meet
  junctionClear: 16, // the road is straight and level this far either side of a junction centre
  segN: [170, 330], // length range of a northward stretch (junction centre to junction centre)
  segSide: [95, 190], // length range of an east/west stretch
  firstSeg: 300, // the opening stretch: long, gentle, teaches the moves
  forkChance: 0.32, // chance a northward stretch ends in a fork (both ways open)
  forkCooldown: 900, // metres of route after a fork before another fork may be planned
  lookahead: 1300, // the planner keeps this much road decided ahead of the runner
  keepBehind: 420, // segments entirely further behind than this are forgotten
  wiggleAmp: [0, 3.2], // lateral meander amplitude of a stretch (0 on village / bridge-heavy zones)
  wiggleWave: [110, 190], // meander wavelength
  hillAmp: [0, 4.5], // gentle rise and fall along a stretch
  maxGrade: 0.075,

  // --- runner ----------------------------------------------------------------------------------------
  speedStart: 8.6,
  speedMax: 17.2,
  speedK: 2600, // metres for the speed to cover ~63% of the way from start to max
  laneTime: 0.16, // seconds to move one lane
  jumpTime: 0.62, // seconds in the air
  jumpHeight: 1.3, // apex height of the feet
  slideTime: 0.74,
  slideCancelJump: true, // a jump may cancel a slide (and a slide input in the air dives down)
  stumbleSlow: 0.72, // speed factor right after a stumble, recovering over stumbleRecover
  stumbleRecover: 1.3,
  hatReturn: 8.0, // the swallow brings the hat back after this long
  graceAfterHit: 0.9, // no second hit is counted this soon after the first
  turnBefore: 12, // a turn input is accepted this far before the junction centre (scaled up at speed)
  turnBeforeTime: 0.78, // ...or this many seconds before it, whichever is larger
  turnAfter: 2.4, // ...and this far past the centre (the far kerb is at junctionHalf)
  inputBuffer: 0.24, // jump/slide pressed this long before it is possible still happens
  turnBuffer: 0.42, // a turn pressed this long before the window opens still happens

  // body
  halfW: 0.3,
  halfD: 0.28,
  standH: 1.72,
  slideH: 0.86,

  // --- light and lanterns -------------------------------------------------------------------------
  lanternGap: [180, 240], // metres between roadside lanterns
  lanternCost: 8, // light spent to light one
  carryMax: 40, // the little lantern at his hip holds at most this much
  hourStart: 15.0, // a run starts mid-afternoon...
  hourPerLantern: 0.5, // ...and each lit lantern pushes the sky half an hour later
  moteValue: 1,

  // --- obstacles ------------------------------------------------------------------------------------
  // reaction time (seconds between consecutive obstacle rows) eases from easy to hard with distance
  reactionEasy: 1.55,
  reactionHard: 0.78,
  reactionK: 3200,
  clearAfterJunction: 26, // no obstacles this close after a junction centre
  clearBeforeJunction: 30, // ...or before the next one
  openingCalm: 110, // the first metres of a run are empty

  // --- power-ups ------------------------------------------------------------------------------------
  powerGap: [420, 760],
  glideTime: 6.0, // dandelion
  glideHeight: 3.4,
  magnetTime: 10.0, // fireflies
  magnetReach: 6.5,
  shieldTime: 30.0, // paper lantern (or until it absorbs one hit)
  windTime: 5.0, // tailwind
  windSpeed: 1.55,
  powerGrace: 1.2, // invulnerable this long after glide / wind end

  // --- sim ------------------------------------------------------------------------------------------
  step: 1 / 60,
  maxSteps: 6, // per rendered frame; beyond this the game slows rather than spirals
};

/** Speed at route distance d (before stumble / wind multipliers). */
export function speedAt(d) {
  return CFG.speedStart + (CFG.speedMax - CFG.speedStart) * (1 - Math.exp(-Math.max(0, d) / CFG.speedK));
}

/** Seconds of warning between obstacle rows at route distance d. */
export function reactionAt(d) {
  return CFG.reactionHard + (CFG.reactionEasy - CFG.reactionHard) * Math.exp(-Math.max(0, d) / CFG.reactionK);
}

/** Jump physics derived from airtime and apex. */
export const JUMP = (() => {
  const t = CFG.jumpTime;
  const g = (8 * CFG.jumpHeight) / (t * t);
  return { g, v0: (g * t) / 2 };
})();
