import { describe, expect, it } from 'vitest'
import { ENEMY_TYPES, type EnemyKind } from './enemyTypes'
import { waveContactDamage, waveDef, waveDuration, waveEnemyHealth } from './waves'

describe('waveDuration', () => {
	it('grows 10s per wave from 30s, capped at 60s', () => {
		expect([1, 2, 4, 10].map(waveDuration)).toEqual([30000, 40000, 60000, 60000])
	})
})

describe('waveDef', () => {
	it('only uses known enemy kinds', () => {
		for (let w = 1; w <= 30; w++) {
			const d = waveDef(w)
			const kinds = [...d.ground, ...Object.keys(d.floors ?? {})]
			if (d.eliteAtStart) kinds.push(d.eliteAtStart)
			for (const k of kinds) expect(ENEMY_TYPES).toHaveProperty(k)
		}
	})

	it('never asks for more guaranteed enemies than the cap allows', () => {
		for (let w = 1; w <= 30; w++) {
			const d = waveDef(w)
			const floors = Object.values(d.floors ?? {}).reduce((a, b) => a + b, 0)
			expect(floors).toBeLessThan(d.cap)
		}
	})

	it('keeps the endless tail bounded', () => {
		const d = waveDef(500)
		expect(d.cap).toBe(20)
		expect(d.interval).toBe(620)
		expect(d.speedMul).toBe(1.25)
	})

	it('anchors every third tail wave with a brute', () => {
		const tail = [11, 12, 13, 14].map((w) => waveDef(w).eliteAtStart)
		expect(tail).toEqual([undefined, undefined, 'brute', undefined])
	})
})

describe('enemy toughness ramp', () => {
	const kind: EnemyKind = 'flyer'
	it('adds 1 HP every 3 waves', () => {
		const base = ENEMY_TYPES[kind].health
		expect([1, 3, 4, 7].map((w) => waveEnemyHealth(kind, w))).toEqual([
			base,
			base,
			base + 1,
			base + 2
		])
	})

	it('adds 1 contact damage every 5 waves', () => {
		const base = ENEMY_TYPES[kind].contactBase
		expect([1, 5, 6, 11].map((w) => waveContactDamage(kind, w))).toEqual([
			base,
			base,
			base + 1,
			base + 2
		])
	})
})
