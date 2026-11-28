import type { EnemyKind } from '../content/enemyTypes'
import { generatedArtOn, Grid, hsl, makeRng, pick, rasterize, type Hsl, type Rng } from './pixelArt'

// Enemies drawn in code instead of sprite sheets. Each kind has a builder that draws one frame
// from a seed and a pose; a few seeded variants per kind are built on first use and cached.

export const ART_VARIANTS = 8
const OUTLINE = '#1b1024'
const FLASH = '#ffffff'
const DARK: Hsl = [250, 25, 12]
const STEEL: Hsl = [215, 10, 72]
const WHITE: Hsl = [45, 30, 94]
// Empty cells around the body box for things that stick out (horns, wings, snout, mohawk).
const SIDE = 3
const TOP = 3

export interface ArtGrids {
	frames: Grid[]
	idle: number[] // frame sequence while standing
	walk: number[] // frame sequence while moving
	bodyH: number // body height in cells: the hitbox height maps onto it
	footRow: number // grid row just under the feet, placed on the hitbox bottom
	squishy: boolean // squash, stretch and lean while moving
}

export interface EnemyArt extends Omit<ArtGrids, 'frames'> {
	frames: HTMLCanvasElement[]
	flash: HTMLCanvasElement[] // white silhouettes for the hit flash
}

// What drawEnemyArt reads from an enemy.
export interface ArtSubject {
	width: number
	height: number
	direction: string
	velocity: { x: number }
	animPhase: number
	squash: number
}

const bodyGrid = (bw: number, bh: number) => new Grid(bw + 2 * SIDE, bh + TOP + 1)

// --- Shared palette: muted, two tones per material (lit front, shaded back) ---

type Material = [light: Hsl, dark: Hsl]

const SKINS: Material[] = [
	[
		[27, 65, 72],
		[18, 50, 56]
	],
	[
		[25, 45, 56],
		[18, 40, 42]
	],
	[
		[20, 35, 40],
		[15, 35, 29]
	]
]
const CLOTHES: Material[] = [
	[
		[6, 45, 44],
		[355, 40, 31]
	], // brick red
	[
		[228, 30, 36],
		[235, 30, 24]
	], // navy
	[
		[208, 40, 50],
		[212, 40, 37]
	], // denim
	[
		[42, 60, 52],
		[32, 55, 39]
	], // mustard
	[
		[78, 25, 40],
		[84, 25, 29]
	], // olive
	[
		[22, 40, 38],
		[18, 40, 27]
	], // brown
	[
		[175, 40, 40],
		[180, 40, 28]
	], // teal
	[
		[240, 12, 26],
		[240, 14, 17]
	] // black
]
const GLOWS: Hsl[] = [
	[320, 90, 62],
	[0, 85, 58],
	[175, 85, 58],
	[55, 95, 60]
]

const BONE: Hsl = [40, 35, 82]

// --- Creatures: one hand-shaped template per kind, coloured per variant ---
// Templates face right and are as wide as the grid (body + SIDE margin each side); their last
// row is the feet. Lowercase letters are usually the shaded tone of their uppercase pair.

type Colors = Record<string, string | undefined>

const tones = ([light, dark]: Material, up: string, low: string): Colors => ({
	[up]: hsl(light),
	[low]: hsl(dark)
})

function templateGrids(
	bw: number,
	bh: number,
	frames: string[][],
	colors: Colors,
	anim: { idle: number[]; walk: number[]; squishy?: boolean; outline?: boolean }
): ArtGrids {
	return {
		frames: frames.map((rows) => {
			const g = bodyGrid(bw, bh)
			g.paint(rows, colors, TOP + bh - 1)
			if (anim.outline !== false) g.outline(OUTLINE)
			return g
		}),
		idle: anim.idle,
		walk: anim.walk,
		bodyH: bh,
		footRow: TOP + bh,
		squishy: anim.squishy ?? false
	}
}

