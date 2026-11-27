import type { GameWorld } from '../engine/GameWorld.svelte'
import { WEAPON_TYPES, type WeaponKind } from './weaponTypes'
import { POWER_TYPES, type PowerKind } from './powerTypes'
import type { Weapon } from '../entities/Weapon'
import type { Power } from '../entities/Power'

// Run-scoped tunables — reset to base each run (a new RunState), bumped by the upgrades
// below. Caps keep the snowball from trivialising the game.
export const BASE_INVULN = 72 // ~1.2s of i-frames after a hit
export const BASE_MAGNET = 48 // XP-gem pickup radius (px) — small, so the player must sweep the floor
export const BASE_JUMP = 8 // jump velocity at lvl 1 (Spring raises it)
export const BASE_SHIELD_MAX = 1 // shield charges when full (each absorbs one hit)
export const BASE_SHIELD_REGEN = 480 // steps to regen one shield charge (~8s at 60Hz)
export const MAX_SHIELD_MAX = 4 // hard cap on shield charges
export const MIN_SHIELD_REGEN = 180 // fastest shield regen (~3s)
export const MAX_MAGNET = 200 // hard cap on pickup radius
export const MAX_PROJECTILES = 6 // hard cap on Multi-Shot
export const MAX_PROJECTILE_SPEED = 16 // hard cap on bolt speed
export const MAX_JUMP = 13 // hard cap on jump velocity
export const MAX_ATTACK_RANGE = 820 // hard cap on the engagement range
export const RANGE_STEP = 90 // px added per Optique pick
export const MIN_FIRE_STEPS = 6 // hard floor on the fire cadence
export const MIN_SPREAD = 0.01 // hard floor on inaccuracy (Focus can't go below this)
export const REGEN_PER_STACK = 1 / 300 // one Regen stack = +1 HP / 5s (300 physics steps at 60Hz)
export const BASE_REROLLS = 3 // rerolls granted per run
export const MIN_POWER_COOLDOWN = 24 // hard floor on a power's recharge (~0.4s) — shop Recharge can't go below

// --- Global-stat tuning (the XP pool) ---
export const CRIT_MULT = 2 // a critical bolt deals this × its (already +Damage) damage
export const MAX_CRIT = 0.75 // crit-chance cap
export const MAX_DODGE = 0.6 // dodge-chance cap (never fully untouchable)
export const MAX_ARMOR = 0.75 // damage-reduction cap
export const MAX_LIFESTEAL = 0.5 // life-steal proc-chance cap
export const MAX_RANGE_BONUS = 360 // cap on the global engagement-range bonus
export const MIN_FIRE_MUL = 0.4 // floor on the global cadence multiplier (Attack Speed)

// On each level-up the game offers 3 of these at random. Most stack indefinitely.
// `apply`/`available` take the GameWorld so an upgrade can mutate run state.
export type UpgradeKind = 'atk' | 'def' | 'util' | 'weapon' | 'power'
export interface Upgrade {
	id: string
	name: string
	desc: string
	kind: UpgradeKind
	apply: (w: GameWorld) => void
	available?: (w: GameWorld) => boolean // hard gate: hides the pick (cap reached / situational)
	weight?: (lvl: number) => number // rarity: higher = commoner. Power spikes thin out with level.
}

