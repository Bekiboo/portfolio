import { describe, expect, it } from 'vitest'
import type { EnemyKind } from '../content/enemyTypes'
import { ART_VARIANTS, buildEnemyGrids } from './enemyArt'
import { Grid } from './pixelArt'

const DRAWN: EnemyKind[] = ['biker', 'shooter', 'charger', 'flyer', 'brute']

describe('buildEnemyGrids', () => {
	it.each(DRAWN)('%s: same-size frames, feet on the foot row, inside the grid', (kind) => {
		for (let v = 0; v < ART_VARIANTS; v++) {
			const art = buildEnemyGrids(kind, v)!
			const { w, h } = art.frames[0]
			for (const f of art.frames) {
				expect([f.w, f.h]).toEqual([w, h])
				// Walkers stand on the row above the foot row; flyers float centred in their hitbox.
				const feet = Array.from({ length: w }, (_, x) => f.get(x, art.footRow - 1))
				if (kind !== 'flyer') expect(feet.some(Boolean)).toBe(true)
				expect(art.footRow).toBeLessThan(h)
			}
			for (const i of [...art.idle, ...art.walk]) expect(art.frames[i]).toBeDefined()
		}
	})

	it('is deterministic and varies between variants', () => {
		const a = buildEnemyGrids('shooter', 3)!.frames[0].cells.join()
		expect(buildEnemyGrids('shooter', 3)!.frames[0].cells.join()).toBe(a)
		expect(buildEnemyGrids('shooter', 4)!.frames[0].cells.join()).not.toBe(a)
	})

	it('leaves machines on their sprite sheets', () => {
		expect(buildEnemyGrids('turret', 0)).toBeNull()
		expect(buildEnemyGrids('bomber', 0)).toBeNull()
	})
})

describe('Grid', () => {
	it('rings shapes with an outline', () => {
		const g = new Grid(5, 5)
		g.set(2, 2, 'a')
		g.outline('o')
		expect([g.get(1, 2), g.get(3, 2), g.get(2, 1), g.get(2, 3)]).toEqual(['o', 'o', 'o', 'o'])
		expect(g.get(1, 1)).toBeNull()
	})
})