// Shooter: a hooded cultist or a goblin, holding a gun out front.
const CULTIST = [
	'......hhH.......',
	'.....hhHHH......',
	'....hhHHHHH.....',
	'....hHHHHHHH....',
	'...hhHkkkkHH....',
	'...hhkkekeHH....',
	'...hhHkkkkHH....',
	'...hhHHHHHH.....',
	'...rRRRRRRRR....',
	'..rrRRRRRRRsGGg.',
	'..rrRRRRRRRgG...',
	'..rrRRRRRRR.....',
	'..rrRRbbRRR.....',
	'..rrRRRRRRRR....'
]
const CULTIST_FEET = [
	['.rrrRRRRRRRRR...', '....ff...ff.....'],
	['..rrRRRRRRRRR...', '...ff......ff...'],
	['.rrrRRRRRRRR....', '.....ff.ff......']
]
const GOBLIN = [
	'......ccc.......',
	'.....cCCCc......',
	'....sSSSSSS.....',
	'..ssSSSSSSSS....',
	'...sSSSwkSSS....',
	'....sSSSSSSSS...',
	'....sSSkkkS.....',
	'.....sSSSS......',
	'....tTTTTTTsGGg.',
	'...ttTTTTTTgG...',
	'...ttTTTTTT.....',
	'...ttbbbbbb.....'
]
const GOBLIN_LEGS = [
	['....ppp.PPP.....', '....ppp.PPP.....', '...fff..FFF.....'],
	['...ppp...PPP....', '..ppp.....PPP...', '..fff.....FFF...'],
	['.....pppPPP.....', '.....pppPPP.....', '....fffFFF......']
]
const GOBLIN_SKINS: Material[] = [
	[
		[95, 40, 48],
		[100, 40, 34]
	],
	[
		[75, 35, 46],
		[80, 35, 32]
	],
	[
		[150, 25, 45],
		[155, 25, 32]
	]
]

function shooterGrids(r: Rng): ArtGrids {
	const gun = { G: hsl(STEEL, -32), g: hsl(STEEL, -14) }
	if (r() < 0.5) {
		const colors = {
			...tones(pick(r, CLOTHES), 'H', 'h'),
			...tones(pick(r, CLOTHES), 'R', 'r'),
			...gun,
			k: hsl(DARK),
			e: hsl(pick(r, GLOWS)),
			s: hsl(pick(r, SKINS)[0]),
			b: hsl(pick(r, GLOWS), -15),
			f: hsl(DARK, 6)
		}
		return templateGrids(
			10,
			16,
			CULTIST_FEET.map((feet) => [...CULTIST, ...feet]),
			colors,
			{
				idle: [0],
				walk: [1, 2]
			}
		)
	}
	const skin = pick(r, GOBLIN_SKINS)
	const pants = pick(r, CLOTHES)
	const colors = {
		...tones(skin, 'S', 's'),
		...tones(pick(r, CLOTHES), 'C', 'c'),
		...tones(pick(r, CLOTHES), 'T', 't'),
		...gun,
		P: hsl(pants[0]),
		p: hsl(pants[1]),
		w: hsl(WHITE),
		k: hsl(DARK),
		b: hsl(DARK, 8),
		f: hsl(DARK, 4),
		F: hsl(DARK, 10)
	}
	return templateGrids(
		10,
		16,
		GOBLIN_LEGS.map((legs) => [...GOBLIN, ...legs]),
		colors,
		{
			idle: [0],
			walk: [1, 2]
		}
	)
}

// Charger: a boar, low and wide, tusks first.
const BOAR = [
	'......mmm.....h...',
	'....bbBBBBBm.hH...',
	'..tbbBBBBBBBBHHH..',
	'...bbBBBBBBBBHHeH.',
	'...bbBBBBBBBBHHHwn',
	'...bbbBBBBBBbHHHwn',
	'....bbbbbbbbb.hh..'
]
const BOAR_LEGS = [
	['....LL.LL..LL.LL..', '....ff.ff..ff.ff..'],
	['...LL..LL...LL.LL.', '..ff....ff...ff.ff'],
	['.....LLLL.LLLL....', '.....ffff.ffff....']
]
const HIDES: Material[] = [
	[
		[22, 40, 40],
		[18, 40, 28]
	],
	[
		[220, 8, 46],
		[225, 10, 33]
	],
	[
		[250, 15, 27],
		[255, 15, 18]
	],
	[
		[10, 40, 38],
		[5, 40, 26]
	]
]

