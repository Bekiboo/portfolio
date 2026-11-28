import { get } from 'svelte/store'
import { Platform } from '../entities/Platform'
import { Player } from '../entities/Player'
import { Enemy, SeparationGrid } from '../entities/Enemy'
import { Effect } from '../entities/Effect'
import { SpawnDirector } from './SpawnDirector'
import { CombatResolver } from './CombatResolver'
import { CHARACTERS } from '../content/characters'
import {
	effectsStore,
	enemiesStore,
	projectilesStore,
	xpGemsStore,
	bombsStore,
	grenadesStore,
	healthPacksStore,
	creditCratesStore,
	portalsStore
} from '../pools'
import { STEP_DELTA } from './utils'
import { keys, playerIntent } from './controller'
import {
	gameStatus,
	startingWeapon,
	stopRun,
	openWeaponSelect,
	paused as pausedStore,
	pauseGame,
	resumeGame,
	type GameStatus
} from '../game'
import { RunState } from './RunState.svelte'
import { PerfMeter, stressCount } from './stressTest'
import { waveDuration, waveDef, waveSpawnInterval } from '../content/waves'
import {
	drawHud,
	drawPowerHud,
	drawJetpackHud,
	drawWaveBanner,
	drawIntermissionPrompt,
	WAVE_BANNER_MS
} from '../render/hud'
import { nearestEnemy } from './los'
import type { Power } from '../entities/Power'
import {
	rollChoices,
	weaponChoices,
	powerChoices,
	rollShopOffers,
	type ShopOffer,
	MIN_FIRE_STEPS,
	type Upgrade
} from '../content/upgrades'
import { ItemInstance, rollItemOffers, type ItemType, type ItemOffer } from '../content/items'
import { ARENAS, instantiateArena, makeArenaBag, validateArena } from '../content/arenas'

// Fixed-timestep physics with render interpolation ("Fix Your Timestep"): sim advances in
// constant 60 Hz steps (deterministic, refresh-rate independent); draw() interpolates.
const FIXED_STEP = 1000 / 60 // physics tick length (ms); STEP_DELTA (= /12) lives in utils now
const MAX_FRAME_TIME = 100 // clamp accumulated time to avoid a spiral after the tab was hidden
const SPAWN_FLASH_MS = 260 // burst on the pedestal when the next wave launches
const INTERMISSION_MAGNET_MUL = 10 // pickup-radius boost during the rest so leftover gems get swept in
const WEAPON_MILESTONE_LEVEL = 3 // grants a 2nd weapon (special pick, not the shop)
const POWER_MILESTONE_LEVEL = 5 // grants a special power on the S key (special pick)
const DEV_START_LEVEL = 20 // dev builds start each run here, with random picks
const SHOP_SLOTS = 3 // weapon/power offers at the intermission shop
const ITEM_SLOTS = 3 // passive-item offers on the shop's second board
const ELITE_WAVE_INTERVAL = 5 // every Nth wave opens with a scaled-up elite miniboss
const ENTER_REVEAL_MIN_MS = 550 // reveal dwell before the weapon picker (lets slide-out + fall play)
const ENTER_REVEAL_MAX_MS = 2200 // hard cap so the picker always opens even if the fall is long

// World & camera: the arena is a WORLD larger than the viewport, scrolled by a loosely-following
// camera. Size is FIXED in world px so the map is viewport-independent; a floor multiple keeps it
// bigger than the viewport on huge monitors.
const WORLD_W = 2400 // fixed world width  (px)
const WORLD_H = 1200 // fixed world height (px)
const WORLD_MIN_VIEW_MUL = 1.12 // ...but never smaller than the view × this (huge-monitor safety)
// Fixed vertical field of view in world units: arena always shows VIEW_H world px tall regardless of
// window size or browser zoom — only the on-screen scale (viewScale) changes. Width follows aspect.
const VIEW_H = 760
// Camera softly recenters on the player at all times (no dead-zone) and leads the travel direction.
const CAM_LERP_X = 0.14 // horizontal easing toward the target (higher = snappier reaction)
const CAM_LERP_Y = 0.1 //  vertical easing (a touch gentler so jumps stay calm)
const CAM_LOOKAHEAD_X = 0.1 // lead the view this fraction of the viewport in the travel direction
const CAM_LEAD_EASE = 0.01 // how fast the look-ahead shifts in/out (and back to 0 when idle)
const CAM_BIAS_Y = 0.08 // downward bias so the ground below the player stays in view
// Parallax skyline (static/sprites/Background/{1..5}.png). Back→front: 1 = sky, 5 = nearest. `fx`/`fy`
// = how much each layer tracks the camera (0 = fixed, 1 = locked to the world); nearer moves more.
const BG_LAYERS = [
	{ file: '1', fx: 0.05, fy: 0.03 },
	{ file: '2', fx: 0.18, fy: 0.08 },
	{ file: '3', fx: 0.32, fy: 0.12 },
	{ file: '4', fx: 0.46, fy: 0.16 },
	{ file: '5', fx: 0.6, fy: 0.2 }
]
const BG_IMG_W = 576 // native size of every parallax layer (used to scale + tile them)
const BG_IMG_H = 324

// The mini-game: canvas, player, fixed-timestep loop and run-scoped upgrade state. GameWrapper
// mounts it and renders the modals from the reactive fields below.
export class GameWorld {
	// --- Rendering context (set on mount) ---
	private canvas!: HTMLCanvasElement
	ctx!: CanvasRenderingContext2D
	player!: Player
	// Both read shared run state (upgrade stats) back through `this`.
	private director = new SpawnDirector(this)
	private separationGrid = new SeparationGrid()
	private combat = new CombatResolver(this)

	// --- Timestep bookkeeping ---
	private lastTime = 0
	private accumulator = 0
	private rafId: number | null = null

	// Platforms are derived from DOM elements (move only on scroll/resize), so cache and recompute
	// lazily instead of every frame. collectPlatforms() merges these with the procedural ledges below.
	private platforms: Platform[] = []
	private platformsDirty = true
	private canvasDirty = true
	// Arena ledges, swapped each wave. Merged into `platforms` by collectPlatforms().
	proceduralPlatforms: Platform[] = []
	private arenaBag = makeArenaBag()

