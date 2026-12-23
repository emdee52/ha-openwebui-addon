<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import { createMessagesList, isValidHttpUrl } from '$lib/utils';
	import { getCitations } from '$lib/utils/citations';
	import {
		SOURCE_CATEGORY_LABELS,
		SOURCE_CATEGORY_ORDER,
		classifySource,
		getSourceHost,
		getSourcePreview,
		getSourceTitle,
		type SourceCategory
	} from '$lib/utils/sourceLabels';
	import { embed, showEmbeds, showTabs } from '$lib/stores';
	import XMark from '$lib/components/icons/XMark.svelte';
	import CitationModal from './Citations/CitationModal.svelte';

	const i18n = getContext<any>('i18n');

	export let history: any = { messages: {}, currentId: null };
	export let chatId = '';
	export let readOnly = false;

	const RAIL_STATE_KEY = 'owui-source-rail-open';
	let railOpen = true;
	let activeFilter: 'all' | SourceCategory = 'all';
	let selectedCitation: any = null;
	let showCitationModal = false;

	onMount(() => {
		try {
			const saved = localStorage.getItem(RAIL_STATE_KEY);
			if (saved !== null) railOpen = saved === '1';
		} catch {
			// Storage is optional.
		}
	});

	const setRailOpen = (open: boolean) => {
		railOpen = open;
		try {
			localStorage.setItem(RAIL_STATE_KEY, open ? '1' : '0');
		} catch {
			// Storage is optional.
		}
	};

	type RailEntry = {
		key: string;
		messageId: string;
		citation: any;
		category: SourceCategory;
		title: string;
		number: number;
		host: string;
		preview: string;
	};

	const buildEntries = (messages: any[]): RailEntry[] => {
		const entries: RailEntry[] = [];
		const byKey = new Map<string, RailEntry>();
		for (const message of messages) {
			if (message?.role !== 'assistant') continue;
			const citations = getCitations(message.sources ?? []);
			for (const citation of citations) {
				const source = citation.source ?? {};
				const metadata = citation.metadata?.[0] ?? {};
				const key = `${metadata.file_id || source.id || source.name || citation.number}|${source.type ?? ''}`;
				const entry: RailEntry = {
					key,
					messageId: message.id,
					citation,
					category: classifySource(source, citation),
					title: getSourceTitle(source, citation),
					number: citation.number,
					host: getSourceHost(source, citation),
					preview: getSourcePreview(citation)
				};
				if (byKey.has(key)) {
					Object.assign(byKey.get(key), entry);
				} else {
					byKey.set(key, entry);
					entries.push(entry);
				}
			}
		}
		return entries;
	};

	$: messages = history?.messages ? createMessagesList(history, history.currentId) : [];
	$: sourceEntries = buildEntries(messages);
	$: availableCategories = [
		'all',
		...SOURCE_CATEGORY_ORDER.filter((category) => sourceEntries.some((entry) => entry.category === category))
	] as ('all' | SourceCategory)[];
	$: if (activeFilter !== 'all' && !availableCategories.includes(activeFilter)) activeFilter = 'all';
	$: filteredEntries =
		activeFilter === 'all'
			? sourceEntries
			: sourceEntries.filter((entry) => entry.category === activeFilter);
	$: categoryCount = (category: 'all' | SourceCategory) =>
		category === 'all'
			? sourceEntries.length
			: sourceEntries.filter((entry) => entry.category === category).length;
	$: distances = sourceEntries
		.flatMap((entry) => entry.citation.distances ?? [])
		.filter((distance: unknown) => typeof distance === 'number');
	$: showRelevance = distances.length > 0;
	$: showPercentage = distances.length > 0 && distances.every((distance: number) => distance >= -1 && distance <= 1);

	const openEntry = (entry: RailEntry) => {
		const { citation, messageId } = entry;
		const metadata = citation.metadata?.[0] ?? {};
		const fileName = String(metadata?.name ?? citation.source?.name ?? '');
		if (
			!readOnly &&
			metadata?.file_id &&
			!metadata.external &&
			!['note', 'canvas', 'artifact', 'chat'].includes(citation.source?.type) &&
			!isValidHttpUrl(fileName) &&
			!/\.(doc|ppt|odt|ods|odp|rtf|epub|msg)$/i.test(fileName)
		) {
			showTabs.set(true);
			showEmbeds.set(true);
			embed.set({
				file: { id: metadata.file_id, page: null, passages: [], showPercentage },
				title: fileName,
				chatId
			});
			return;
		}
		if (citation.source?.embed_url) {
			const embedUrl = citation.source.embed_url;
			if (typeof embedUrl === 'string' && (isValidHttpUrl(embedUrl) || embedUrl.startsWith('//'))) {
				if (readOnly) {
					window.open(embedUrl, '_blank');
					return;
				}
				showTabs.set(true);
				showEmbeds.set(true);
				embed.set({
					url: embedUrl,
					title: citation.source?.name || 'Embedded Content',
					source: citation,
					chatId,
					messageId
				});
				return;
			}
		}
		selectedCitation = citation;
		showCitationModal = true;
	};