function chargerGrids(r: Rng): ArtGrids {
	const hide = pick(r, HIDES)
	const colors = {
		...tones(hide, 'B', 'b'),
		H: hsl(hide[0], 6),
		h: hsl(hide[1]),
		m: hsl(hide[1], -8),
		t: hsl(hide[1]),
		L: hsl(hide[1], -4),
		f: hsl(DARK, 6),
		e: hsl(pick(r, [GLOWS[1], GLOWS[3]])),
		w: hsl(BONE),
		n: hsl(r() < 0.5 ? [350, 35, 58] : hide[0], 10)
	}
	return templateGrids(
		12,
		8,
		BOAR_LEGS.map((legs) => [...BOAR, ...legs]),
		colors,
		{
			idle: [0],
			walk: [1, 2]
		}
	)
}

// Flyer: fire spirits, traced from Julien's reference sheet. Tones D R O Y L go dark to bright.
// The flicker is generated: flame tips grow and shrink, the core shimmers, sparks rise.
const FIRE_SHAPES = [
	[
		'...Y..........',
		'...O..........',
		'...ORRO.......',
		'....OOO.L.....',
		'.....ROOO.....',
		'...R.ROOOD....',
		'R.DOOOOOORD..O',
		'R.DOYYYYYOROOO',
		'OODOYYYYYYRRY.',
		'.OORYLLYYOOR..',
		'.DROOOYLYOOD..',
		'..LDROOOOOR...',
		'....DROOOD....',
		'..D..DDDD.....',
		'..ROR.........',
		'...YO.........',
		'....O.........'
	],
	[
		'.......D.......',
		'......RR.......',
		'......OR.......',
		'...R.LOO.RL....',
		'...DLLOOROR....',
		'..LRLROYROR....',
		'..LOROYYORLO...',
		'...DOOYYYOR....',
		'....DYYYLOD.D..',
		'....DOLLYOD.R..',
		'DRD..DOYR...OD.',
		'DOD..ORDDD..ROD',
		'DOR..ROYORD.DRO',
		'DROORRYYYDRROOR',
		'ROOR.DRYDD.OYOD',
		'OYO...DRD...YYO',
		'YYY...DR....YYY',
		'OYY..LRO....YYO',
		'..D..ROOR..LD..',
		'.....OOOOR.....',
		'.....OOOYR.....',
		'.....LOYO......',
		'......OY.......',
		'.......YL......',
		'........Y......',
		'........Y......'
	],
	[
		'.......RR.........',
		'.......OOO........',
		'........OORD......',
		'...RO.DROYOOR.O...',
		'.L.RORROOYOOO.R...',
		'.Y..ROOOOYYOO.L...',
		'O...DOYYYYYYOOO...',
		'RY.DDOYYYYYYYRD...',
		'.LRORDOYYYYYOD....',
		'...RODLRDODYRD..R.',
		'....RDDLDDLLDD..OR',
		'..L..ORDDDRDR..ROR',
		'.RRD.ROOOOR...DYR.',
		'.RYD..RYOO....DR..',
		'..OYD..OYOOO..R...',
		'..DDD...OYYO.OYO..',
		'........OYYO..O...',
		'.........YY.......',
		'.........Y........',
		'........YY........',
		'.......YY.........'
	],
	[
		'.....R..L....',
		'.....O.O.....',
		'.....OOOR....',
		'.....DOYOR..R',
		'...D.ROYODROO',
		'...ORYYYOOO..',
		'...OOYYYYORD.',
		'...ROLYYLYOR.',
		'....DYYLYOD..',
		'.DR..RYYOD...',
		'DR...DROR....',
		'RO..DOYYYO.RR',
		'DOYDOROYOROOR',
		'.DOOYDOOOROOR',
		'..YDOOOOYORO.',
		'....OYOOYYO..',
		'....LYYYYYYY.',
		'.....OYYYYYO.',
		'.....ROYYYYO.',
		'........YYY..',
		'........YYO..',
		'.......YYO...',
		'......YY.....',
		'......Y......',
		'......Y......',
		'.......Y.....'
	],
	[
		'......YRR............',
		'........OOORO........',
		'......ROOYYOOD.......',
		'.YRYOOOORRDYLL.......',
		'.OOORDDDDDDDD...D....',
		'.OORDDDRRRRRRDDDRD...',
		'ROODDDROOOOORDROOL...',
		'RROYYYYYYOOOOYORD....',
		'.DDROYYYYYYYYYRDRD...',
		'...DDRROOYYYLORDRD...',
		'...DOOOYYYYYYYOOR..DD',
		'....OYYYYYYYYODDD..DR',
		'....DDOYYYORDDRD..DRO',
		'.....DOYYYYYYOD..RYYD',
		'......DOOYYYOD...YOD.',
		'......RDDRRRR....D...',
		'......ROROOODOR......',
		'......RYYYYOYOO......',
		'........DYYYRO.R.....',
		'.........DYYO..OD....',
		'.........ROYO..D.....',
		'........RYYO.........',
		'........YYOD.........',
		'......LYYD...........',
		'.......OYD...........',
		'........L............'
	]
]
const FIRE_TONES = 'DROYL'
const FIRE_PALETTES: string[][] = [
	['#6e1e19', '#be2d19', '#eb6e1e', '#fab432', '#ffeb8c'],
	['#1b2a6b', '#2b5fd9', '#3fa0ff', '#9fe3ff', '#eafcff'],
	['#1f4d1f', '#2f8f2f', '#4fd14f', '#b0f27a', '#f0ffd0'],
	['#3a1250', '#7a2ab0', '#b65cf0', '#e0a8ff', '#fbeaff']
]
const FIRE_BW = 16
const FIRE_BH = 26
const FIRE_FRAMES = 4
const SPARKS = 5