	// The current run. Replaced (not reset) when a new run starts; kept on game over for the card.
	run = $state.raw(new RunState())
	// Mirrors gameStatus; changePhase() runs the transition when they differ.
	private phase: GameStatus = 'idle'

	// --- Level-up pick state (read by the Svelte template, hence reactive) ---
	// gameStatus stays 'playing' during the pick; these freeze the sim and drive the modal.
	levelUpOpen = $state(false)
	choices = $state<Upgrade[]>([])
	// Special milestone card for the current pick ('weapon' = 2nd weapon, 'power' = special power);
	// the UI swaps its heading and hides the reroll. null = ordinary level-up roll.
	milestone = $state<'weapon' | 'power' | null>(null)

	// --- Intermission shop (read by the Svelte template, hence reactive) ---
	// Opens when the player reaches the pedestal during the rest; freezes the sim and offers
	// SHOP_SLOTS paid weapon/power upgrades, paid with run.credits.
	shopOpen = $state(false)
	shopOffers = $state<ShopOffer[]>([])

	// Passive items on the shop's second board (held items live in run.items).
	itemOffers = $state<ItemOffer[]>([])

	// Expanding blast rings (nova / slam shockwaves) — purely visual, aged by frameTime, drawn over
	// sprites. Off the entity pools since they never interact.
	shockRings: { x: number; y: number; max: number; t: number; color: string }[] = []

	// Floating damage numbers rising + fading over damaged enemies (crits bigger/amber). Purely
	// visual, aged by frameTime, capped so a big chain can't grow the array unbounded.
	damageNumbers: {
		x: number
		y: number
		vy: number
		t: number
		text: string
		color: string
		size: number
	}[] = []

	// Playfield is a WORLD larger than the viewport (recomputed on resize); entities confined to it,
	// not the canvas. cameraX/Y are the viewport's top-left in world space (0,0 = portfolio mode).
	world = { width: 0, height: 0 }
	// On-screen view: viewScale = device px per world unit (Cmd +/- only rescales); viewW/viewH are
	// world units visible (viewH fixed = VIEW_H, viewW follows aspect). Camera/parallax/HUD are view-space.
	private viewScale = 1
	private viewW = 0
	private viewH = VIEW_H
	private cameraX = 0
	private cameraY = 0
	private camLeadX = 0 // eased look-ahead offset (leads the view in the travel direction)
	private bgImages: HTMLImageElement[] = [] // parallax layers, lazy-loaded in mount()
	// Entry reveal ('entering'): the character falls into the arena, then the weapon picker opens.
	private enterTimer = 0
	private enterPickShown = false
	private dimAlpha = 0 // eased portfolio ↔ arena backdrop crossfade
	private waveBanner = 0 // ms remaining on the current banner
	private waveBannerLabel = '' // theme name shown on the current banner
	private promptTick = 0 // drives the pulsing "return to spawn" prompt
	private spawnFlash = 0 // ms remaining on the spawn burst when a wave launches

	// --- Lifecycle -----------------------------------------------------------
	mount(canvas: HTMLCanvasElement) {
		this.canvas = canvas
		this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D
		this.player = new Player({ x: 0, y: 0 })
		// Preload the parallax skyline layers.
		this.bgImages = BG_LAYERS.map((l) => {
			const img = new Image()
			img.src = `/sprites/Background/${l.file}.png`
			return img
		})
		this.spawnPlayerOnPedestal()
		this.rafId = requestAnimationFrame(this.animate) // Start the animation loop
	}

	destroy() {
		// Stop the loop so remounting (e.g. crossing the 1024px breakpoint) doesn't stack loops.
		if (this.rafId !== null) cancelAnimationFrame(this.rafId)
		this.clearAllPools()
	}

	// Empty every entity pool in one call. Guarded per-store so it's cheap to call every idle frame
	// (a store only fires its reactive update when it had contents).
	private clearAllPools() {
		if (enemiesStore.list.length) enemiesStore.clear()
		if (projectilesStore.list.length) projectilesStore.clear()
		if (xpGemsStore.list.length) xpGemsStore.clear()
		if (bombsStore.list.length) bombsStore.clear()
		if (grenadesStore.list.length) grenadesStore.clear()
		if (healthPacksStore.list.length) healthPacksStore.clear()
		if (creditCratesStore.list.length) creditCratesStore.clear()
		if (portalsStore.list.length) portalsStore.clear()
	}

	// Empty the field and close every overlay. Run on each phase change.
	private clearField() {
		this.clearAllPools()
		this.shockRings.length = 0
		this.damageNumbers.length = 0
		this.spawnFlash = 0
		this.waveBanner = 0
		this.levelUpOpen = false
		this.milestone = null
		this.shopOpen = false
		this.shopOffers = []
		this.itemOffers = []
		keys.power = false
	}

	private setArena(ledges: Platform[]) {
		this.proceduralPlatforms = ledges
		this.platformsDirty = true
	}

