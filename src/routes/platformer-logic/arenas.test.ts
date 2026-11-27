import { afterEach, describe, expect, it, vi } from 'vitest'
import { ARENAS, instantiateArena, makeArenaBag, validateArena, type Arena } from './arenas'

const W = 2400
const H = 1200

afterEach(() => vi.restoreAllMocks())

describe('instantiateArena', () => {
	const arena: Arena = {
		name: 'test',
		ledges: [
			{ x: 0.1, y: 0.5, w: 0.2, edge: 'left' },
			{ x: 0.6, y: 0.3, w: 0.1, h: 0.4 }
		]
	}

	it('scales fractions to world pixels', () => {
		const [ledge, wall] = instantiateArena(arena, W, H, 20)
		expect(ledge).toMatchObject({ left: 240, top: 600, width: 480, height: 20, edge: 'left' })
		expect(wall).toMatchObject({ left: 1440, top: 360, width: 240, height: 480, wall: true })
	})

	it('mirrors positions and swaps edge sides', () => {
		const [ledge] = instantiateArena(arena, W, H, 20, true)
		expect(ledge.left).toBeCloseTo(W - 240 - 480)
		expect(ledge.edge).toBe('right')
	})
})

describe('ARENAS', () => {
	it.each(ARENAS.map((a) => [a.name, a] as const))('%s has no unreachable ledge', (_, arena) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		for (const mirror of [false, true])
			validateArena(instantiateArena(arena, W, H, 20, mirror), W, H)
		expect(warn).not.toHaveBeenCalled()
	})

	it('has a turret perch on each side', () => {
		for (const arena of ARENAS) {
			const edges = arena.ledges.map((l) => l.edge)
			expect(edges, arena.name).toContain('left')
			expect(edges, arena.name).toContain('right')
		}
	})
})

describe('validateArena', () => {
	it('warns about a ledge out of jump reach', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		const floating: Arena = { name: 'bad', ledges: [{ x: 0.4, y: 0.1, w: 0.1 }] }
		validateArena(instantiateArena(floating, W, H, 20), W, H)
		expect(warn).toHaveBeenCalledOnce()
	})
})

describe('makeArenaBag', () => {
	it('deals every arena once before repeating', () => {
		const bag = makeArenaBag()
		for (let round = 0; round < 20; round++) {
			const dealt = ARENAS.map(() => bag.next().arena.name)
			expect(new Set(dealt).size).toBe(ARENAS.length)
		}
	})

	it('never deals the same arena twice in a row', () => {
		const bag = makeArenaBag()
		let prev = bag.next().arena
		for (let i = 0; i < 500; i++) {
			const next = bag.next().arena
			expect(next).not.toBe(prev)
			prev = next
		}
	})
})
