import type { Intent } from './physics'

// Keyboard state. Presses that must act once (jump, power) are latched until the sim consumes them.
export const keys = {
	left: false,
	right: false,
	up: false,
	down: false,
	jump: false, // one-shot: set on a W press, consumed by playerIntent()
	power: false, // one-shot: set on an S press, consumed by GameWorld.updatePower
	onkeydown: (e: KeyboardEvent) => {
		switch (e.code) {
			case 'KeyA':
				keys.left = true
				break
			case 'KeyD':
				keys.right = true
				break
			case 'KeyW':
				// Initial press only: OS key-repeat would burn the double jump instantly.
				if (!keys.up) keys.jump = true
				keys.up = true
				break
			case 'KeyS':
				if (!keys.down) keys.power = true
				keys.down = true
				break
		}
	},
	onkeyup: (e: KeyboardEvent) => {
		switch (e.code) {
			case 'KeyA':
				keys.left = false
				break
			case 'KeyD':
				keys.right = false
				break
			case 'KeyW':
				keys.up = false
				break
			case 'KeyS':
				keys.down = false
				break
		}
	},
	// The window loses focus: key-ups never arrive, so release everything.
	reset: () => {
		keys.left = false
		keys.right = false
		keys.up = false
		keys.down = false
		keys.jump = false
		keys.power = false
	}
}

// This step's player intent. Consumes the jump press.
export function playerIntent(): Intent {
	const intent = {
		move: keys.right ? 1 : keys.left ? -1 : 0,
		jump: keys.jump,
		thrust: keys.up
	}
	keys.jump = false
	return intent
}
