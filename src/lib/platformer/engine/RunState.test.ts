import { describe, expect, it } from 'vitest'
import { levelReq, RunState } from './RunState.svelte'

describe('levelReq', () => {
	it('starts at 8 and grows by ×1.4 per level', () => {
		expect([1, 2, 3, 4, 5].map(levelReq)).toEqual([8, 11, 16, 22, 31])
	})
})

describe('RunState.addXp', () => {
	it('banks XP without levelling below the threshold', () => {
		const run = new RunState()
		expect(run.addXp(5)).toBe(0)
		expect(run.levelXp).toBe(5)
		expect(run.level).toBe(1)
	})

	it('carries the remainder into the next level', () => {
		const run = new RunState()
		expect(run.addXp(10)).toBe(1)
		expect(run.level).toBe(2)
		expect(run.levelXp).toBe(2)
		expect(run.levelXpNeeded).toBe(levelReq(2))
	})

	it('counts several level-ups from one big gain', () => {
		const run = new RunState()
		expect(run.addXp(8 + 11 + 16)).toBe(3)
		expect(run.level).toBe(4)
		expect(run.levelXp).toBe(0)
		expect(run.xp).toBe(35)
	})
})

describe('RunState.heal', () => {
	it('never heals past max HP', () => {
		const run = new RunState()
		run.hp = run.maxHp - 2
		run.heal(5)
		expect(run.hp).toBe(run.maxHp)
		expect(run.fullHp).toBe(true)
	})
})