// Centre a shape in a w×h block of empty cells.
function fit(rows: string[], w: number, h: number) {
	const left = Math.floor((w - rows[0].length) / 2)
	const top = Math.floor((h - rows.length) / 2)
	const out = Array.from({ length: h }, () => [...'.'.repeat(w)])
	rows.forEach((row, y) => [...row].forEach((c, x) => (out[top + y][left + x] = c)))
	return out
}

function fireFrames(r: Rng, shape: string[]): string[][] {
	const w = FIRE_BW + 2 * SIDE
	const h = FIRE_BH + TOP
	const base = fit(shape, w, h)
	const filled = (g: string[][], x: number, y: number) => g[y]?.[x] !== undefined && g[y][x] !== '.'
	const shift = (c: string, by: number) =>
		FIRE_TONES[Math.max(0, Math.min(4, FIRE_TONES.indexOf(c) + by))]
	// Sparks: a start cell above the core, rising 2 rows a frame and wrapping.
	const sparks = Array.from({ length: SPARKS }, () => ({
		x: Math.floor(w * (0.2 + r() * 0.6)),
		y: Math.floor(h * (0.15 + r() * 0.4)),
		c: pick(r, ['Y', 'L', 'O'])
	}))
	return Array.from({ length: FIRE_FRAMES }, (_, f) => {
		const g = base.map((row) => [...row])
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				if (!filled(base, x, y)) continue
				if (!filled(base, x, y - 1)) {
					const roll = r()
					if (roll < 0.35 && y > 0) g[y - 1][x] = shift(base[y][x], 1)
					else if (roll > 0.85) g[y][x] = '.'
				} else if (r() < 0.12) g[y][x] = shift(base[y][x], r() < 0.5 ? -1 : 1)
			}
		for (const s of sparks) {
			const y = (((s.y - 2 * f) % h) + h) % h
			if (!filled(g, s.x, y)) g[y][s.x] = s.c
		}
		return g.map((row) => row.join(''))
	})
}

function flyerGrids(r: Rng): ArtGrids {
	const shape = pick(r, FIRE_SHAPES)
	const palette = r() < 0.5 ? FIRE_PALETTES[0] : pick(r, FIRE_PALETTES)
	const colors = Object.fromEntries([...FIRE_TONES].map((t, i) => [t, palette[i]]))
	const frames = fireFrames(r, shape)
	const seq = frames.map((_, i) => i)
	return templateGrids(FIRE_BW, FIRE_BH, frames, colors, { idle: seq, walk: seq, outline: false })
}

// Brute: an armoured skeleton with an axe; helmet horns or plume vary.
const KNIGHT = [
	'...h.p.....h.......',
	'...hhAAAAAhh.......',
	'....aAAAAAAA.......',
	'....aAAAAAAAA......',
	'....aXXXXXXXX......',
	'....aXkkXXkkX......',
	'....aXkeXXkeX......',
	'....xXXXXkXXX......',
	'.....xXkXkXkX......',
	'......xXXXXX.......',
	'....aAAAAAAAA...M..',
	'...aaAAAAAAAAA.MMM.',
	'..xaaAAAAAAAAAXnMM.',
	'..xaaAAAAAAAAAXn...',
	'..xaaAAAAAAAAA.n...',
	'...aakkkkkkkka.n...',
	'....aAAA.AAAa..n...'
]
const KNIGHT_LEGS = [
	['.....xX...xX.......', '.....xX...xX.......', '.....xX...xX.......', '....aaA..aaA.......'],
	['....xX.....xX......', '...xX.......xX.....', '..xX.........xX....', '.aaA.........aaA...'],
	['.....xX..xX........', '......xXxX.........', '......xXxX.........', '.....aaAaaA........']
]
const ARMORS: Material[] = [
	[
		[210, 10, 55],
		[215, 12, 38]
	],
	[
		[20, 40, 42],
		[15, 40, 29]
	],
	[
		[42, 55, 50],
		[35, 50, 36]
	],
	[
		[250, 15, 30],
		[255, 18, 20]
	],
	[
		[350, 40, 38],
		[345, 40, 26]
	]
]