	// --- Input ----------------------------------------------------------------
	handleKeyDown(e: KeyboardEvent) {
		// Level-up pause: 1/2/3 pick, R rerolls, Escape quits; swallow the rest so movement
		// keys don't leak into the frozen sim.
		if (this.levelUpOpen) {
			if (e.code === 'Escape') stopRun()
			else if (e.code === 'Digit1' || e.code === 'Numpad1') this.chooseUpgrade(this.choices[0])
			else if (e.code === 'Digit2' || e.code === 'Numpad2') this.chooseUpgrade(this.choices[1])
			else if (e.code === 'Digit3' || e.code === 'Numpad3') this.chooseUpgrade(this.choices[2])
			else if (e.code === 'KeyR') this.reroll()
			return
		}
		// Shop open: 1/2/3 buy an offer, Enter/Escape launch the next wave; swallow the rest.
		if (this.shopOpen) {
			if (e.code === 'Enter' || e.code === 'Escape') this.launchFromShop()
			else if (e.code === 'Digit1' || e.code === 'Numpad1') this.buyOffer(this.shopOffers[0])
			else if (e.code === 'Digit2' || e.code === 'Numpad2') this.buyOffer(this.shopOffers[1])
			else if (e.code === 'Digit3' || e.code === 'Numpad3') this.buyOffer(this.shopOffers[2])
			// 4/5/6 buy from the item board (the second column of the shop overlay).
			else if (e.code === 'Digit4' || e.code === 'Numpad4') this.buyItem(this.itemOffers[0])
			else if (e.code === 'Digit5' || e.code === 'Numpad5') this.buyItem(this.itemOffers[1])
			else if (e.code === 'Digit6' || e.code === 'Numpad6') this.buyItem(this.itemOffers[2])
			return
		}
		// Pause menu open: Escape resumes; swallow movement keys (Continue/Quit buttons handle the rest).
		if (get(pausedStore)) {
			if (e.code === 'Escape') resumeGame()
			return
		}
		// Escape pauses an active run and dismisses game-over; everything else is movement.
		if (e.code === 'Escape') {
			const st = get(gameStatus)
			if (st === 'playing') pauseGame()
			else if (st === 'over') stopRun()
			return
		}
		keys.onkeydown(e)
	}

	handleKeyUp(e: KeyboardEvent) {
		keys.onkeyup(e)
	}

	handleBlur() {
		keys.reset()
	}

	// Platforms/canvas are cached; mark them stale on scroll/resize.
	markDirty = () => {
		this.platformsDirty = true
		this.canvasDirty = true
	}

	private resizeCanvas() {
		this.canvas.width = this.canvas.clientWidth
		this.canvas.height = this.canvas.clientHeight
		// Fixed vertical FOV: viewScale maps world units → device px, so resize/zoom just rescales the
		// same view. Width follows the aspect ratio.
		this.viewScale = (this.canvas.height || 1) / VIEW_H
		this.viewH = VIEW_H
		this.viewW = this.canvas.width / this.viewScale
		// Fixed world size, floored to stay bigger than the view on very wide screens.
		this.world.width = Math.max(WORLD_W, this.viewW * WORLD_MIN_VIEW_MUL)
		this.world.height = Math.max(WORLD_H, this.viewH * WORLD_MIN_VIEW_MUL)
		this.canvasDirty = false
	}

	private collectPlatforms() {
		this.platforms = []
		// Portfolio mode (idle) only: the CV's interactive elements are climbable platforms. Once a run
		// starts the arena is purely procedural, so skip the DOM platforms (also zero-rects while hidden).
		if (get(gameStatus) === 'idle') {
			const collidingElements = document.querySelectorAll('[data-colliding]')
			for (let i = 0; i < collidingElements.length; i++) {
				const el = collidingElements[i].getBoundingClientRect()
				this.platforms.push(new Platform(el.width, el.height, el.y, el.x)) // DOM: invisible
			}
		}
		for (const p of this.proceduralPlatforms) this.platforms.push(p) // arena: visible ledges
		this.platformsDirty = false
	}

	// Build the next arena's ledges from arenas.ts. `intro` forces the wave-1 layout; otherwise a
	// shuffle bag picks one (no immediate repeat, random mirror).
	private buildLayout(intro = false): Platform[] {
		const W = this.world.width
		const H = this.world.height
		const { arena, mirror } = intro
			? { arena: ARENAS[0], mirror: Math.random() < 0.5 }
			: this.arenaBag.next()
		const ledges = instantiateArena(arena, W, H, 20, mirror)
		if (import.meta.env.DEV) validateArena(ledges, W, H)
		return ledges
	}

	// Combat timer expired: clear the threats but keep pickups so the player can collect them on the
	// walk back to the shop.
	private enterIntermission() {
		this.run.wavePhase = 'intermission'
		for (const e of enemiesStore.list)
			effectsStore.add(new Effect({ x: e.pos.x, y: e.pos.y }, 'smoke_12'))
		enemiesStore.clear()
		projectilesStore.clear()
		bombsStore.clear()
		grenadesStore.clear()
		portalsStore.clear()
	}

	// Leaving the shop: swap in the next arena and start the next wave.
	private startNextWave() {
		const run = this.run
		run.wavePhase = 'combat'
		run.waveTimer = 0
		run.spawnTimer = 0
		run.wave++
		this.shopOpen = false
		this.spawnFlash = SPAWN_FLASH_MS
		this.setArena(this.buildLayout())
		this.showWaveBanner()
		const def = waveDef(run.wave)
		// Every Nth wave opens with a true ELITE (scaled-up miniboss, centre-stage); otherwise a themed
		// `eliteAtStart` trickles a normal miniboss in via a rift.
		if (run.wave % ELITE_WAVE_INTERVAL === 0) this.director.spawnElite(def.eliteAtStart ?? 'brute')
		else if (def.eliteAtStart) this.director.openPortalsForBatch([def.eliteAtStart])
		this.itemsOnWaveStart() // items may prime themselves at the top of a wave
	}

	private showWaveBanner() {
		this.waveBanner = WAVE_BANNER_MS
		this.waveBannerLabel = waveDef(this.run.wave).label
	}

	// Combat phase: advance rifts and the wave timer, spawn on the wave's cadence.
	private updateWave(frameTime: number) {
		const run = this.run
		if (run.wavePhase === 'intermission') return this.updateIntermission()
		this.director.updatePortals(frameTime)
		run.waveTimer += frameTime
		if (run.waveTimer >= waveDuration(run.wave)) return this.enterIntermission()
		run.spawnTimer += frameTime
		if (run.spawnTimer >= waveSpawnInterval(run.wave)) {
			this.director.spawnFromBudget()
			run.spawnTimer = 0
		}
	}

	// Advance the rest phase: once the player walks back onto the pedestal, open the shop (freezes the
	// sim). Buying + launching the next wave happen from the shop overlay.
	private updateIntermission() {
		this.promptTick++
		if (!this.shopOpen && this.atSpawn()) this.openShop()
	}

