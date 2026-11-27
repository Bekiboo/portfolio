import { effectsStore } from '../pools'
import { Effect } from './Effect'
import type { Platform } from './Platform'
import { stepBody, type Intent } from '../engine/physics'
import { keys } from '../engine/controller'
import { CHARACTERS, type CharacterType } from '../content/characters'
import { Weapon } from './Weapon'
import type { WeaponKind } from '../content/weaponTypes'
import { Power } from './Power'
import type { PowerKind } from '../content/powerTypes'
import { getSprite, hasSprite, lerpPos, type Bounds } from '../engine/utils'
import { BASE_JUMP } from '../content/upgrades'

export const MAX_WEAPONS = 2

// Wall-jump feel (gated behind the `canWallJump` unlock): cling to a vertical surface, then kick off
// it. Purely additive — none of this fires until the relic flips `canWallJump`.
const WALL_SLIDE_MAX = 2.5 // capped fall speed while pressed to a wall (turns a fall into a slide)
const WALL_COYOTE = 6 // steps a wall contact stays valid after leaving it (forgiving kick window)
const WALL_KICK_VX = 6 // horizontal push away from the wall on a wall jump
const WALL_KICK_STEPS = 12 // steps that push is committed, so you can't instantly re-cling

// Jet-pack feel (gated behind `hasJetpack`): hold W in the air to thrust off a fuel reserve that
// drains while thrusting and refills on the ground.
const JET_MAX = 80 // fuel reserve, in thrust-steps (~1.3s of continuous burn at 60Hz)
const JET_THRUST = 0.5 // upward accel/step while thrusting (> GRAVITY 0.33 → a net climb)
const JET_VMAX = 6 // cap on CLIMB speed while thrusting — hold W and you climb like before
const JET_FALL_MAX = 3.6 // capped FALL speed during the brief post-thrust glide (what makes tap-to-hover work)
const JET_GLIDE_STEPS = 14 // steps the gentle glide lingers after a thrust; spamming W refreshes it → hover
const JET_REGEN = 0.4 // fuel refilled per step whenever NOT thrusting — slow (~3.3s), can't sustain flight

// Jet-pack exhaust: the flamethrower's pixel-ember look (Weapon.#drawFlame), but blue and small —
// a short downward burst from the feet while thrusting.
const JET_PX = 2 // pixel grid embers snap to (smaller than the flamethrower's 3)
const JET_DRAG = 0.9 // per-step speed decay (punchier/shorter than the flamethrower's 0.99)
const JET_FLAME_MAX = 60 // hard cap on live exhaust embers
const JET_PALETTE = ['#eaf6ff', '#b3e2ff', '#66c6ff', '#2f9bff', '#1e5fd0', '#153b86'] // hot → cool blue
type JetEmber = {
	x: number
	y: number
	vx: number
	vy: number
	life: number
	max: number
	cells: number
}

export class Player {
	character = 'punk' // sprite-sheet key (set from the active character's `sprite`)
	cfg: CharacterType = CHARACTERS.punk // active character config (base stats + attack style)
	pos: { x: number; y: number }
	prevPos: { x: number; y: number } // position before the last physics step (for render interpolation)
	velocity: { x: number; y: number }
	height = 80
	width = 48
	speed = 5
	image!: HTMLImageElement
	maxFrame!: number // set by applyCharacter()/#playerSprite() from the active sheet
	ticksPerFrame!: number // set by applyCharacter()/#playerSprite() from the active sheet
	frame = 1
	ticksCount = 0
	direction = 'right'
	// Held weapons (up to MAX_WEAPONS), added only through grantWeapon. Each owns its aim, cadence
	// and upgradeable stats and fires at the nearest enemy to its own muzzle; GameWorld drives them.
	weapons: Weapon[] = []
	// Special power (touche S), at most one. Null until granted at a level milestone; GameWorld
	// ticks its cooldown and dispatches its effect. Reset by applyCharacter.
	power: Power | null = null
	// Dash motion state: while dashSteps > 0, horizontal velocity is forced to dashVX and movement
	// keys ignored, so the burst can't be steered or cancelled.
	dashSteps = 0
	dashVX = 0
	// True during a 'slam' plunge — GameWorld watches for the landing to fire the shockwave.
	slamming = false
	jumpStrength = BASE_JUMP // upward jump velocity (Spring upgrade raises it)
	grounded = false
	jumpAvailable = 2
	// Wall-jump state (all inert unless the relic sets `canWallJump`). Cleared each run by resetMobility.
	canWallJump = false
	wallDir: -1 | 0 | 1 = 0 // side a wall is on (-1 left / +1 right); set on contact, decays via coyote
	wallCoyote = 0 // steps the current wallDir stays valid after the last contact
	kickVX = 0 // committed horizontal velocity of a wall kick (like dashVX, but no i-frames)
	kickSteps = 0 // steps the wall kick stays committed
	// Jet-pack state (inert unless the relic sets `hasJetpack`). Cleared each run by resetMobility.
	hasJetpack = false
	jetFuel = 0 // remaining thrust-steps in the reserve (0..JET_MAX)
	jetGlide = 0 // steps of gentle-glide left after a thrust (0 = normal fall); refreshed each thrust
	#jetEmbers: JetEmber[] = [] // live exhaust embers (world space); emitted while thrusting, linger after

