import { describe, expect, it } from 'vitest'
import { Pool } from './stores'

describe('Pool', () => {
	it('removes an item by moving the last one into its slot', () => {
		const pool = new Pool<string>()
		for (const s of ['a', 'b', 'c', 'd']) pool.add(s)
		pool.delete('b')
		expect(pool.list).toEqual(['a', 'd', 'c'])
	})

	it('ignores items it does not hold', () => {
		const pool = new Pool<number>()
		pool.add(1)
		pool.delete(2)
		expect(pool.list).toEqual([1])
	})
})