	// --- Intermission shop ----------------------------------------------------
	// Stock the shop from the player's current weapons/power and freeze the sim.
	private openShop() {
		this.shopOffers = rollShopOffers(this, SHOP_SLOTS)
		this.itemOffers = rollItemOffers(this, ITEM_SLOTS)
		this.shopOpen = true
	}

	buyOffer(offer: ShopOffer | undefined) {
		this.shopOffers = this.buy(this.shopOffers, offer, rollShopOffers)
	}

	buyItem(offer: ItemOffer | undefined) {
		this.itemOffers = this.buy(this.itemOffers, offer, rollItemOffers)
	}

	// Pay, apply, then refill the bought slot with an offer not already on the board.
	private buy<T extends ShopOffer | ItemOffer>(
		board: T[],
		offer: T | undefined,
		roll: (w: GameWorld, count: number, exclude: readonly string[]) => T[]
	): T[] {
		if (!this.shopOpen || !offer) return board
		if (this.run.credits < offer.cost || !offer.available()) return board
		this.run.credits -= offer.cost
		offer.apply()
		const others = board.filter((o) => o.id !== offer.id).map((o) => o.id)
		const [next] = roll(this, 1, others)
		return board.map((o) => (o.id === offer.id ? next : o)).filter((o): o is T => !!o)
	}

	// Leave the shop and start the next wave (the shop's primary action).
	launchFromShop() {
		this.shopOpen = false
		this.startNextWave()
	}

	// The in-game spawn pedestal: a game-owned pad on the arena floor (bottom-centre), not the DOM
	// Start button. Anchors the shop, the return-to-spawn prompt and the launch glow/flash.
	private spawnRect() {
		const w = 96
		const h = 14
		return { x: this.world.width / 2 - w / 2, top: this.world.height - h, width: w, height: h }
	}

	// Is the player standing on the spawn pad? Horizontal overlap + feet near the floor, so it can't
	// trigger from an arena ledge floating above the pad.
	private atSpawn() {
		const r = this.spawnRect()
		const px = this.player.pos.x + this.player.width / 2
		const feet = this.player.pos.y + this.player.height
		const nearX = px > r.x - 50 && px < r.x + r.width + 50
		const nearY = feet > this.world.height - 70
		return nearX && nearY
	}

	// Snap the player onto the spawn pad (clean arena entry). Zeroes motion so they don't inherit
	// velocity from the portfolio.
	private placePlayerAtSpawn() {
		const r = this.spawnRect()
		this.player.pos.x = r.x + r.width / 2 - this.player.width / 2
		this.player.pos.y = this.world.height - this.player.height
		this.player.prevPos.x = this.player.pos.x
		this.player.prevPos.y = this.player.pos.y
		this.player.velocity.x = 0
		this.player.velocity.y = 0
		effectsStore.add(new Effect({ x: this.player.pos.x, y: this.player.pos.y + 28 }, 'smoke_12'))
	}

	// Draw the spawn pad ("home", where the shop opens): a rounded slab with a cyan top edge.
	private drawSpawnPad() {
		const r = this.spawnRect()
		const ctx = this.ctx
		ctx.save()
		ctx.fillStyle = 'rgba(15, 23, 42, 0.9)' // slate-900 slab
		ctx.beginPath()
		ctx.roundRect(r.x, r.top, r.width, r.height, 5)
		ctx.fill()
		ctx.fillStyle = 'rgba(103, 232, 249, 0.85)' // cyan-300 top lip
		ctx.fillRect(r.x + 4, r.top, r.width - 8, 2)
		ctx.restore()
	}

	// Pulsing glow over the pedestal during the rest, calling the player back to the shop.
	private drawSpawnGlow() {
		const r = this.spawnRect()
		const cx = r.x + r.width / 2
		const cy = r.top + r.height / 2
		const pulse = 0.5 + 0.5 * Math.sin(this.promptTick * 0.12)
		const radius = Math.max(r.width, r.height) * (1.5 + 0.7 * pulse)
		this.ctx.save()
		const g = this.ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
		g.addColorStop(0, 'rgba(103, 232, 249, 0.19)') // cyan-300 core
		g.addColorStop(0.5, 'rgba(56, 189, 248, 0.1)') // sky-400
		g.addColorStop(1, 'rgba(56, 189, 248, 0)')
		this.ctx.fillStyle = g
		this.ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
		this.ctx.restore()
	}

	// Burst over the pedestal when the next wave launches.
	private drawSpawnFlash() {
		const r = this.spawnRect()
		const cx = r.x + r.width / 2
		const cy = r.top + r.height / 2
		const t = this.spawnFlash / SPAWN_FLASH_MS // 1 → 0
		const base = Math.max(r.width, r.height)
		const radius = base * (0.6 + (1 - t) * 2.6)
		this.ctx.save()
		this.ctx.globalAlpha = t
		const g = this.ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
		g.addColorStop(0, `rgba(224, 242, 254, ${0.5 * t})`) // sky-100 core
		g.addColorStop(1, 'rgba(224, 242, 254, 0)')
		this.ctx.fillStyle = g
		this.ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
		this.ctx.strokeStyle = '#e0f2fe' // sky-100 ring
		this.ctx.lineWidth = 3
		this.ctx.beginPath()
		this.ctx.arc(cx, cy, radius, 0, Math.PI * 2)
		this.ctx.stroke()
		this.ctx.restore()
	}

	private spawnPlayerOnPedestal() {
		// Pop the player onto the Start button ([data-spawn]) with a smoke puff, motion zeroed.
		const spawnEl = document.querySelector('[data-spawn]')
		if (!spawnEl) return
		const r = spawnEl.getBoundingClientRect()
		this.player.pos.x = r.x + r.width / 2 - this.player.width / 2
		this.player.pos.y = r.top - this.player.height
		this.player.prevPos.x = this.player.pos.x
		this.player.prevPos.y = this.player.pos.y
		this.player.velocity.x = 0
		this.player.velocity.y = 0
		effectsStore.add(new Effect({ x: this.player.pos.x, y: this.player.pos.y + 28 }, 'smoke_12'))
	}

