import { Platform } from '../entities/Platform'

// Hand-made arena layouts. x/y/w are fractions of WORLD_W / WORLD_H; y is the ledge top
// (0 = ceiling, 1 = floor). `edge` marks a wall-flush perch where turrets spawn. New arenas go in
// ARENAS; validateArena warns in dev about unreachable ledges.
export type LedgeSpec = {
	x: number // left edge, fraction of world width (0..1)
	y: number // top, fraction of world height (0 = ceiling, 1 = floor)
	w: number // width, fraction of world width
	h?: number // height fraction → makes this a tall VERTICAL WALL (wall-jump surface) instead of a ledge
	edge?: 'left' | 'right' // wall-flush turret perch; omit for a regular interior ledge
}
export type Arena = { name: string; ledges: LedgeSpec[] }

// Jump reach in world px (BASE_JUMP=8, GRAVITY=0.33, STEP_DELTA≈1.389): a single jump clears ~135px,
// the always-available double jump ~250px. Steps are authored ≤ single-jump apart for comfort; the
// dev guard uses the generous double-jump envelope so it only flags genuinely stranded ledges.
const REACH_V = 250 // vertical rise a double jump can clear
const REACH_H = 300 // horizontal gap coverable with a running jump

// --- The starter set. Index 0 is the gentle intro, forced for wave 1. ---

// Shallow & symmetric: two low side ledges and a centre step, plus mid wall perches. Teaches the
// climb without demanding it — the fight can still be won entirely on the floor.
const INTRO: Arena = {
	name: 'intro',
	ledges: [
		{ x: 0, y: 0.56, w: 0.058, edge: 'left' },
		{ x: 0.942, y: 0.56, w: 0.058, edge: 'right' },
		{ x: 0.24, y: 0.84, w: 0.12 },
		{ x: 0.64, y: 0.84, w: 0.12 },
		{ x: 0.44, y: 0.68, w: 0.12 }
	]
}

// A climbable tower hugging the left wall (serpentine steps up to ~0.35H) with the right half left
// open for kiting. Rewards going high; the open side keeps a ground game.
const TOUR: Arena = {
	name: 'tour',
	ledges: [
		{ x: 0.942, y: 0.5, w: 0.058, edge: 'right' },
		{ x: 0, y: 0.68, w: 0.058, edge: 'left' },
		{ x: 0.14, y: 0.83, w: 0.1 },
		{ x: 0.26, y: 0.71, w: 0.09 },
		{ x: 0.14, y: 0.59, w: 0.09 },
		{ x: 0.27, y: 0.47, w: 0.08 },
		{ x: 0.15, y: 0.35, w: 0.08 }
	]
}

// Scattered islands at varied heights (not a staircase): a real 2D field with a high central refuge
// and asymmetric wall perches. Movement reads in both axes.
const ILOTS: Arena = {
	name: 'ilots',
	ledges: [
		{ x: 0, y: 0.62, w: 0.058, edge: 'left' },
		{ x: 0.942, y: 0.42, w: 0.058, edge: 'right' },
		{ x: 0.18, y: 0.82, w: 0.11 },
		{ x: 0.36, y: 0.7, w: 0.09 },
		{ x: 0.62, y: 0.81, w: 0.1 },
		{ x: 0.51, y: 0.55, w: 0.1 },
		{ x: 0.75, y: 0.63, w: 0.09 }
	]
}

// A high bridge split by a centre gap (a hop across, or a choke to hold), with approach steps on
// both sides. The gap is the interesting bit: a place to funnel or to leap.
const PONT: Arena = {
	name: 'pont',
	ledges: [
		{ x: 0, y: 0.5, w: 0.058, edge: 'left' },
		{ x: 0.942, y: 0.5, w: 0.058, edge: 'right' },
		{ x: 0.12, y: 0.83, w: 0.1 },
		{ x: 0.26, y: 0.67, w: 0.1 },
		{ x: 0.28, y: 0.52, w: 0.18 },
		{ x: 0.54, y: 0.52, w: 0.18 },
		{ x: 0.64, y: 0.67, w: 0.1 },
		{ x: 0.78, y: 0.83, w: 0.1 }
	]
}