</script>

{#if sourceEntries.length > 0}
	<div class="hidden h-full shrink-0 lg:flex" data-testid="source-rail-host">
		{#if railOpen}
			<aside
				class="flex h-full w-[21rem] flex-col border-s border-base-100/80 bg-base-0/50 dark:border-base-850/60 dark:bg-base-950/20"
				data-testid="source-rail"
				aria-label={$i18n.t('Sources')}
			>
				<div class="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
					<div class="min-w-0">
						<div class="text-sm font-medium text-base-800 dark:text-base-100">
							{$i18n.t('Sources')}
						</div>
						<div class="text-[0.6875rem] text-base-400 dark:text-base-500">
							{$i18n.t('{{COUNT}} sources in this chat', { COUNT: sourceEntries.length })}
						</div>
					</div>
					<button
						type="button"
						class="flex size-7 shrink-0 items-center justify-center rounded-lg text-base-400 transition hover:bg-base-100/60 hover:text-base-700 dark:text-base-500 dark:hover:bg-base-800/60 dark:hover:text-base-200"
						aria-label={$i18n.t('Close sources')}
						on:click={() => setRailOpen(false)}
					>
						<XMark className="size-4" />
					</button>
				</div>

				<div
					class="flex flex-wrap gap-1 px-4 pb-3"
					role="tablist"
					aria-label={$i18n.t('Source filters')}
				>
					{#each availableCategories as category (category)}
						<button
							type="button"
							role="tab"
							id={`source-filter-${category}`}
							data-testid={`source-filter-${category}`}
							aria-selected={activeFilter === category}
							class="rounded-full px-2 py-1 text-[0.6875rem] font-medium transition-colors {activeFilter ===
							category
								? 'bg-base-900 text-base-0 dark:bg-base-100 dark:text-base-900'
								: 'bg-base-100/70 text-base-500 hover:text-base-800 dark:bg-base-850/70 dark:text-base-400 dark:hover:text-base-200'}"
							on:click={() => (activeFilter = category)}
						>
							{$i18n.t(category === 'all' ? 'All' : SOURCE_CATEGORY_LABELS[category])}
							<span class="opacity-60">{categoryCount(category)}</span>
						</button>
					{/each}
				</div>

				<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
					{#each filteredEntries as entry (entry.key)}
						<button
							type="button"
							data-testid="source-rail-item"
							data-source-category={entry.category}
							aria-label={$i18n.t('View source: {{name}}', {
								name: `${entry.number} ${entry.title}`
							})}
							class="group flex w-full items-start gap-2 rounded-xl px-2 py-2 text-start transition-colors hover:bg-base-100/60 dark:hover:bg-base-850/60"
							on:click={() => openEntry(entry)}
						>
							<span
								class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-base-100 text-[0.6875rem] font-medium text-base-500 dark:bg-base-850 dark:text-base-400"
							>
								{entry.number}
							</span>
							<span class="flex min-w-0 flex-1 flex-col gap-1">
								<span class="truncate text-xs font-medium text-base-800 dark:text-base-100">
									{entry.title}
								</span>
								<span class="flex min-w-0 items-center gap-1.5 text-[0.625rem] text-base-400 dark:text-base-500">
									<span
										class="shrink-0 rounded-full bg-base-100/80 px-1.5 py-0.5 font-medium text-base-500 dark:bg-base-850/80 dark:text-base-400"
									>
										{$i18n.t(SOURCE_CATEGORY_LABELS[entry.category])}
									</span>
									{#if entry.host}
										<span class="truncate">{entry.host}</span>
									{/if}
								</span>
								{#if entry.preview}
									<span class="line-clamp-2 text-[0.6875rem] leading-4 text-base-500 dark:text-base-400">
										{entry.preview}
									</span>
								{/if}
							</span>
						</button>
					{/each}
				</div>
			</aside>
		{:else}
			<div class="flex w-11 flex-col items-center border-s border-base-100/80 pt-3 dark:border-base-850/60">
				<button
					type="button"
					data-testid="open-source-rail"
					aria-label={$i18n.t('Open sources')}
					class="flex flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-base-500 transition hover:bg-base-100/60 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/60 dark:hover:text-base-200"
					title={$i18n.t('Sources')}
					on:click={() => setRailOpen(true)}
				>
					<span class="text-[0.625rem] font-medium [writing-mode:vertical-rl] rotate-180">
						{$i18n.t('Sources')}
					</span>
					<span class="text-[0.625rem] font-medium tabular-nums">{sourceEntries.length}</span>
				</button>
			</div>
		{/if}
	</div>
{/if}

<CitationModal
	bind:show={showCitationModal}
	citation={selectedCitation}
	{showPercentage}
	{showRelevance}
/>