	// --- Upgrades -------------------------------------------------------------
	// Passive regen (Regen upgrade): heal fractional HP each step, carrying the remainder so a
	// sub-1-HP rate still heals whole points. Caps at max HP.
	private applyRegen() {
		const run = this.run
		if (run.fullHp) {
			run.regenAccum = 0
			return
		}
		run.regenAccum += run.regenPerStep
		if (run.regenAccum >= 1) {
			const heal = Math.floor(run.regenAccum)
			run.regenAccum -= heal
			run.heal(heal)
		}
	}

	// Spend a reroll to redraw the choices (no-op when none left, or on a milestone card).
	reroll() {
		if (!this.levelUpOpen || this.milestone || this.run.rerolls <= 0) return
		this.run.rerolls--
		this.choices = rollChoices(this)
	}

	// Build the next pick. Milestone cards replace the normal roll and fire once each: 2nd weapon
	// (WEAPON_MILESTONE_LEVEL) first, then power (POWER_MILESTONE_LEVEL). Else the weighted roll.
	private openPick() {
		if (
			!this.run.weaponMilestoneDone &&
			this.player.canTakeWeapon &&
			this.run.level >= WEAPON_MILESTONE_LEVEL
		) {
			const offers = weaponChoices()
			if (offers.length) {
				this.choices = offers
				this.milestone = 'weapon'
				return
			}
		}
		if (
			!this.run.powerMilestoneDone &&
			!this.player.power &&
			this.run.level >= POWER_MILESTONE_LEVEL
		) {
			const offers = powerChoices(this)
			if (offers.length) {
				this.choices = offers
				this.milestone = 'power'
				return
			}
		}
		this.milestone = null
		this.choices = rollChoices(this)
	}

	// Queue the level-ups earned this step; open the modal on the first. Called by CombatResolver
	// when a banked gem crosses a level threshold, hence non-private.
	queueLevelUps(n: number) {
		this.run.pendingLevelUps += n
		if (!this.levelUpOpen) {
			this.openPick()
			this.levelUpOpen = true
		}
	}

	// Level up to `level` through the normal pick flow (milestones included), choosing at random.
	private levelUpRandomly(level: number) {
		while (this.run.level < level) {
			this.queueLevelUps(this.run.addXp(this.run.levelXpNeeded - this.run.levelXp))
			while (this.levelUpOpen) {
				const u = this.choices[Math.floor(Math.random() * this.choices.length)]
				if (!u) return // nothing left to offer
				this.chooseUpgrade(u)
			}
		}
	}

	// Apply the pick, then present the next queued level-up (if any) or resume play.
	chooseUpgrade(u: Upgrade) {
		if (!this.levelUpOpen || !u) return
		u.apply(this)
		if (this.milestone === 'weapon') this.run.weaponMilestoneDone = true
		else if (this.milestone === 'power') this.run.powerMilestoneDone = true
		// A level-up fully heals. Applied AFTER the pick so a +max-HP choice (Vitality) tops up to the
		// new, higher cap.
		this.run.hp = this.run.maxHp
		this.run.pendingLevelUps--
		if (this.run.pendingLevelUps > 0) this.openPick()
		else {
			this.levelUpOpen = false
			this.milestone = null
		}
	}

	// --- Passive items (misc bonuses) ----------------------------------------
	// Grant an item, or stack it if held and below cap, running onAcquire each time so per-stack
	// bumps apply.
	acquireItem(type: ItemType) {
		const max = type.maxStacks ?? 1
		const existing = this.run.items.find((it) => it.type.id === type.id)
		if (existing) {
			if (existing.stacks >= max) return
			existing.stacks++
			type.onAcquire?.(this, existing)
		} else {
			const inst = new ItemInstance(type)
			this.run.items.push(inst)
			type.onAcquire?.(this, inst)
		}
	}

	// Stacks of an item the player holds (0 if none) — the shop prices/caps offers with it.
	itemStacks(id: string) {
		return this.run.items.find((it) => it.type.id === id)?.stacks ?? 0
	}

	// Hook fan-out: each held item may subscribe to these combat/lifecycle seams. onKill can re-enter
	// (an item's blast kills more), which is fine — shockwave/resolveHits skip already-dead enemies.
	// Fanned out by CombatResolver at the kill/hit/damage-taken seams, so left non-private.
	itemsOnKill(enemy: Enemy) {
		for (const it of this.run.items) it.type.onKill?.(this, enemy, it)
	}
	itemsOnHit(enemy: Enemy, dmg: number) {
		for (const it of this.run.items) it.type.onHit?.(this, enemy, dmg, it)
	}
	itemsOnDamaged(amount: number) {
		for (const it of this.run.items) it.type.onDamaged?.(this, amount, it)
	}
	private itemsOnWaveStart() {
		for (const it of this.run.items) it.type.onWaveStart?.(this, it)
	}
	private itemsTick(dt: number) {
		for (const it of this.run.items) it.type.onTick?.(this, dt, it)
	}
	private itemsDraw(alpha: number) {
		for (const it of this.run.items) it.type.onDraw?.(this, this.ctx, alpha, it)
	}

	// --- Combat resolution ----------------------------------------------------
	// Each weapon aims from its own muzzle at the nearest enemy it can reach, then fires on its own
	// cadence. When not playing, weapons aim ahead but hold fire.
	private playerCombat(playing: boolean) {
		if (this.player.cfg.attackStyle !== 'ranged') return
		for (const weapon of this.player.weapons) {
			const muzzle = weapon.muzzle(this.player)
			// Continuous weapons (flame/beam) keep reach == drawn cone, so they ignore the global Range
			// stat (short-range by identity; per-weapon shop Optique still extends them). Bolt/lob
			// weapons get +Range on top of their engagement range.
			const continuous = weapon.type.fireMode === 'flame' || weapon.type.fireMode === 'beam'
			const range = continuous ? weapon.attackRange : weapon.attackRange + this.run.rangeBonus
			// A zero-size aim source centres nearestEnemy exactly on the muzzle point.
			const target = playing
				? nearestEnemy({ pos: muzzle, width: 0, height: 0 }, this.platforms, range)
				: null
			weapon.aimAt(target, muzzle, this.player.direction)
			// `firing` drives the continuous-weapon render (flame cone / laser beam); set every step
			// there's a target, cleared otherwise so the effect vanishes on disengage or pause.
			weapon.firing = continuous && playing && !!target
			if (weapon.type.fireMode === 'flame') weapon.tickFlame(muzzle)
			if (!playing) continue
			if (weapon.cooldown > 0) {
				weapon.cooldown--
				continue
			}
			if (target) {
				// Delivery by archetype: 'lob' arcs a grenade, 'flame' rakes a cone, 'beam' a piercing
				// laser (both resolved in CombatResolver), the rest fire the straight-bolt fan.
				if (weapon.type.fireMode === 'lob') weapon.lob(muzzle, target)
				else if (weapon.type.fireMode === 'flame') this.combat.fireFlame(weapon, muzzle)
				else if (weapon.type.fireMode === 'beam') this.combat.fireBeam(weapon, muzzle)
				else weapon.shoot(muzzle)
				// Per-weapon cadence, sped up by the global Attack Speed stat (fireRateMul).
				weapon.cooldown = Math.max(
					MIN_FIRE_STEPS,
					Math.round(weapon.fireSteps * this.run.fireRateMul)
				)
			}
		}
	}

