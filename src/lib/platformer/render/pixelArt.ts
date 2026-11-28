// Small toolkit for art drawn in code: a grid of colour cells, built with a seeded random so a
// given seed always gives the same picture, then rasterised once to a canvas (1 px per cell).

export type Rng = () => number

let artOn: boolean | undefined
// `?art=sprites` in the URL brings back the old sprite sheets for comparison.
export const generatedArtOn = () => (artOn ??= !/[?&]art=sprites\b/.test(location.search))

// mulberry32: tiny seeded PRNG.
export function makeRng(seed: number): Rng {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = a
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

export const pick = <T>(r: Rng, list: readonly T[]): T => list[Math.floor(r() * list.length)]

export type Hsl = [h: number, s: number, l: number]

// CSS colour from an HSL triple, lightness shifted by `dl`.
export const hsl = ([h, s, l]: Hsl, dl = 0) =>
	`hsl(${Math.round(h)} ${s}% ${Math.max(0, Math.min(100, l + dl))}%)`

export class Grid {
	readonly cells: (string | null)[]

	constructor(
		readonly w: number,
		readonly h: number
	) {
		this.cells = new Array(w * h).fill(null)
	}

	get(x: number, y: number) {
		return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.cells[y * this.w + x] : null
	}

	set(x: number, y: number, c: string | null) {
		x = Math.round(x)
		y = Math.round(y)
		if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.cells[y * this.w + x] = c
	}

	rect(x: number, y: number, w: number, h: number, c: string) {
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
	}

	// Ring every shape with `color`: each empty cell touching a filled one (4-neighbour).
	outline(color: string) {
		const ring: number[] = []
		for (let y = 0; y < this.h; y++)
			for (let x = 0; x < this.w; x++) {
				if (this.get(x, y)) continue
				if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))
					ring.push(y * this.w + x)
			}
		for (const i of ring) this.cells[i] = color
	}

	// Paint a text template, one character per cell, its last row on row `bottom`. Rows must be
	// as wide as the grid. '.' is empty; other characters take their colour from `colors`, and
	// a character with no colour is skipped (optional parts).
	paint(rows: readonly string[], colors: Record<string, string | undefined>, bottom: number) {
		const top = bottom - rows.length + 1
		rows.forEach((row, y) => {
			if (row.length !== this.w)
				throw new Error(`template row ${y} is ${row.length} wide, not ${this.w}`)
			for (let x = 0; x < row.length; x++) {
				const c = colors[row[x]]
				if (c) this.set(x, top + y, c)
			}
		})
	}

	// Same shape, every filled cell set to `color` (hit flash).
	silhouette(color: string) {
		const g = new Grid(this.w, this.h)
		this.cells.forEach((c, i) => (g.cells[i] = c ? color : null))
		return g
	}
}

export function rasterize(g: Grid): HTMLCanvasElement {
	const canvas = document.createElement('canvas')
	canvas.width = g.w
	canvas.height = g.h
	const ctx = canvas.getContext('2d')!
	g.cells.forEach((c, i) => {
		if (!c) return
		ctx.fillStyle = c
		ctx.fillRect(i % g.w, Math.floor(i / g.w), 1, 1)
	})
	return canvas
}
