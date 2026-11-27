// Stress test: `?stress=N` in the URL starts each run with N enemies of every kind and a near
// unkillable player, and shows frame timings in the corner.

export const stressCount = () => Number(/[?&]stress=(\d+)/.exec(location.search)?.[1] ?? 0)

export type PerfStats = { fps: number; sim: number; draw: number; enemies: number }

// Frame/sim/draw timings averaged over ~1s. Also set on window.__perf so a script can read them.
export class PerfMeter {
	private frames = 0
	private sim = 0
	private draw = 0
	private since = performance.now()
	private text = ''

	record(simMs: number, drawMs: number, enemies: number) {
		const now = performance.now()
		this.frames++
		this.sim += simMs
		this.draw += drawMs
		if (now - this.since < 1000) return
		const stats: PerfStats = {
			fps: (this.frames * 1000) / (now - this.since),
			sim: this.sim / this.frames,
			draw: this.draw / this.frames,
			enemies
		}
		;(window as unknown as { __perf: PerfStats }).__perf = stats
		this.text = `${stats.fps.toFixed(0)} fps · sim ${stats.sim.toFixed(1)} ms · draw ${stats.draw.toFixed(1)} ms · ${enemies} ennemis`
		this.frames = this.sim = this.draw = 0
		this.since = now
	}

	render(ctx: CanvasRenderingContext2D) {
		if (!this.text) return
		ctx.save()
		ctx.setTransform(1, 0, 0, 1, 0, 0)
		ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
		ctx.fillRect(8, 8, 420, 26)
		ctx.fillStyle = '#facc15'
		ctx.font = '600 14px ui-monospace, monospace'
		ctx.fillText(this.text, 16, 26)
		ctx.restore()
	}
}