// A wall-jump shaft: two facing vertical walls (left) you zig-zag up with wall jumps, plus a winding
// staircase (right) that reaches the same top-left landing — so the arena is climbable WITHOUT the
// wall-jump relic (stairs), and the shaft is a fast express lane WITH it.
const PUITS: Arena = {
	name: 'puits',
	ledges: [
		{ x: 0, y: 0.6, w: 0.058, edge: 'left' },
		{ x: 0.942, y: 0.5, w: 0.058, edge: 'right' },
		{ x: 0.14, y: 0.34, w: 0.02, h: 0.5 }, // left wall of the shaft
		{ x: 0.24, y: 0.34, w: 0.02, h: 0.5 }, // right wall of the shaft (gap ≈ 192px to kick across)
		{ x: 0.12, y: 0.3, w: 0.16 }, // top-of-shaft landing (reached by the shaft OR the stairs)
		{ x: 0.55, y: 0.84, w: 0.12 }, // staircase (normal route), winding up-left to the landing
		{ x: 0.7, y: 0.68, w: 0.11 },
		{ x: 0.52, y: 0.54, w: 0.11 },
		{ x: 0.3, y: 0.4, w: 0.13 }
	]
}

export const ARENAS: Arena[] = [INTRO, TOUR, ILOTS, PONT, PUITS]

// Instantiate an arena into live world-space Platforms. `mirror` flips it horizontally (edges swap
// sides too) so one authored layout yields two presentations.
export function instantiateArena(
	arena: Arena,
	W: number,
	H: number,
	thick: number,
	mirror = false
): Platform[] {
	return arena.ledges.map((l) => {
		const left = mirror ? (1 - l.x - l.w) * W : l.x * W
		const p = new Platform(l.w * W, l.h ? l.h * H : thick, l.y * H, left)
		p.visible = true
		if (l.h) p.wall = true // a tall spec is a vertical wall, not a ledge
		if (l.edge) p.edge = mirror ? (l.edge === 'left' ? 'right' : 'left') : l.edge
		return p
	})
}

// Shuffle-bag arena picker: draws every arena once (in random order) before any repeats, so the
// same layout never appears two waves running while the whole set still rotates. Each draw also
// rolls a random horizontal mirror. next() refills when the bag empties.
export function makeArenaBag() {
	let bag: number[] = []
	let last = -1
	const refill = () => {
		bag = ARENAS.map((_, i) => i)
		for (let i = bag.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1))
			;[bag[i], bag[j]] = [bag[j], bag[i]]
		}
		// The new bag must not open with the arena the old one ended on.
		if (bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]]
	}
	return {
		next(): { arena: Arena; mirror: boolean } {
			if (!bag.length) refill()
			last = bag.pop() as number
			return { arena: ARENAS[last], mirror: Math.random() < 0.5 }
		}
	}
}

// Dev-only reachability guard: warn if any interior ledge floats beyond jump reach of every support
// below it (another ledge or the floor). Catches authoring slips before they strand the player.
// Wall-flush edge perches are enemy spawn points, not required to be player-reachable, so skipped.
export function validateArena(platforms: Platform[], W: number, H: number) {
	// Walls need a wall jump to stand on, so they aren't counted as base standing supports.
	const supports = [...platforms.filter((p) => !p.wall), { left: 0, width: W, top: H }]
	for (const p of platforms) {
		if (p.edge || p.wall) continue
		const reachable = supports.some((s) => {
			if (s === p) return false
			const rise = s.top - p.top // support must sit below the ledge…
			if (rise <= 0 || rise > REACH_V) return false // …within a jump's rise
			const gap = Math.max(0, p.left - (s.left + s.width), s.left - (p.left + p.width))
			return gap <= REACH_H
		})
		if (!reachable)
			console.warn(
				`[arena] ledge at x=${Math.round(p.left)} y=${Math.round(p.top)} may be unreachable ` +
					`(no support within ${REACH_V}px up / ${REACH_H}px across)`
			)
	}
}
