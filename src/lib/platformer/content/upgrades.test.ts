import { beforeEach, describe, expect, it } from 'vitest'
import { GameWorld } from '../engine/GameWorld.svelte'
import { ITEM_TYPES, rollItemOffers } from './items'
import { Player } from '../entities/Player'
import { MAX_CRIT, rollChoices, rollShopOffers, UPGRADES } from './upgrades'

let w: GameWorld
beforeEach(() => {
	w = new GameWorld()
	w.player = new Player({ x: 0, y: 0 })
})

const ids = (offers: { id: string }[]) => offers.map((o) => o.id)

describe('registries', () => {
	it('have unique ids', () => {
		expect(new Set(ids(UPGRADES)).size).toBe(UPGRADES.length)
		for (const [key, type] of Object.entries(ITEM_TYPES)) expect(type.id).toBe(key)
	})
})

describe('rollChoices', () => {
	it('offers 3 distinct upgrades', () => {
		for (let i = 0; i < 50; i++) {
			const picks = rollChoices(w)
			expect(picks).toHaveLength(3)
			expect(new Set(ids(picks)).size).toBe(3)
		}
	})

	it('never offers an upgrade that hit its cap', () => {
		w.run.critChance = MAX_CRIT
		for (let i = 0; i < 100; i++) expect(ids(rollChoices(w))).not.toContain('crit')
	})
})

describe('rollShopOffers', () => {
	it('offers distinct upgrades for each held weapon', () => {
		w.player.grantWeapon('shotgun')
		const offers = rollShopOffers(w, 100)
		expect(new Set(ids(offers)).size).toBe(offers.length)
		expect(offers.some((o) => o.id.startsWith('w0:'))).toBe(true)
		expect(offers.some((o) => o.id.startsWith('w1:'))).toBe(true)
	})

	it('skips excluded ids', () => {
		const all = ids(rollShopOffers(w, 100))
		const rest = ids(rollShopOffers(w, 100, all.slice(0, 2)))
		expect(rest).toHaveLength(all.length - 2)
		expect(rest).not.toContain(all[0])
		expect(rest).not.toContain(all[1])
	})
})

describe('rollItemOffers', () => {
	const single = Object.values(ITEM_TYPES).find((t) => (t.maxStacks ?? 1) === 1)!
	const stackable = Object.values(ITEM_TYPES).find((t) => (t.maxStacks ?? 1) > 1)!
	const offerFor = (id: string) => rollItemOffers(w, 100).find((o) => o.id === `item:${id}`)

	it('drops an item once it is maxed out', () => {
		expect(offerFor(single.id)).toBeDefined()
		w.acquireItem(single)
		expect(offerFor(single.id)).toBeUndefined()
	})

	it('raises the price with each owned stack', () => {
		const before = offerFor(stackable.id)!.cost
		w.acquireItem(stackable)
		expect(offerFor(stackable.id)!.cost).toBeGreaterThan(before)
	})
})