	// --- Special power (touche S) ---------------------------------------------
	// Tick the power's cooldown each step and fire on an 'S' press (rising-edge flag). No power →
	// clear the flag so a later grant doesn't fire a stale press.
	private updatePower() {
		const power = this.player.power
		if (!power) {
			keys.power = false
			return
		}
		power.tick()
		if (keys.power) {
			keys.power = false
			if (power.ready) this.activatePower(power)
		}
	}

	// Dispatch the power by kind. Each case reads the power's mutable stats, may grant i-frames, and
	// puts it on cooldown.
	private activatePower(power: Power) {
		const p = this.player
		switch (power.type.kind) {
			case 'dash': {
				// Dash the held direction, or the way we face if no direction is held.
				const dir = keys.left ? -1 : keys.right ? 1 : p.direction === 'left' ? -1 : 1
				p.startDash(dir * power.type.speed, power.type.duration)
				this.run.invuln = Math.max(this.run.invuln, power.type.invulnSteps)
				break
			}
			case 'slam': {
				if (!p.grounded) {
					// Airborne: plunge; shockwave fires on landing (resolveSlamLanding).
					p.startSlam(power.type.speed)
					this.run.invuln = Math.max(this.run.invuln, power.type.invulnSteps)
				} else {
					// Grounded: stomp here, no plunge.
					this.shockwave(
						p.pos.x + p.width / 2,
						p.pos.y + p.height,
						power.radius,
						power.damage,
						power.knockback,
						power.type.color
					)
				}
				break
			}
			case 'nova': {
				this.shockwave(
					p.pos.x + p.width / 2,
					p.pos.y + p.height / 2,
					power.radius,
					power.damage,
					power.knockback,
					power.type.color
				)
				this.run.invuln = Math.max(this.run.invuln, power.type.invulnSteps)
				break
			}
		}
		power.trigger()
	}

	// Slam plunge landed: detonate the ground shockwave once. Watched after the player moves, so
	// `grounded` is fresh.
	private resolveSlamLanding() {
		const p = this.player
		if (!p.slamming || !p.grounded) return
		p.slamming = false
		const power = p.power
		if (!power || power.type.kind !== 'slam') return
		this.shockwave(
			p.pos.x + p.width / 2,
			p.pos.y + p.height,
			power.radius,
			power.damage,
			power.knockback,
			power.type.color
		)
	}

	// Thin forwarder to the resolver's blast, so powers above and passive items (items.ts) trigger
	// blasts through the same path.
	shockwave(
		cx: number,
		cy: number,
		radius: number,
		damage: number,
		knockback: number,
		color: string
	) {
		this.combat.shockwave(cx, cy, radius, damage, knockback, color)
	}

	// --- Camera & parallax ----------------------------------------------------
	// Follow the player, leading in the travel direction, with a downward bias so the ground stays
	// in view. `snap` jumps straight to the target (run entry).
	private updateCamera(snap = false) {
		const viewW = this.viewW
		const viewH = this.viewH
		const maxX = Math.max(0, this.world.width - viewW)
		const maxY = Math.max(0, this.world.height - viewH)
		const px = this.player.pos.x + this.player.width / 2
		const py = this.player.pos.y + this.player.height / 2
		const dir = this.player.velocity.x > 0.01 ? 1 : this.player.velocity.x < -0.01 ? -1 : 0
		const desiredLead = dir * viewW * CAM_LOOKAHEAD_X
		this.camLeadX += (desiredLead - this.camLeadX) * (snap ? 1 : CAM_LEAD_EASE)
		const tx = Math.max(0, Math.min(px - viewW / 2 + this.camLeadX, maxX))
		const ty = Math.max(0, Math.min(py - viewH / 2 + viewH * CAM_BIAS_Y, maxY))
		if (snap) {
			this.cameraX = tx
			this.cameraY = ty
		} else {
			this.cameraX += (tx - this.cameraX) * CAM_LERP_X
			this.cameraY += (ty - this.cameraY) * CAM_LERP_Y
		}
	}

	// Parallax skyline drawn in screen space; each layer moves by a fraction of the camera offset.
	// `alpha` is the portfolio ↔ arena crossfade (dimAlpha).
	private drawParallax(alpha: number) {
		const ctx = this.ctx
		const viewW = this.viewW
		const viewH = this.viewH
		const maxY = Math.max(1, this.world.height - viewH)
		ctx.save()
		ctx.globalAlpha = Math.min(1, alpha)
		const g = ctx.createLinearGradient(0, 0, 0, viewH)
		g.addColorStop(0, '#0b1120') // slate-950-ish top
		g.addColorStop(1, '#05070e') // darker toward the floor
		ctx.fillStyle = g
		ctx.fillRect(0, 0, viewW, viewH)
		const scale = viewH / BG_IMG_H
		const tileW = BG_IMG_W * scale
		for (let i = 0; i < BG_LAYERS.length; i++) {
			const img = this.bgImages[i]
			if (!img || !img.complete || img.naturalWidth === 0) continue
			const layer = BG_LAYERS[i]
			const bottomY = viewH + (maxY - this.cameraY) * layer.fy // ≥ viewH → no gap at the bottom
			const topY = bottomY - viewH
			let offX = -((this.cameraX * layer.fx) % tileW)
			if (offX > 0) offX -= tileW
			for (let x = offX; x < viewW; x += tileW) ctx.drawImage(img, x, topY, tileW, viewH)
		}
		ctx.restore()
	}

