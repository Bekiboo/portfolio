import type { Effect } from './entities/Effect'
import type { Projectile } from './entities/Projectile'
import type { Enemy } from './entities/Enemy'
import type { XpGem } from './entities/XpGem'
import type { Bomb } from './entities/Bomb'
import type { Grenade } from './entities/Grenade'
import type { HealthPack } from './entities/HealthPack'
import type { CreditCrate } from './entities/CreditCrate'
import type { Portal } from './entities/Portal'

// Entity pools are plain arrays, not Svelte stores: the loop mutates them every step and
// nothing in the DOM reads them. Run state lives in RunState.
export class Pool<T> {
	list: T[] = []

	add(item: T) {
		this.list.push(item)
	}

	// Swap-pop: no shifting, but order isn't kept. Callers that remove while iterating this same
	// pool must iterate a copy (`list.slice()`).
	delete(item: T) {
		const i = this.list.indexOf(item)
		if (i === -1) return
		this.list[i] = this.list[this.list.length - 1]
		this.list.pop()
	}

	clear() {
		this.list.length = 0
	}
}

export const effectsStore = new Pool<Effect>()
export const projectilesStore = new Pool<Projectile>()
export const enemiesStore = new Pool<Enemy>()
export const xpGemsStore = new Pool<XpGem>()
export const bombsStore = new Pool<Bomb>()
export const grenadesStore = new Pool<Grenade>() // player Lance-grenade lobs (friendly AoE)
export const healthPacksStore = new Pool<HealthPack>()
export const creditCratesStore = new Pool<CreditCrate>()
export const portalsStore = new Pool<Portal>()
