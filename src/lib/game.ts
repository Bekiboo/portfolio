import { writable, get } from 'svelte/store'
import type { WeaponKind } from '../routes/platformer-logic/weaponTypes'

// App-level game state, shared with the portfolio (layout, Start button). The run itself lives in
// GameWorld (RunState).

export type GameStatus = 'idle' | 'entering' | 'playing' | 'over'

// idle: nothing running · entering: the portfolio slides out and the character falls into the
// arena · playing: active run · over: game-over screen.
export const gameStatus = writable<GameStatus>('idle')

// Pause menu: freezes the sim and shows a Continue/Quit modal. The run stays 'playing' underneath.
export const paused = writable(false)

// Starting-weapon picker, opened by GameWorld once the character has landed in the arena.
export const startingWeapon = writable<WeaponKind>('pistol')
export const weaponSelectOpen = writable(false)

/** Start button / Restart: hide the portfolio and drop the character into the arena. */
export function requestLaunch() {
	weaponSelectOpen.set(false)
	gameStatus.set('entering')
}

export function openWeaponSelect() {
	weaponSelectOpen.set(true)
}

/** Dismiss the picker without starting: back to the portfolio. */
export function cancelLaunch() {
	weaponSelectOpen.set(false)
	if (get(gameStatus) === 'entering') gameStatus.set('idle')
}

/** Commit the chosen starter and begin the run. */
export function launchWith(kind: WeaponKind) {
	startingWeapon.set(kind)
	weaponSelectOpen.set(false)
	paused.set(false)
	gameStatus.set('playing')
}

/** Open the pause menu. No-op unless a run is active. */
export function pauseGame() {
	if (get(gameStatus) === 'playing') paused.set(true)
}

export function resumeGame() {
	paused.set(false)
}

/** Quit → back to the portfolio. */
export function stopRun() {
	paused.set(false)
	gameStatus.set('idle')
}

/** Player died → game-over screen. */
export function gameOver() {
	paused.set(false)
	gameStatus.set('over')
}