function bruteGrids(r: Rng): ArtGrids {
	const crest = r()
	const colors = {
		...tones(pick(r, ARMORS), 'A', 'a'),
		X: hsl(BONE),
		x: hsl(BONE, -20),
		k: hsl(DARK),
		e: hsl(pick(r, GLOWS)),
		h: crest < 0.45 ? hsl(BONE, -6) : undefined,
		p: crest >= 0.45 && crest < 0.75 ? hsl(pick(r, GLOWS), -10) : undefined,
		M: hsl(STEEL),
		n: hsl([25, 35, 30])
	}
	return templateGrids(
		13,
		21,
		KNIGHT_LEGS.map((legs) => [...KNIGHT, ...legs]),
		colors,
		{
			idle: [0],
			walk: [1, 2]
		}
	)
}

// Biker: Julien's stone golem, transcribed at full resolution with its own inner outlines (b).
// Its pixels are half the size of the other enemies'.
const GOLEM = [
	'.............bbbbbb....',
	'.............bcdddb....',
	'.....bbbbbbbbbedddb....',
	'....bfggfggfgbehhhbb...',
	'..bbbbbcfgfieihjijbfb..',
	'..bceebccididieeedbfb..',
	'..bdhhbddiihhiiiiibhb..',
	'..bdhhbddihhhhhhhhbhb..',
	'..bbibbddihhhhhhhhbib..',
	'...kjkbbbbbbiiiiibbjk..',
	'..lklk..kjjliehhilkjk..',
	'..lklk.bbiiiiehhiibjk..',
	'...kjk.bcehhddhhhdbjk..',
	'...kjk.beehdddhhhdbjk..',
	'.bbbib.beehdddhhhdbib..',
	'.bccdb.bbbbbbbbbbbbhb..',
	'.bcedb..bedb...bhbdhb..',
	'.beedb..bedb...bhbdhb..',
	'.bcedb..bedb...bhbdhb..',
	'.beedb..bedb...bhbdhb..',
	'.beedb..bedb...bhbdhb..',
	'.beedb..behb...bibhhb..',
	'.bihib..bdhb...bibbib..',
	'.bhhib..bdfb...bhbiib..',
	'.bbbbb..befb...bhbbbb..',
	'........bggb...bhb.....',
	'........bggb...bhb.....',
	'........bedb...bhb.....',
	'........bedb...bhb.....',
	'........bedb...bhb.....',
	'........bedb...bhb.....',
	'........bbbb...bbb.....'
]

// Move the cells in columns x0..x1 of rows y0..y1 sideways by dx (swinging limbs).
function shiftBlock(rows: string[], x0: number, x1: number, y0: number, y1: number, dx: number) {
	return rows.map((row, y) => {
		if (y < y0 || y > y1) return row
		const cells = [...row]
		const block = cells.slice(x0, x1 + 1)
		for (let x = x0; x <= x1; x++) cells[x] = '.'
		block.forEach((c, i) => {
			if (c !== '.') cells[x0 + i + dx] = c
		})
		return cells.join('')
	})
}

// Stride: lower legs apart, the fist swinging against the back leg.
const stride = (dir: 1 | -1) =>
	shiftBlock(
		shiftBlock(shiftBlock(GOLEM, 8, 11, 24, 31, -dir), 15, 17, 25, 31, dir),
		1,
		5,
		14,
		24,
		dir
	)
const GOLEM_FRAMES = [GOLEM, stride(1), stride(-1)]

