import { describe, expect, it } from 'vitest'
import { Enemy, SeparationGrid } from './Enemy'
import { Platform } from './Platform'
import { Player } from './Player'
import { STEP_DELTA } from '../engine/utils'

const world = { width: 2000, height: 1000 }

describe('Enemy walkers', () => {
	it('chase the player off a ledge and land on the floor', () => {
		const ledge = new Platform(200, 20, 600, 100)
		const biker = new Enemy({ x: 150, y: 500 }, { kind: 'biker', speed: 3 })
		const target = new Player({ x: 1200, y: world.height - 80 })
		for (let i = 0; i < 400; i++) biker.update(world, target, [ledge], STEP_DELTA)
		expect(biker.pos.x).toBeGreaterThan(300)
		expect(biker.pos.y + biker.height).toBe(world.height)
		expect(biker.grounded).toBe(true)
		expect(biker.direction).toBe('right')
	})

	it('stop when level with the player', () => {
		const biker = new Enemy({ x: 500, y: 920 }, { kind: 'biker', speed: 3 })
		const target = new Player({ x: 504, y: 920 })
		biker.update(world, target, [], STEP_DELTA)
		expect(biker.pos.x).toBe(500)
	})

	it('push apart when crowded', () => {
		const target = new Player({ x: 1500, y: 920 })
		const a = new Enemy({ x: 500, y: 920 }, { kind: 'biker', speed: 0 })
		const b = new Enemy({ x: 510, y: 920 }, { kind: 'biker', speed: 0 })
		const far = new Enemy({ x: 1200, y: 920 }, { kind: 'biker', speed: 0 })
		const grid = new SeparationGrid()
		for (let i = 0; i < 200; i++) {
			grid.rebuild([a, b, far])
			for (const e of [a, b, far]) e.update(world, target, [], STEP_DELTA, grid)
		}
		expect(b.pos.x - a.pos.x).toBeGreaterThan(30)
		expect(far.pos.x).toBe(1200)
	})
})
