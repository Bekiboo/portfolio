// Player-character registry: base stats, sprite sheet and attackStyle. Only the Punk ships; the
// multi-class system is parked (see ROADMAP.md).

import type { WeaponKind } from './weaponTypes'

export type PlayerKind = 'punk'

// How a class deals damage (GameWorld.playerCombat). Only 'ranged' is wired.
export type AttackStyle = 'ranged' | 'melee' | 'deploy'

export interface CharacterType {
	kind: PlayerKind
	name: string // display name
	sprite: string // sprite-sheet key in spritesData
	attackStyle: AttackStyle // which combat system the loop dispatches
	// Body stats (firepower lives in the weapons). Player.startRun applies them; maxHp seeds
	// RunState.hp.
	maxHp: number
	speed: number // horizontal move speed
	// Weapons shown before a run starts (WEAPON_TYPES keys); the run itself starts with the
	// weapon picked in the start menu (Player.startRun).
	weapons: WeaponKind[]
}

// prettier-ignore
export const CHARACTERS: Record<PlayerKind, CharacterType> = {
	// Starts with a single Pistolet; a 2nd weapon is earned at a milestone
	// (WEAPON_MILESTONE_LEVEL in GameWorld).
	punk: {
		kind: 'punk', name: 'Punk', sprite: 'punk', attackStyle: 'ranged',
		maxHp: 10, speed: 5, weapons: ['pistol']
	}
}
