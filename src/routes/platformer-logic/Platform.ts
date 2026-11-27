export class Platform {
	width: number
	height: number
	top: number
	left: number
	// DOM-derived platforms (portfolio titles/buttons) collide but draw nothing. Arena ledges set
	// this so they render.
	visible = false
	// Wall-flush perch ledges used as enemy spawn points (a perched turret fires inward).
	// null = a regular interior ledge.
	edge: 'left' | 'right' | null = null
	// A tall vertical surface (authored with a height in arenas.ts) rather than a thin ledge — a
	// wall-jump surface / obstacle. Excluded from the reachability guard (not a landing spot).
	wall = false

	constructor(width: number, height: number, top: number, left: number) {
		this.width = width
		this.height = height
		this.top = top
		this.left = left
	}

	draw(ctx: CanvasRenderingContext2D) {
		if (!this.visible) return
		// Stone ledge: slate body, lit top edge, shadowed underside.
		ctx.save()
		ctx.fillStyle = '#1e293b' // slate-800 body
		ctx.fillRect(this.left, this.top, this.width, this.height)
		if (this.wall) {
			// Lit vertical faces so a tall wall reads as a surface to cling to, not a slab.
			ctx.fillStyle = '#475569' // slate-600
			ctx.fillRect(this.left, this.top, 3, this.height)
			ctx.fillRect(this.left + this.width - 3, this.top, 3, this.height)
		}
		ctx.fillStyle = '#64748b' // slate-500 lit top
		ctx.fillRect(this.left, this.top, this.width, 4)
		ctx.fillStyle = 'rgba(2, 6, 23, 0.5)' // shadowed underside
		ctx.fillRect(this.left, this.top + this.height - 3, this.width, 3)
		ctx.restore()
	}
}
