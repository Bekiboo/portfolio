import { describe, expect, it } from 'vitest'
import { NO_INTENT, type Intent } from '../engine/physics'
import { Platform } from './Platform'
import { CHARACTERS } from '../content/characters'
import { MAX_WEAPONS, Player } from './Player'
import { STEP_DELTA } from '../engine/utils'

const canvas = { width: 2000, height: 1000 }
const JUMP: Intent = { ...NO_INTENT, jump: true }

const step = (p: Player, platforms: Platform[], n = 1, intent = NO_INTENT) => {
	for (let i = 0; i < n; i++) p.update(canvas, intent, platforms, STEP_DELTA)
}

// Jump twice, a few steps apart; true if the second jump also pushed the player up.
const doubleJump = (p: Player, platforms: Platform[]) => {
	step(p, platforms, 1, JUMP)
	step(p, platforms, 5)
	const vy = p.velocity.y
	step(p, platforms, 1, JUMP)
	return p.velocity.y < vy - 1
}

describe('Player grounding', () => {
	it.each([
		['the floor', []],
		['a platform', [new Platform(400, 20, 600, 100)]]
	])('stays grounded on %s every step', (_, platforms) => {
		const p = new Player({ x: 200, y: 400 })
		step(p, platforms, 300)
		for (let i = 0; i < 50; i++) {
			step(p, platforms)
			expect(p.grounded).toBe(true)
			expect(p.jumpAvailable).toBe(2)
		}
	})

	it('has its double jump whatever step the press lands on', () => {
		const ledge = new Platform(400, 20, 600, 100)
		for (let offset = 0; offset < 6; offset++) {
			const p = new Player({ x: 200, y: 400 })
			step(p, [ledge], 300 + offset)
			expect(doubleJump(p, [ledge])).toBe(true)
		}
	})

	it('counts walking off a ledge as a fall', () => {
		const ledge = new Platform(100, 20, 600, 100)
		const p = new Player({ x: 120, y: 400 })
		step(p, [ledge], 300)
		expect(p.grounded).toBe(true)
		while (p.pos.x <= ledge.left + ledge.width) step(p, [ledge], 1, { ...NO_INTENT, move: 1 })
		step(p, [ledge], 2)
		expect(p.grounded).toBe(false)
	})

	it('gets both jumps back after landing', () => {
		const p = new Player({ x: 200, y: 400 })
		step(p, [], 300)
		doubleJump(p, [])
		expect(p.jumpAvailable).toBe(0)
		step(p, [], 300)
		expect(p.jumpAvailable).toBe(2)
		expect(doubleJump(p, [])).toBe(true)
	})

	it('has no third jump', () => {
		const p = new Player({ x: 200, y: 400 })
		step(p, [], 300)
		doubleJump(p, [])
		step(p, [], 5)
		const vy = p.velocity.y
		step(p, [], 1, JUMP)
		expect(p.velocity.y).toBeGreaterThan(vy) // still falling, not pushed up
	})

	it('walks at its own speed in the intended direction', () => {
		const p = new Player({ x: 500, y: 400 })
		step(p, [], 300)
		const x = p.pos.x
		step(p, [], 1, { ...NO_INTENT, move: -1 })
		expect(p.pos.x).toBeCloseTo(x - p.speed * STEP_DELTA)
		expect(p.direction).toBe('left')
	})
})

describe('Player.resetMobility', () => {
	it('removes wall jump and jet-pack', () => {
		const p = new Player({ x: 200, y: 400 })
		p.canWallJump = true
		p.hasJetpack = true
		p.resetMobility()
		expect(p.canWallJump).toBe(false)
		expect(p.hasJetpack).toBe(false)
	})
})

describe('Player.grantWeapon', () => {
	it('centres one weapon, splits a pair and refuses a third', () => {
		const p = new Player({ x: 200, y: 400 })
		p.startRun(CHARACTERS.punk, 'pistol')
		expect(p.weapons.map((w) => w.side)).toEqual(['center'])
		p.weapons[0].damage = 9
		expect(p.grantWeapon('shotgun')).toBe(true)
		expect(p.weapons.map((w) => w.side)).toEqual(['left', 'right'])
		expect(p.weapons[0].damage).toBe(9) // first weapon keeps its upgrades
		expect(p.grantWeapon('rifle')).toBe(false)
		expect(p.weapons).toHaveLength(MAX_WEAPONS)
	})
})
