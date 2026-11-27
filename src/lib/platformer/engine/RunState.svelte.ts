import { CHARACTERS } from '../content/characters'
import type { ItemInstance } from '../content/items'
import {
	BASE_INVULN,
	BASE_MAGNET,
	BASE_REROLLS,
	BASE_SHIELD_MAX,
	BASE_SHIELD_REGEN
} from '../content/upgrades'

// XP to go from `lvl` to the next: 8, then ×1.4 per level. Level-ups pause the fight, so they
// should stay rare.
export const levelReq = (lvl: number) => Math.round(8 * Math.pow(1.4, lvl - 1))

// Everything that belongs to one run. A new run gets a new RunState, so there is nothing to reset
// by hand. Player position, weapons and power live on Player.
export class RunState {
	// --- Progress (the game-over card reads these, hence reactive) ---
	hp = $state(CHARACTERS.punk.maxHp)
	maxHp = $state(CHARACTERS.punk.maxHp)
	score = $state(0)
	wave = $state(1)
	xp = $state(0) // run total
	level = $state(1)
	levelXp = $state(0) // progress toward the next level
	levelXpNeeded = $state(levelReq(1))
	credits = $state(0) // shop currency

	// --- Character-wide stats, raised by XP picks and items ---
	invulnSteps = BASE_INVULN // i-frames granted by a hit
	magnetRadius = BASE_MAGNET
	xpMul = 1 // XP banked per gem
	regenPerStep = 0 // HP healed per physics step
	regenAccum = 0 // fractional HP carried between steps
	bonusDamage = 0 // flat damage added to every hit
	critChance = 0 // 0..1, a crit deals CRIT_MULT× damage
	dodgeChance = 0 // 0..1, ignore an incoming hit
	armorReduction = 0 // fraction of incoming damage prevented (at least 1 still lands)
	lifeStealChance = 0 // 0..1, a damaging hit heals 1 HP
	rangeBonus = 0 // px added to bolt/lob weapons' range
	fireRateMul = 1 // multiplies each weapon's fireSteps (<1 = faster)
	luck = 0 // crate/med-kit drop chances scale by (1 + luck)
	items: ItemInstance[] = []

	// --- Shield: each charge absorbs one hit; one regens every shieldRegenSteps out of combat ---
	shieldMax = BASE_SHIELD_MAX
	shieldCharges = BASE_SHIELD_MAX
	shieldRegenSteps = BASE_SHIELD_REGEN
	shieldRegenTimer = 0 // steps since the last hit or regen
	shieldFlash = 0 // steps left on the absorb/break ring
	shieldFlashBig = false // was the last flash a full break?

	// --- Level-up picks ---
	rerolls = $state(BASE_REROLLS)
	pendingLevelUps = 0
	weaponMilestoneDone = false // the 2nd-weapon card appears once per run
	powerMilestoneDone = false // the power card appears once per run

	// --- Wave timing ---
	// combat: enemies spawn until the wave timer runs out. intermission: field cleared, the player
	// walks back to the pedestal, where the shop opens.
	wavePhase: 'combat' | 'intermission' = 'combat'
	waveTimer = 0 // ms into the current combat phase
	spawnTimer = 0 // ms since the last spawn tick
	invuln = 0 // i-frames left

	// Bank `value` XP; returns how many level-ups it triggered.
	addXp(value: number): number {
		this.xp += value
		this.levelXp += value
		let ups = 0
		while (this.levelXp >= this.levelXpNeeded) {
			this.levelXp -= this.levelXpNeeded
			this.level++
			this.levelXpNeeded = levelReq(this.level)
			ups++
		}
		return ups
	}

	heal(amount: number) {
		this.hp = Math.min(this.maxHp, this.hp + amount)
	}

	get fullHp() {
		return this.hp >= this.maxHp
	}
}