	// Fuel fraction for the HUD gauge, or null when no jet-pack is held (hides the gauge).
	get jetGauge(): number | null {
		return this.hasJetpack ? this.jetFuel / JET_MAX : null
	}

	// Grant the jet-pack (relic onAcquire) with a full reserve so it's usable right away.
	grantJetpack() {
		this.hasJetpack = true
		this.jetFuel = JET_MAX
	}

	// Run start: drop the shop-bought mobility (wall jump, jet-pack) and any motion left over.
	resetMobility() {
		this.canWallJump = false
		this.wallDir = 0
		this.wallCoyote = 0
		this.kickSteps = 0
		this.hasJetpack = false
		this.jetFuel = 0
		this.jetGlide = 0
		this.#jetEmbers.length = 0
	}

	constructor(pos: { x: number; y: number }) {
		this.pos = pos
		this.prevPos = { x: pos.x, y: pos.y }
		this.velocity = {
			x: 0,
			y: 1
		}
		this.applyCharacter(this.cfg) // load the default (punk) sprite + config
	}

	// Fresh run: the character's base stats, one starting weapon, no power or mobility items.
	// Position is kept (the character has already fallen into the arena).
	startRun(cfg: CharacterType, weapon: WeaponKind) {
		this.applyCharacter(cfg)
		this.weapons = []
		this.grantWeapon(weapon)
		this.speed = cfg.speed
		this.jumpStrength = BASE_JUMP
		this.resetMobility()
	}

	// Swap the sprite sheet and config for a character.
	applyCharacter(cfg: CharacterType) {
		this.cfg = cfg
		this.character = cfg.sprite
		const sprite = getSprite(this.character, 'idle')
		this.image = sprite.img
		this.ticksPerFrame = sprite.speed || 5
		this.maxFrame = sprite.frames ?? 0
		this.frame = 1
		this.weapons = []
		for (const kind of cfg.weapons) this.grantWeapon(kind)
		this.power = null // no innate power in v1; earned at a level milestone
		this.dashSteps = 0
		this.slamming = false
		this.#jetEmbers.length = 0
	}

	get canTakeWeapon() {
		return this.weapons.length < MAX_WEAPONS
	}

	// The one way to give the player a weapon (run start, level milestone, later drops). Held
	// weapons keep their upgrades. Returns false when the hands are full.
	grantWeapon(kind: WeaponKind): boolean {
		if (!this.canTakeWeapon) return false
		this.weapons.push(new Weapon(kind, 'center'))
		// One weapon rides centred; a pair splits left/right.
		if (this.weapons.length === 2) {
			this.weapons[0].side = 'left'
			this.weapons[1].side = 'right'
		}
		return true
	}

	// Grant the special power. Replaces any current one.
	equipPower(kind: PowerKind) {
		this.power = new Power(kind)
	}

	// Begin a dash: `vx` px/step for `steps` steps (GameWorld grants the i-frames). Faces the dash.
	startDash(vx: number, steps: number) {
		this.dashVX = vx
		this.dashSteps = steps
		this.direction = vx < 0 ? 'left' : 'right'
		effectsStore.add(new Effect({ x: this.pos.x, y: this.pos.y + 48 }, 'smoke_12'))
	}

	// Begin a slam: plunge straight down at `speed`; GameWorld fires the shockwave on landing.
	startSlam(speed: number) {
		this.velocity.y = speed
		this.slamming = true
		this.grounded = false
	}

	update(bounds: Bounds, intent: Intent, platforms: Platform[], deltaTime: number) {
		this.prevPos.x = this.pos.x
		this.prevPos.y = this.pos.y
		if (intent.jump) this.jump()
		this.velocity.x = this.#horizontalVelocity(intent)
		this.#applyJetpack(intent.thrust)
		const contacts = stepBody(this, platforms, bounds, deltaTime, {
			solid: true,
			fallCap: this.#fallCap()
		})
		if (this.grounded) {
			this.jumpAvailable = 2
			this.wallDir = 0
			this.wallCoyote = 0
		} else if (contacts.wall && this.canWallJump) {
			this.#touchWall(contacts.wall)
		} else if (this.wallCoyote > 0 && --this.wallCoyote === 0) {
			this.wallDir = 0
		}
		this.#pickAnimation(intent)
		this.#animate(deltaTime)
		this.#tickJetFlame()
	}

