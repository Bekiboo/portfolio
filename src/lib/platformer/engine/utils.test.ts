import { describe, expect, it } from 'vitest'
import { collision, lerpPos, settleOnGround, type FallingBody } from './utils'
import { Platform } from '../entities/Platform'

const rect = (left: number, top: number, width = 10, height = 10) => ({ left, top, width, height })

describe('collision', () => {
	it('detects overlap', () => {
		expect(collision(rect(0, 0), rect(5, 5))).toBe(true)
	})

	it('does not count touching edges as overlap', () => {
		expect(collision(rect(0, 0), rect(10, 0))).toBe(false)
		expect(collision(rect(0, 0), rect(0, 10))).toBe(false)
	})
})

describe('lerpPos', () => {
	it('interpolates between the previous and current step', () => {
		const e = { prevPos: { x: 0, y: 10 }, pos: { x: 10, y: 20 } }
		expect(lerpPos(e, 0)).toEqual({ x: 0, y: 10 })
		expect(lerpPos(e, 0.5)).toEqual({ x: 5, y: 15 })
		expect(lerpPos(e, 1)).toEqual({ x: 10, y: 20 })
	})
})

describe('settleOnGround', () => {
	const canvas = { width: 1000, height: 500 }
	const body = (x: number, y: number, prevY = y, vx = 0): FallingBody => ({
		pos: { x, y },
		prevPos: { x, y: prevY },
		velocity: { x: vx, y: 2 },
		width: 10,
		height: 10,
		grounded: false
	})

	it('rests on the floor', () => {
		const b = body(100, 495)
		settleOnGround(b, canvas, [])
		expect(b.pos.y).toBe(490)
		expect(b.velocity.y).toBe(0)
		expect(b.grounded).toBe(true)
	})

	it('lands on a platform top when coming from above', () => {
		const ledge = new Platform(100, 20, 300, 50)
		const b = body(100, 295, 288)
		settleOnGround(b, canvas, [ledge])
		expect(b.pos.y).toBe(290)
		expect(b.grounded).toBe(true)
	})

	it('does not snap onto a platform it hits from the side or below', () => {
		const ledge = new Platform(100, 20, 300, 50)
		const b = body(100, 305, 305)
		settleOnGround(b, canvas, [ledge])
		expect(b.pos.y).toBe(305)
		expect(b.grounded).toBe(false)
	})

	it('bounces off the side walls', () => {
		const b = body(-5, 100, 100, -10)
		settleOnGround(b, canvas, [])
		expect(b.pos.x).toBe(0)
		expect(b.velocity.x).toBeCloseTo(4)
	})
})
