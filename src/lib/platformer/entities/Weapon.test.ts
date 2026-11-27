import { afterEach, describe, expect, it } from 'vitest'
import { grenadesStore } from '../pools'
import type { Enemy } from './Enemy'
import { STEP_DELTA } from '../engine/utils'
import { Weapon } from './Weapon'

afterEach(() => grenadesStore.clear())

// Fly the grenade in open space and return how close it passes to (tx, ty).
const closestPass = (tx: number, ty: number) => {
	const g = grenadesStore.list[0]
	let best = Infinity
	for (let i = 0; i < 200; i++) {
		g.update({ width: 1e5, height: 1e5 }, [], STEP_DELTA)
		best = Math.min(best, Math.hypot(g.pos.x - tx, g.pos.y - ty))
	}
	return best
}

describe('Weapon.lob', () => {
	it.each([
		[300, 0],
		[-500, 100],
		[60, -150],
		[900, -200]
	])('lands the grenade on a target at (%i, %i)', (dx, dy) => {
		const weapon = new Weapon('grenade')
		weapon.spread = 0 // no scatter
		const muzzle = { x: 1000, y: 1000 }
		const target = { pos: { x: 1000 + dx - 5, y: 1000 + dy - 5 }, width: 10, height: 10 } as Enemy
		weapon.lob(muzzle, target)
		expect(grenadesStore.list).toHaveLength(weapon.projectileCount)
		expect(closestPass(1000 + dx, 1000 + dy)).toBeLessThan(5)
	})
})
