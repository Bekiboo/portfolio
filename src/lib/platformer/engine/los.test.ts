import { afterEach, describe, expect, it } from 'vitest'
import { enemiesStore } from '../pools'
import type { Enemy } from '../entities/Enemy'
import { nearestEnemy } from './los'
import { Platform } from '../entities/Platform'

const shooter = { pos: { x: 0, y: 0 }, width: 10, height: 10 } // centre (5, 5)
const foe = (x: number, y: number) => ({ pos: { x, y }, width: 10, height: 10 }) as Enemy

afterEach(() => enemiesStore.clear())

describe('nearestEnemy', () => {
	it('returns null with no enemies', () => {
		expect(nearestEnemy(shooter, [])).toBeNull()
	})

	it('picks the closest enemy', () => {
		const far = foe(300, 0)
		const near = foe(100, 0)
		enemiesStore.add(far)
		enemiesStore.add(near)
		expect(nearestEnemy(shooter, [])).toBe(near)
	})

	it('skips an enemy behind a platform', () => {
		const blocked = foe(100, 0)
		const clear = foe(0, 200)
		enemiesStore.add(blocked)
		enemiesStore.add(clear)
		const wall = new Platform(20, 100, -40, 50)
		expect(nearestEnemy(shooter, [wall])).toBe(clear)
	})

	it('is not blocked by a platform corner the line only touches', () => {
		const target = foe(100, 100) // centre (105, 105): the line of fire is y = x
		enemiesStore.add(target)
		const block = new Platform(50, 100, -45, 55) // bottom-left corner at (55, 55)
		expect(nearestEnemy(shooter, [block])).toBe(target)
	})

	it('ignores enemies beyond maxDist', () => {
		enemiesStore.add(foe(100, 0))
		expect(nearestEnemy(shooter, [], 50)).toBeNull()
	})
})