	// --- Phases ---------------------------------------------------------------
	// gameStatus is set from the UI (Start, picker, quit) and on death. The loop calls this on the
	// first frame after it changes, so every transition happens here.
	private changePhase(to: GameStatus) {
		const from = this.phase
		this.phase = to
		this.clearField()
		switch (to) {
			case 'entering':
				// The DOM platforms drop out of collectPlatforms, so the character falls into this arena.
				this.setArena(this.buildLayout(true))
				this.enterTimer = 0
				this.enterPickShown = false
				this.updateCamera(true)
				break
			case 'playing':
				this.run = new RunState()
				this.player.startRun(CHARACTERS.punk, get(startingWeapon))
				// The character normally fell in during the reveal; otherwise snap it onto the pad.
				if (from !== 'entering' || !this.proceduralPlatforms.length) {
					this.setArena(this.buildLayout(true))
					this.placePlayerAtSpawn()
				}
				if (import.meta.env.DEV) this.levelUpRandomly(DEV_START_LEVEL)
				this.showWaveBanner()
				this.perf = null
				if (stressCount()) {
					this.run.maxHp = this.run.hp = 1_000_000
					this.director.stressSpawn(stressCount())
					this.perf = new PerfMeter()
				}
				break
			case 'over':
				// Keep `run` for the game-over card.
				this.run.invuln = 0
				this.setArena([])
				break
			case 'idle':
				this.setArena([])
				// World coordinates mean nothing on the portfolio: back onto the Start button.
				this.spawnPlayerOnPedestal()
				break
		}
	}

	// Reveal: open the weapon picker once the character has landed (or after a hard cap).
	private updateReveal(frameTime: number) {
		this.enterTimer += frameTime
		if (this.enterPickShown) return
		const landed = this.player.grounded
		if (
			this.enterTimer >= ENTER_REVEAL_MAX_MS ||
			(this.enterTimer >= ENTER_REVEAL_MIN_MS && landed)
		) {
			this.enterPickShown = true
			openWeaponSelect()
		}
	}

	private perf: PerfMeter | null = null // stress test timings

	// A level-up pick, the shop or the pause menu freezes the sim (field kept).
	private get frozen() {
		return this.levelUpOpen || this.shopOpen || get(pausedStore)
	}

	// --- The loop -------------------------------------------------------------
	private animate = (timestamp: number) => {
		if (this.lastTime === 0) this.lastTime = timestamp
		const frameTime = Math.min(timestamp - this.lastTime, MAX_FRAME_TIME)
		this.lastTime = timestamp

		const simStart = performance.now()
		const alpha = this.simulate(frameTime)
		const simMs = performance.now() - simStart
		this.render(alpha)
		if (this.perf && this.phase === 'playing') {
			this.perf.record(simMs, performance.now() - simStart - simMs, enemiesStore.list.length)
			this.perf.render(this.ctx)
		}
		this.rafId = requestAnimationFrame(this.animate)
	}

	// Everything that changes the game: phase changes, wave timers and fixed physics steps. Returns
	// how far the frame sits between the last two steps, for render() to interpolate.
	private simulate(frameTime: number): number {
		const status = get(gameStatus)
		if (status !== this.phase) this.changePhase(status)
		if (this.canvasDirty) this.resizeCanvas()
		if (this.platformsDirty) this.collectPlatforms()

		const playing = status === 'playing'
		const inArena = status !== 'idle'
		const paused = this.frozen
		const run = this.run
		const intermission = run.wavePhase === 'intermission'

		if (playing && !paused) this.updateWave(frameTime)
		else if (status === 'entering') this.updateReveal(frameTime)
		if (!paused) {
			if (this.waveBanner > 0) this.waveBanner -= frameTime
			if (this.spawnFlash > 0) this.spawnFlash -= frameTime
		}
		this.dimAlpha += ((inArena ? 1 : 0) - this.dimAlpha) * 0.12

		// Entities are confined to the WORLD in the arena; to the viewport in portfolio mode (idle).
		const bounds = inArena ? this.world : this.canvas

		// Advance physics in fixed steps, consuming elapsed real time. A pause skips the updates,
		// freezing every entity in place.
		this.accumulator += frameTime
		while (this.accumulator >= FIXED_STEP) {
			if (!paused) {
				// Snapshot the self-culling pools (projectiles/gems/bombs/packs remove themselves in
				// update()) so none is skipped. Enemies don't self-remove (death happens in
				// resolveHits), so they iterate live.
				projectilesStore.list
					.slice()
					.forEach((projectile) => projectile.update(STEP_DELTA, this.platforms))
				// During the rest, boost the pickup radius so leftover gems sweep in on the walk back.
				const magnet = intermission ? run.magnetRadius * INTERMISSION_MAGNET_MUL : run.magnetRadius
				xpGemsStore.list
					.slice()
					.forEach((gem) => gem.update(bounds, this.player, this.platforms, STEP_DELTA, magnet))
				if (playing) {
					this.separationGrid.rebuild(enemiesStore.list)
					enemiesStore.list.forEach((enemy) =>
						enemy.update(bounds, this.player, this.platforms, STEP_DELTA, this.separationGrid)
					)
				}
				if (playing)
					bombsStore.list.slice().forEach((bomb) => bomb.update(bounds, this.platforms, STEP_DELTA))
				if (playing)
					grenadesStore.list
						.slice()
						.forEach((grenade) => grenade.update(bounds, this.platforms, STEP_DELTA))
				if (playing)
					healthPacksStore.list
						.slice()
						.forEach((pack) => pack.update(bounds, this.platforms, STEP_DELTA))
				if (playing)
					creditCratesStore.list
						.slice()
						.forEach((crate) => crate.update(bounds, this.platforms, STEP_DELTA))
				this.player.update(bounds, playerIntent(), this.platforms, STEP_DELTA)
				// Special power (S): tick cooldown, fire on press, detonate a just-landed slam. After
				// player.update so `grounded` reflects this step's landing.
				if (playing) {
					this.updatePower()
					this.resolveSlamLanding()
					this.itemsTick(STEP_DELTA) // passive items advance (drones move + fire) each step
				}
				// Auto-attack: each weapon aims from its own muzzle and fires on its own cadence.
				this.playerCombat(playing)
				if (playing) {
					this.combat.resolveHits()
					this.combat.resolveGemPickups()
					this.combat.resolveHealthPickups()
					this.combat.resolveCreditPickups()
					if (run.regenPerStep > 0) this.applyRegen()
					this.combat.updateShield()
					if (run.invuln > 0) run.invuln--
					this.combat.resolvePlayerDamage()
					this.combat.resolveEnemyShots()
					this.combat.resolveBombs()
					this.combat.resolveGrenades()
				}
				effectsStore.list.slice().forEach((effect) => effect.update())
				this.combat.updateFx(FIXED_STEP)
			}
			this.accumulator -= FIXED_STEP
		}
		// Track the character after the step so the view follows this frame's movement.
		if (inArena) this.updateCamera()
		// Hold the last step while paused so entities stay still.
		return paused ? 1 : this.accumulator / FIXED_STEP
	}

