import { describe, expect, it } from 'vitest'
import { stepBody, type Body } from './physics'
import { Platform } from '../entities/Platform'
import { STEP_DELTA } from './utils'

const bounds = { width: 1000, height: 1000 }

const body = (x: number, y: number, vx = 0, vy = 0): Body => ({
	pos: { x, y },
	prevPos: { x, y },
	velocity: { x: vx, y: vy },
	width: 40,
	height: 80,
	grounded: false
})

// Snapshot prevPos like the entities do, then step.
const step = (b: Body, platforms: Platform[], solid: boolean, n = 1) => {
	let wall = 0
	for (let i = 0; i < n; i++) {
		b.prevPos.x = b.pos.x
		b.prevPos.y = b.pos.y
		wall = stepBody(b, platforms, bounds, STEP_DELTA, { solid }).wall || wall
	}
	return wall
}

describe('stepBody', () => {
	it.each([true, false])('lands on a platform from above (solid: %s)', (solid) => {
		const ledge = new Platform(200, 20, 500, 100)
		const b = body(150, 300)
		step(b, [ledge], solid, 200)
		expect(b.pos.y).toBe(500 - b.height)
		expect(b.grounded).toBe(true)
	})

	it('lets a non-solid body cross a platform sideways', () => {
		const wall = new Platform(20, 400, 600, 300)
		const b = body(200, 920, 5)
		for (let i = 0; i < 60; i++) {
			b.velocity.x = 5
			step(b, [wall], false)
		}
		expect(b.pos.x).toBeGreaterThan(400)
		expect(b.pos.y).toBe(920) // still on the floor, not snapped on top
	})

	it('stops a solid body at a wall and reports the side', () => {
		const wall = new Platform(20, 400, 600, 300)
		const b = body(200, 920)
		let side = 0
		for (let i = 0; i < 60; i++) {
			b.velocity.x = 5
			side = step(b, [wall], true) || side
		}
		expect(b.pos.x).toBe(300 - b.width)
		expect(side).toBe(1)
	})

	it('steps a grounded solid body up a low ledge', () => {
		const ledge = new Platform(200, 20, 985, 300)
		const b = body(200, 920)
		step(b, [ledge], true, 5)
		for (let i = 0; i < 30; i++) {
			b.velocity.x = 5
			step(b, [ledge], true)
		}
		expect(b.pos.y).toBe(985 - b.height)
	})

	it('bounces a solid body off a ceiling and lets a non-solid one through', () => {
		const ceiling = new Platform(400, 20, 300, 0)
		const solid = body(100, 330, 0, -10)
		step(solid, [ceiling], true)
		expect(solid.pos.y).toBe(320)
		expect(solid.velocity.y).toBeGreaterThan(0)
		const ghost = body(100, 330, 0, -10)
		step(ghost, [ceiling], false)
		expect(ghost.pos.y).toBeLessThan(320)
	})

	it('keeps a solid body inside the world but lets a non-solid one leave by the sides', () => {
		const solid = body(5, 920, -10)
		expect(step(solid, [], true)).toBe(-1)
		expect(solid.pos.x).toBe(0)
		const enemy = body(5, 920, -10)
		step(enemy, [], false)
		expect(enemy.pos.x).toBeLessThan(0)
	})
})
