<script lang="ts">
	import { getContext } from 'svelte';

	const i18n = getContext<any>('i18n');

	export let mode: 'search' | 'research' = 'search';
	export let depth = 'Auto';
	export let disabled = false;
	export let onModeChange: (mode: 'search' | 'research') => void = () => {};
	export let onDepthChange: (depth: string) => void = () => {};

	const modes: { id: 'search' | 'research'; label: string }[] = [
		{ id: 'search', label: 'Search' },
		{ id: 'research', label: 'Deep Research' }
	];
	const depths = ['Auto', 'Quick', 'Standard', 'Thorough'];

	const activeModeClass =
		'bg-base-0 text-base-900 shadow-sm dark:bg-base-700 dark:text-base-0';
	const idleModeClass =
		'text-base-500 hover:text-base-800 dark:text-base-400 dark:hover:text-base-200';
</script>

<div
	data-testid="effort-control"
	class="mx-2 mb-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-base-100/70 bg-base-50/60 px-2 py-1 text-xs dark:border-base-800/60 dark:bg-base-900/40"
>
	<div class="flex items-center gap-1.5" role="group" aria-label={$i18n.t('Research mode')}>
		<div class="flex rounded-full bg-base-100/70 p-0.5 dark:bg-base-850/80">
			{#each modes as item (item.id)}
				<button
					type="button"
					id={`effort-mode-${item.id}`}
					data-effort-mode={item.id}
					aria-pressed={mode === item.id}
					disabled={disabled}
					class="rounded-full px-2.5 py-1 font-medium transition-colors disabled:opacity-50 {mode === item.id
						? activeModeClass
						: idleModeClass}"
					on:click={() => {
						if (!disabled && mode !== item.id) onModeChange(item.id);
					}}
				>
					{$i18n.t(item.label)}
				</button>
			{/each}
		</div>
	</div>

	<div class="flex items-center gap-1.5" role="group" aria-label={$i18n.t('Research depth')}>
		<span class="text-[0.6875rem] text-base-400 dark:text-base-500">{$i18n.t('Depth')}</span>
		<div class="flex rounded-full bg-base-100/70 p-0.5 dark:bg-base-850/80">
			{#each depths as item (item)}
				<button
					type="button"
					id={`effort-depth-${item.toLowerCase()}`}
					data-effort-depth={item}
					aria-pressed={depth === item}
					disabled={disabled}
					class="rounded-full px-2 py-1 font-medium transition-colors disabled:opacity-50 {depth ===
					item
						? activeModeClass
						: idleModeClass}"
					on:click={() => {
						if (!disabled && depth !== item) onDepthChange(item);
					}}
				>
					{$i18n.t(item)}
				</button>
			{/each}
		</div>
	</div>
</div>