// XP picks are character-wide stats; per-weapon tuning is in the shop below.
// prettier-ignore
export const UPGRADES: Upgrade[] = [
	// --- Offense ---
	{ id: 'damage', name: 'Dégâts', desc: '+1 dégât à chaque tir', kind: 'atk',
		apply: (w) => (w.run.bonusDamage += 1), weight: () => 3 },
	{ id: 'attackspeed', name: 'Cadence', desc: "Vitesse d'attaque +10%", kind: 'atk',
		apply: (w) => (w.run.fireRateMul = Math.max(MIN_FIRE_MUL, w.run.fireRateMul * 0.9)),
		available: (w) => w.run.fireRateMul > MIN_FIRE_MUL, weight: () => 3 },
	{ id: 'crit', name: 'Chance de critique', desc: '+6% de coup critique (×2 dégâts)', kind: 'atk',
		apply: (w) => (w.run.critChance = Math.min(MAX_CRIT, w.run.critChance + 0.06)),
		available: (w) => w.run.critChance < MAX_CRIT, weight: () => 2 },
	{ id: 'range', name: 'Portée', desc: 'Ouvre le feu de plus loin (+60)', kind: 'atk',
		apply: (w) => (w.run.rangeBonus = Math.min(MAX_RANGE_BONUS, w.run.rangeBonus + 60)),
		available: (w) => w.run.rangeBonus < MAX_RANGE_BONUS, weight: () => 2 },
	{ id: 'lifesteal', name: 'Vol de vie', desc: '+8% de chance de soigner sur tir touché', kind: 'atk',
		apply: (w) => (w.run.lifeStealChance = Math.min(MAX_LIFESTEAL, w.run.lifeStealChance + 0.08)),
		available: (w) => w.run.lifeStealChance < MAX_LIFESTEAL, weight: () => 1 },
	// --- Defense ---
	{ id: 'maxhp', name: 'PV Max', desc: '+3 PV max (et soigne)', kind: 'def',
		apply: (w) => { w.run.maxHp += 3; w.run.hp += 3 },
		weight: (lvl) => Math.max(1, 3 - Math.floor(lvl / 5)) },
	{ id: 'armor', name: 'Armure', desc: 'Dégâts subis -8%', kind: 'def',
		apply: (w) => (w.run.armorReduction = Math.min(MAX_ARMOR, w.run.armorReduction + 0.08)),
		available: (w) => w.run.armorReduction < MAX_ARMOR, weight: () => 2 },
	{ id: 'dodge', name: 'Esquive', desc: "+5% de chance d'esquiver un coup", kind: 'def',
		apply: (w) => (w.run.dodgeChance = Math.min(MAX_DODGE, w.run.dodgeChance + 0.05)),
		available: (w) => w.run.dodgeChance < MAX_DODGE, weight: () => 2 },
	// Passive heal: each stack adds +1 HP / 5s (GameWorld.applyRegen banks it).
	{ id: 'regen', name: 'Régénération', desc: '+1 PV / 5 s (cumulable)', kind: 'def',
		apply: (w) => (w.run.regenPerStep += REGEN_PER_STACK), weight: () => 2 },
	// --- Utility ---
	{ id: 'speed', name: 'Vitesse', desc: 'Déplacement plus rapide', kind: 'util',
		apply: (w) => (w.player.speed += 0.6), weight: () => 3 },
	{ id: 'luck', name: 'Chance', desc: '+15% de drops (soins, crédits)', kind: 'util',
		apply: (w) => (w.run.luck += 0.15), weight: () => 2 }
]

// Draw 3 distinct available upgrades, weighted by rarity (power spikes show up less often, and
// thin out further as the level climbs). Weighted sampling without replacement.
export const rollChoices = (w: GameWorld): Upgrade[] => {
	const lvl = w.run.level
	// XP pool = the global stats above, minus any that hit their cap (their `available` gate).
	const bag = UPGRADES.filter((u) => !u.available || u.available(w)).map((u) => ({
		u,
		wt: Math.max(0.0001, u.weight ? u.weight(lvl) : 3)
	}))
	const picks: Upgrade[] = []
	const n = Math.min(3, bag.length)
	for (let k = 0; k < n; k++) {
		let total = 0
		for (const b of bag) total += b.wt
		let r = Math.random() * total
		let idx = 0
		for (; idx < bag.length - 1; idx++) {
			r -= bag[idx].wt
			if (r <= 0) break
		}
		picks.push(bag[idx].u)
		bag.splice(idx, 1)
	}
	return picks
}

// Second-weapon offer at the milestone level-up: one card per archetype. Duplicates are allowed
// (twin weapons upgrade independently).
export const weaponChoices = (): Upgrade[] => {
	return (Object.keys(WEAPON_TYPES) as WeaponKind[]).map((k) => ({
		id: `weapon:${k}`,
		name: WEAPON_TYPES[k].name,
		desc: WEAPON_TYPES[k].blurb,
		kind: 'weapon' as const,
		apply: (world: GameWorld) => world.player.grantWeapon(k)
	}))
}

// Power-milestone offer: one card per power the player doesn't hold, each equipping it as the
// S-key ability (Player.equipPower). Shown in place of the normal roll on the power milestone;
// never part of the XP pool.
export const powerChoices = (w: GameWorld): Upgrade[] => {
	return (Object.keys(POWER_TYPES) as PowerKind[])
		.filter((k) => w.player.power?.type.kind !== k)
		.map((k) => ({
			id: `power:${k}`,
			name: POWER_TYPES[k].name,
			desc: POWER_TYPES[k].blurb,
			kind: 'power' as const,
			apply: (world: GameWorld) => world.player.equipPower(k)
		}))
}

// --- Intermission shop ------------------------------------------------------------------------
// Shop offers target one held weapon or power instance: buildShopCandidates pairs each template
// below with a concrete instance.

interface WeaponShopTpl {
	id: string
	name: string // shown after the weapon name: "Pistolet · <name>"
	desc: string
	cost: number
	apply: (wp: Weapon) => void
	available: (wp: Weapon) => boolean
}