// Stone tones: highlight, light, mid, dark, deep. The first is the model's sandstone.
const STONES: string[][] = [
	['#faf4db', '#dad0a7', '#bfaf85', '#818153', '#473a29'],
	['#eef0f2', '#c3c8cf', '#9aa1ab', '#6b717c', '#3c3f47'],
	['#f6dccb', '#d9a68a', '#b97f63', '#875544', '#4d2c25'],
	['#a9a6b8', '#7d7a90', '#5d5a70', '#413f52', '#26242f']
]
const MOSSES: string[][] = [
	['#64ca45', '#378b39'],
	['#4fc6b0', '#2a8577'],
	['#b06ad6', '#7340a0']
]
const GOLEM_GLOWS: string[][] = [
	['#b2fee2', '#1ef286', '#07bf61'],
	['#ffd6f0', '#ff5cc8', '#c2188f'],
	['#fff2b0', '#ffd23f', '#d69a00'],
	['#c8f4ff', '#3fd0ff', '#0a8fc2']
]

function golemGrids(r: Rng): ArtGrids {
	const [c, e, d, h, i] = r() < 0.4 ? STONES[0] : pick(r, STONES)
	const [g, f] = r() < 0.5 ? MOSSES[0] : pick(r, MOSSES)
	const [l, j, k] = r() < 0.5 ? GOLEM_GLOWS[0] : pick(r, GOLEM_GLOWS)
	const colors = { b: OUTLINE, c, e, d, h, i, g, f, l, j, k }
	return templateGrids(17, 32, GOLEM_FRAMES, colors, {
		idle: [0],
		walk: [1, 0, 2, 0],
		outline: false
	})
}

const KIND_SEEDS: Record<EnemyKind, number> = {
	biker: 1,
	flyer: 2,
	shooter: 3,
	bomber: 4,
	turret: 5,
	charger: 6,
	brute: 7
}

// Pure: the grids for one variant of a kind, or null if the kind keeps its sprite sheet.
const BUILDERS: Partial<Record<EnemyKind, (r: Rng) => ArtGrids>> = {
	biker: golemGrids,
	shooter: shooterGrids,
	charger: chargerGrids,
	flyer: flyerGrids,
	brute: bruteGrids
}

// Pure: the grids for one variant of a kind, or null if the kind keeps its sprite sheet.
export function buildEnemyGrids(kind: EnemyKind, variant: number): ArtGrids | null {
	const seed = KIND_SEEDS[kind] * 104729 + variant * 7919
	const build = BUILDERS[kind]
	return build ? build(makeRng(seed)) : null
}

const cache = new Map<string, EnemyArt | null>()

export function enemyArt(kind: EnemyKind, variant: number): EnemyArt | null {
	if (!generatedArtOn()) return null
	const key = `${kind}:${variant}`
	if (!cache.has(key)) {
		const grids = buildEnemyGrids(kind, variant)
		cache.set(
			key,
			grids && {
				...grids,
				frames: grids.frames.map(rasterize),
				flash: grids.frames.map((f) => rasterize(f.silhouette(FLASH)))
			}
		)
	}
	return cache.get(key)!
}

// Draw at the interpolated hitbox position: feet on the hitbox bottom, centred, facing the
// enemy's direction. Squash, stretch and lean are draw-only and never touch the hitbox.
export function drawEnemyArt(
	ctx: CanvasRenderingContext2D,
	art: EnemyArt,
	e: ArtSubject,
	x: number,
	y: number,
	bright: boolean
) {
	const moving = Math.abs(e.velocity.x) > 0.05
	const seq = moving ? art.walk : art.idle
	const i = seq[Math.floor(e.animPhase) % seq.length]
	const img = bright ? art.flash[i] : art.frames[i]
	const px = e.height / art.bodyH
	const dir = e.direction === 'left' ? -1 : 1

	let sx = 1 + 0.18 * e.squash
	let sy = 1 - 0.22 * e.squash
	let lean = 0
	if (art.squishy) {
		const wobble = Math.sin(e.animPhase * Math.PI) * (moving ? 0.07 : 0.035)
		sy += wobble
		sx -= wobble * 0.6
		if (moving) lean = 0.08 * dir
	}

	ctx.save()
	ctx.imageSmoothingEnabled = false
	ctx.translate(x + e.width / 2, y + e.height)
	if (lean) ctx.rotate(lean)
	ctx.scale(dir * sx, sy)
	ctx.drawImage(img, (-img.width * px) / 2, -art.footRow * px, img.width * px, img.height * px)
	ctx.restore()
}