	// A dash or wall kick holds its own velocity until it ends; otherwise walk where intended.
	#horizontalVelocity(intent: Intent) {
		if (this.dashSteps > 0) {
			this.dashSteps--
			return this.dashVX
		}
		if (this.kickSteps > 0) {
			this.kickSteps--
			return this.kickVX
		}
		if (intent.move) this.direction = intent.move < 0 ? 'left' : 'right'
		return intent.move * this.speed
	}

	// Pressed to a wall, a fall becomes a slow slide. Shortly after a jet-pack thrust the fall is
	// capped too, so tapping W hovers (not during a slam, so it still hits hard).
	#fallCap() {
		let cap = Infinity
		if (this.canWallJump && this.wallDir !== 0) cap = WALL_SLIDE_MAX
		if (this.jetGlide > 0 && !this.slamming) cap = Math.min(cap, JET_FALL_MAX)
		return cap
	}

	// `blinkHidden` hides only the body + gun sprite for one i-frame flash; continuous-weapon FX
	// (flame embers, laser) still render so a hit doesn't strobe the flamethrower.
	draw(ctx: CanvasRenderingContext2D, alpha = 1, blinkHidden = false) {
		// Interpolate between the last two physics steps so motion stays smooth at refresh rate.
		const { x, y } = lerpPos(this, alpha)
		// Guns draw behind the body. attackStyle seam kept for when melee classes return (Punk is
		// always ranged today).
		if (this.cfg.attackStyle === 'ranged') {
			for (const weapon of this.weapons) weapon.draw(ctx, x, y, this, blinkHidden)
		}
		this.#drawJetFlame(ctx) // continuous FX: ignores the i-frame blink so a hit doesn't strobe it
		if (!blinkHidden) this.#drawCharacter(ctx, x, y)
	}

	#drawCharacter(ctx: CanvasRenderingContext2D, x: number, y: number) {
		if (this.direction === 'right') {
			ctx.drawImage(
				this.image,
				(this.frame - 1) * this.width,
				8,
				this.width,
				this.height,
				x,
				y,
				this.width * 2,
				this.height * 2
			)
		} else {
			ctx.save()
			ctx.translate(x + this.width, y)
			ctx.scale(-1, 1)
			ctx.drawImage(
				this.image,
				(this.frame - 1) * this.width,
				8,
				this.width,
				this.height,
				0,
				0,
				this.width * 2,
				this.height * 2
			)
			ctx.restore()
		}
	}

	#animate(deltaTime: number) {
		this.ticksCount += deltaTime
		if (this.ticksCount > this.ticksPerFrame) {
			this.ticksCount = 0
			if (this.frame < this.maxFrame) {
				this.frame++
			} else {
				this.frame = 1
			}
		}
	}

	#playerSprite(animation: string) {
		// A class missing this animation keeps its current sprite instead of crashing.
		if (!hasSprite(this.character, animation)) return
		const sprite = getSprite(this.character, animation)
		this.image = sprite.img
		this.ticksPerFrame = sprite.speed || 5
		this.maxFrame = sprite.frames ?? 0
		if (this.frame > this.maxFrame) this.frame = 1
	}

	#pickAnimation(intent: Intent) {
		if (this.dashSteps > 0 || this.kickSteps > 0) return
		if (intent.move && !this.velocity.y) this.#playerSprite('run')
		if (!intent.move && !intent.thrust && !keys.down) this.#playerSprite('idle')
	}

	jump() {
		// Wall jump has priority: on a wall (airborne), kick off it and KEEP the double-jump charge
		// (which only refills on the ground) — so the air jump stays in reserve for after the kick.
		if (!this.grounded && this.canWallJump && this.wallDir !== 0) {
			this.#wallJump()
			return
		}
		// No wall: out of air jumps → nothing; else spend a jump (grounded refills, airborne uses one).
		if (!this.grounded && this.jumpAvailable <= 0) return
		if (this.grounded) {
			this.jumpAvailable = 2
		} else {
			this.jumpAvailable = 1
			effectsStore.add(new Effect({ x: this.pos.x, y: this.pos.y + 48 }, 'smoke_12'))
		}

		if (this.velocity.y > 1) {
			effectsStore.add(new Effect({ x: this.pos.x, y: this.pos.y + 48 }, 'smoke_12'))
		}
		this.#playerSprite('jump')
		this.velocity.y = -this.jumpStrength
		this.grounded = false
		this.jumpAvailable--
	}

	// Register contact with a vertical surface on side `dir` (-1 wall on the left, +1 on the right),
	// refreshing the coyote window so the kick stays available for a few steps after leaving it.
	#touchWall(dir: -1 | 1) {
		this.wallDir = dir
		this.wallCoyote = WALL_COYOTE
	}

	// Kick up and away from a clung wall. The committed horizontal burst (kickVX/kickSteps, like a
	// mini-dash) stops an instant re-cling; the kick IS the jump, so no free double-jump follows.
	#wallJump() {
		this.direction = this.wallDir < 0 ? 'right' : 'left' // face away from the wall
		this.velocity.y = -this.jumpStrength
		this.kickVX = -this.wallDir * WALL_KICK_VX // wall on left → kick right, and vice-versa
		this.kickSteps = WALL_KICK_STEPS
		// Note: jumpAvailable is left untouched — the wall jump doesn't spend the double-jump charge.
		this.wallDir = 0
		this.wallCoyote = 0
		this.grounded = false
		this.#playerSprite('jump')
		effectsStore.add(new Effect({ x: this.pos.x, y: this.pos.y + 40 }, 'smoke_12'))
	}

	// Jet-pack thrust: hold W in the air to burn fuel for upward accel (capped climb). On the ground
	// the reserve refills. Suppressed mid-dash/kick so it can't warp those committed bursts.
	#applyJetpack(held: boolean) {
		if (!this.hasJetpack) return
		const thrusting =
			!this.grounded && held && this.jetFuel > 0 && this.dashSteps <= 0 && this.kickSteps <= 0
		if (thrusting) {
			// Accelerate up to the climb cap, but NEVER drag down a faster rise (a fresh jump) — so a tap
			// off the ground still jumps full-height. Refresh the glide so releasing settles gently and
			// spamming W hovers; holding just keeps climbing.
			if (this.velocity.y > -JET_VMAX) {
				this.velocity.y = Math.max(this.velocity.y - JET_THRUST, -JET_VMAX)
			}
			this.jetFuel--
			this.jetGlide = JET_GLIDE_STEPS
			this.#emitJetFlame()
			return
		}
		// Not thrusting → the glide decays (→ normal fall once spent), and the reserve refills anywhere
		// but slowly (can't sustain flight, so you still have to set down now and then to top it up).
		if (this.jetGlide > 0) this.jetGlide--
		this.jetFuel = Math.min(JET_MAX, this.jetFuel + JET_REGEN)
	}

	// Spit a few blue exhaust embers straight down from the feet each thrust step.
	#emitJetFlame() {
		const embers = this.#jetEmbers
		if (embers.length >= JET_FLAME_MAX) return
		const ox = this.pos.x + this.width / 2
		const oy = this.pos.y + this.height
		const count = 2 + Math.floor(Math.random() * 2)
		for (let i = 0; i < count && embers.length < JET_FLAME_MAX; i++) {
			const a = Math.PI / 2 + (Math.random() * 2 - 1) * 0.38 // downward, slight spread
			const s = 2.4 + Math.random() * 1.6
			const max = Math.round(6 + Math.random() * 7) // 6..13 steps of life (short)
			embers.push({
				x: ox + (Math.random() * 2 - 1) * 5,
				y: oy,
				vx: Math.cos(a) * s,
				vy: Math.sin(a) * s,
				life: max,
				max,
				cells: 1 + Math.floor(Math.random() * 2)
			})
		}
	}

	// Move the exhaust embers one step; they keep going after the thrust stops.
	#tickJetFlame() {
		const embers = this.#jetEmbers
		for (let i = embers.length - 1; i >= 0; i--) {
			const e = embers[i]
			e.x += e.vx
			e.y += e.vy
			e.vx = e.vx * JET_DRAG + (Math.random() - 0.5) * 0.2 // decay + a little waver
			e.vy *= JET_DRAG
			if (--e.life <= 0) embers.splice(i, 1)
		}
	}

	// Exhaust embers (world space, additive, pixel-snapped): the flamethrower look, blue and small.
	#drawJetFlame(ctx: CanvasRenderingContext2D) {
		const embers = this.#jetEmbers
		if (!embers.length) return
		const px = JET_PX
		ctx.save()
		ctx.globalCompositeOperation = 'lighter'
		for (const e of embers) {
			const t = e.life / e.max // 1 = fresh & hot, 0 = spent
			const color =
				JET_PALETTE[Math.min(JET_PALETTE.length - 1, Math.floor((1 - t) * JET_PALETTE.length))]
			const sz = Math.max(px, Math.round(e.cells * (0.4 + t * 0.6)) * px) // shrinks as it cools
			ctx.globalAlpha = (t < 0.4 ? t / 0.4 : 1) * 0.8 // fade out over the last stretch of life
			ctx.fillStyle = color
			const left = Math.round((e.x - sz / 2) / px) * px // snap to the pixel grid
			const top = Math.round((e.y - sz / 2) / px) * px
			ctx.fillRect(left, top, sz, sz)
		}
		ctx.restore()
	}
}