	// Draw the current state, interpolating entities between their last two steps. Changes nothing.
	// In the arena, draw in view units; on the portfolio, stay 1:1 with device pixels so the
	// character lines up with the page elements it climbs.
	private render(alpha: number) {
		const playing = this.phase === 'playing'
		const entering = this.phase === 'entering'
		const inArena = this.phase !== 'idle'
		const paused = this.frozen
		const run = this.run
		const intermission = run.wavePhase === 'intermission'
		this.ctx.setTransform(1, 0, 0, 1, 0, 0)
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
		if (inArena) this.ctx.scale(this.viewScale, this.viewScale)
		// Arena backdrop behind the sprites, crossfaded in/out (dimAlpha). Only in the arena, so a quit
		// doesn't draw it at the wrong scale over the portfolio.
		if (inArena && this.dimAlpha > 0.01) this.drawParallax(this.dimAlpha)

		// World space: shift everything by the camera in the arena. Portfolio mode is identity, so
		// entities render at screen coords and climb the live CV.
		this.ctx.save()
		if (inArena) this.ctx.translate(-Math.round(this.cameraX), -Math.round(this.cameraY))
		// World floor: a faint ground band across the arena's bottom edge with a lit cyan lip.
		if (inArena) {
			const fy = this.world.height
			this.ctx.fillStyle = 'rgba(148, 163, 184, 0.06)'
			this.ctx.fillRect(0, fy - 44, this.world.width, 44)
			this.ctx.fillStyle = 'rgba(103, 232, 249, 0.1)'
			this.ctx.fillRect(0, fy - 2, this.world.width, 2)
		}
		for (const platform of this.platforms) platform.draw(this.ctx)
		// Spawn pad (home base for the shop), under the sprites. Shown during the reveal too.
		if (playing || entering) this.drawSpawnPad()
		// Pedestal call-to-action glow during the rest, and the launch burst after.
		if (playing && intermission) this.drawSpawnGlow()
		if (playing && this.spawnFlash > 0) this.drawSpawnFlash()
		// Enemy rifts, behind the gems/enemies so hordes read as emerging in front.
		if (playing) portalsStore.list.forEach((portal) => portal.draw(this.ctx))
		xpGemsStore.list.forEach((gem) => gem.draw(this.ctx, alpha))
		healthPacksStore.list.forEach((pack) => pack.draw(this.ctx, alpha))
		creditCratesStore.list.forEach((crate) => crate.draw(this.ctx, alpha))
		enemiesStore.list.forEach((enemy) => enemy.draw(this.ctx, alpha))
		bombsStore.list.forEach((bomb) => bomb.draw(this.ctx, alpha))
		grenadesStore.list.forEach((grenade) => grenade.draw(this.ctx, alpha))
		projectilesStore.list.forEach((projectile) => projectile.draw(this.ctx, alpha))
		// Blink the player while invulnerable after a hit (always show it paused). Only body + gun
		// blink — continuous-weapon FX are world effects and always render (no flamethrower strobe).
		const blinkHidden = !paused && run.invuln > 0 && Math.floor(run.invuln / 6) % 2 !== 0
		this.player.draw(this.ctx, alpha, blinkHidden)
		// Shield bubble over the player (active run only).
		if (playing) this.combat.drawShield(alpha)
		// Passive items with a visual (drones) draw over the player.
		if (playing) this.itemsDraw(alpha)
		effectsStore.list.forEach((effect) => effect.draw(this.ctx))
		// Nova / slam blast rings over everything, then damage numbers on top.
		this.combat.drawShockRings()
		this.combat.drawDamageNumbers()
		this.ctx.restore() // end world space — HUD/overlays below are screen-fixed

		if (playing) {
			// HUD is drawn under the view scale (still in effect), so it uses view units.
			const view = { width: this.viewW, height: this.viewH }
			drawHud(this.ctx, view, run)
			// Special-power badge (glyph + recharge wipe), or nothing until one is earned.
			const pw = this.player.power
			drawPowerHud(
				this.ctx,
				view,
				pw
					? {
							glyph: pw.type.glyph,
							color: pw.type.color,
							charge: 1 - pw.cooldown / Math.max(1, pw.cooldownSteps)
						}
					: null
			)
			drawJetpackHud(this.ctx, view, this.player.jetGauge)
			if (this.waveBanner > 0)
				drawWaveBanner(this.ctx, view, this.waveBanner, run.wave, this.waveBannerLabel)
			if (intermission && !this.shopOpen)
				drawIntermissionPrompt(this.ctx, view, 0.5 + 0.5 * Math.sin(this.promptTick * 0.08))
		}
	}
}
