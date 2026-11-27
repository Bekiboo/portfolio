<script lang="ts">
	import { translations } from '$lib/i18n/store'
</script>

<div class="space-y-8">
	{#each $translations.experience || [] as { title, company, url, location, period, description, highlights } (title + period)}
		<div class="space-y-2">
			<div>
				<h3 class="text-lg font-semibold">
					{title}{#if company}<span class="text-slate-400"
							>{' · '}{#if url}<a
									href={url}
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:text-blue-300 transition-colors">{company}</a
								>{:else}{company}{/if}</span
						>{/if}
				</h3>
				<p class="text-xs text-slate-500">
					{#if location}{location}{' · '}{/if}{period}
				</p>
			</div>

			<p class="text-sm text-slate-300">{description}</p>

			{#if highlights.length > 0}
				<ul class="space-y-1.5 text-sm text-slate-400">
					{#each highlights as highlight (highlight)}
						<li class="flex gap-2">
							<span class="text-blue-400 text-xs mt-0.5">▸</span>
							<span class="[&_a]:text-blue-400 [&_a:hover]:text-blue-300 [&_a]:transition-colors">
								<!-- eslint-disable-next-line svelte/no-at-html-tags -- our own locale JSON -->
								{@html highlight}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/each}
</div>
