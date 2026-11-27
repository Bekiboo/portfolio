import type { Platform } from '../entities/Platform'
import { collision, GRAVITY, type Bounds } from './utils'

// Anything that walks and falls: the player and ground enemies.
export interface Body {
	pos: { x: number; y: number }
	prevPos: { x: number; y: number } // position before this step (render interpolation, landing test)
	velocity: { x: number; y: number }
	width: number
	height: number
	grounded: boolean
}

// What a body wants to do this step: from the keyboard for the player, from its AI for an enemy.
export interface Intent {
	move: number // horizontal speed as a multiple of the body's own speed (-1 left … 1 right)
	jump: boolean // pressed this step
	thrust: boolean // jet-pack: jump held
}

export const NO_INTENT: Intent = { move: 0, jump: false, thrust: false }

export interface StepOptions {
	// Solid bodies stop at platform sides and world edges, bump their head and step up low ledges.
	// Non-solid bodies cross platforms sideways and only land on tops (enemies today).
	solid: boolean
	fallCap?: number // max fall speed this step (wall slide, jet-pack glide)
}

export interface Contacts {
	wall: -1 | 0 | 1 // side a wall was hit on this step
}

const STEP_UP = 20 // a grounded solid body climbs onto ledges at most this high
// Feet may already be this far into a top and still count as landing from above. Without the
// check, a body moving up through a platform (jump, head bounce) would snap on top of it.
const LAND_TOLERANCE = 12

// One physics step. The caller snapshots prevPos and sets velocity.x first.
export function stepBody(
	b: Body,
	platforms: Platform[],
	bounds: Bounds,
	dt: number,
	opts: StepOptions
): Contacts {
	const contacts: Contacts = { wall: 0 }
	b.pos.x += b.velocity.x * dt
	if (opts.solid) collideSides(b, platforms, contacts)

	if (opts.fallCap !== undefined && b.velocity.y > opts.fallCap) b.velocity.y = opts.fallCap
	b.pos.y += b.velocity.y * dt
	b.velocity.y += GRAVITY

	// Airborne until a landing proves otherwise, so walking off a ledge counts as a fall.
	b.grounded = false
	collideTopsAndHeads(b, platforms, opts.solid)
	keepInBounds(b, bounds, opts.solid, contacts)
	// Standing flush on a surface isn't an overlap, so the checks above miss it every other step.
	if (!b.grounded && b.velocity.y >= 0 && feetOnSurface(b, platforms, bounds)) land(b, b.pos.y)
	return contacts
}

function land(b: Body, y: number) {
	b.pos.y = y
	b.velocity.y = 0
	b.grounded = true
}

function collideSides(b: Body, platforms: Platform[], contacts: Contacts) {
	for (const p of platforms) {
		if (!collision({ left: b.pos.x, top: b.pos.y, width: b.width, height: b.height }, p)) continue
		const feet = b.pos.y + b.height
		// Step up onto a low ledge, only while grounded. Mid-air, landing is the vertical check's
		// job; running this there snapped bodies onto ledge edges.
		if (b.grounded && feet > p.top && feet - p.top <= STEP_UP) {
			land(b, p.top - b.height)
			return
		}
		if (b.velocity.x > 0) {
			b.pos.x = p.left - b.width
			contacts.wall = 1
		} else if (b.velocity.x < 0) {
			b.pos.x = p.left + p.width
			contacts.wall = -1
		} else continue
		b.velocity.x = 0
		return
	}
}

function collideTopsAndHeads(b: Body, platforms: Platform[], solid: boolean) {
	for (const p of platforms) {
		if (!collision({ left: b.pos.x, top: b.pos.y, width: b.width, height: b.height }, p)) continue
		if (b.velocity.y > 0 && b.prevPos.y + b.height <= p.top + LAND_TOLERANCE) {
			land(b, p.top - b.height)
			return
		}
		if (solid && b.velocity.y < 0) {
			b.velocity.y *= -0.6 // head bounce
			b.pos.y = p.top + p.height
			return
		}
	}
}

function keepInBounds(b: Body, bounds: Bounds, solid: boolean, contacts: Contacts) {
	if (b.pos.y + b.height > bounds.height) land(b, bounds.height - b.height)
	if (!solid) return // enemies enter from beyond the side edges
	if (b.pos.x < 0) {
		b.pos.x = 0
		contacts.wall = -1
	} else if (b.pos.x + b.width > bounds.width) {
		b.pos.x = bounds.width - b.width
		contacts.wall = 1
	}
	if (b.pos.y < 0) {
		b.velocity.y *= -0.6
		b.pos.y = 0
	}
}

function feetOnSurface(b: Body, platforms: Platform[], bounds: Bounds) {
	const feet = b.pos.y + b.height
	if (feet >= bounds.height - 0.5) return true
	return platforms.some(
		(p) => Math.abs(feet - p.top) <= 0.5 && b.pos.x + b.width > p.left && b.pos.x < p.left + p.width
	)
}
