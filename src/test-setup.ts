// Sprite data creates `Image` objects at import time; Node has none.
globalThis.Image ??= class {
	src = ''
} as unknown as typeof Image