// Per-weapon purchases — each bumps ONE weapon.
// prettier-ignore
const WEAPON_SHOP: WeaponShopTpl[] = [
	{ id: 'rapid', name: 'Cadence +18%', desc: 'Tire plus vite', cost: 10,
		apply: (wp) => (wp.fireSteps = Math.max(MIN_FIRE_STEPS, Math.round(wp.fireSteps * 0.82))),
		available: (wp) => wp.fireSteps > MIN_FIRE_STEPS },
	{ id: 'velocity', name: 'Vélocité +2', desc: 'Projectiles plus rapides', cost: 8,
		apply: (wp) => (wp.projectileSpeed = Math.min(MAX_PROJECTILE_SPEED, wp.projectileSpeed + 2)),
		available: (wp) => wp.projectileSpeed < MAX_PROJECTILE_SPEED },
	{ id: 'scope', name: 'Optique +90', desc: 'Ouvre le feu de plus loin', cost: 8,
		apply: (wp) => (wp.attackRange = Math.min(MAX_ATTACK_RANGE, wp.attackRange + RANGE_STEP)),
		available: (wp) => wp.attackRange < MAX_ATTACK_RANGE },
	{ id: 'multi', name: 'Multi-Shot +1', desc: '+1 projectile (disperse plus)', cost: 18,
		apply: (wp) => wp.projectileCount < MAX_PROJECTILES && wp.projectileCount++,
		available: (wp) => wp.projectileCount < MAX_PROJECTILES },
	{ id: 'power', name: 'Power Shot +1', desc: '+1 dégât par tir', cost: 12,
		apply: (wp) => wp.damage++, available: () => true },
	{ id: 'focus', name: 'Focus', desc: 'Dispersion ÷2', cost: 14,
		apply: (wp) => (wp.spread = Math.max(MIN_SPREAD, wp.spread * 0.5)),
		available: (wp) => wp.spread > MIN_SPREAD + 0.001 }
]

interface PowerShopTpl {
	id: string
	name: string
	desc: string
	cost: number
	apply: (pw: Power) => void
	available: (pw: Power) => boolean
}

// Per-power purchases. Damage/radius offers gate themselves out for the dash (it has neither),
// so a dash only ever sees Recharge.
// prettier-ignore
const POWER_SHOP: PowerShopTpl[] = [
	{ id: 'cd', name: 'Recharge -15%', desc: 'Cooldown réduit', cost: 14,
		apply: (pw) => (pw.cooldownSteps = Math.max(MIN_POWER_COOLDOWN, Math.round(pw.cooldownSteps * 0.85))),
		available: (pw) => pw.cooldownSteps > MIN_POWER_COOLDOWN },
	{ id: 'dmg', name: 'Dégâts +2', desc: 'Souffle plus puissant', cost: 12,
		apply: (pw) => (pw.damage += 2), available: (pw) => pw.damage > 0 },
	{ id: 'radius', name: 'Rayon +30', desc: "Zone d'effet élargie", cost: 12,
		apply: (pw) => (pw.radius += 30), available: (pw) => pw.radius > 0 }
]

// A purchasable offer bound to a concrete weapon/power. `kind` drives the card accent.
export interface ShopOffer {
	id: string
	name: string
	desc: string
	cost: number
	kind: 'weapon' | 'power'
	apply: () => void
	available: () => boolean
}

// Every offer applicable to the player's held weapons + power (capped ones drop out via each
// template's `available`). Sampled by rollShopOffers.
const buildShopCandidates = (w: GameWorld): ShopOffer[] => {
	const out: ShopOffer[] = []
	w.player.weapons.forEach((wp, i) => {
		for (const t of WEAPON_SHOP) {
			if (!t.available(wp)) continue
			out.push({
				id: `w${i}:${t.id}`,
				name: `${wp.type.name} · ${t.name}`,
				desc: t.desc,
				cost: t.cost,
				kind: 'weapon',
				apply: () => t.apply(wp),
				available: () => t.available(wp)
			})
		}
	})
	const pw = w.player.power
	if (pw) {
		for (const t of POWER_SHOP) {
			if (!t.available(pw)) continue
			out.push({
				id: `p:${t.id}`,
				name: `${pw.type.name} · ${t.name}`,
				desc: t.desc,
				cost: t.cost,
				kind: 'power',
				apply: () => t.apply(pw),
				available: () => t.available(pw)
			})
		}
	}
	return out
}

// Draw `count` distinct shop offers (uniform random), skipping any id in `exclude` — stocks the
// shop and refills a single slot after a purchase (excluding visible slots to avoid duplicates).
export const rollShopOffers = (
	w: GameWorld,
	count: number,
	exclude: readonly string[] = []
): ShopOffer[] => {
	const pool = buildShopCandidates(w).filter((o) => !exclude.includes(o.id))
	const picks: ShopOffer[] = []
	const n = Math.min(count, pool.length)
	for (let k = 0; k < n; k++) {
		const idx = Math.floor(Math.random() * pool.length)
		picks.push(pool[idx])
		pool.splice(idx, 1)
	}
	return picks
}
