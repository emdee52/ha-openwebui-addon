export type SourceCategory = 'web' | 'pdf' | 'file' | 'community' | 'official' | 'academic' | 'finance';

export const SOURCE_CATEGORY_LABELS: Record<SourceCategory, string> = {
	web: 'Web',
	pdf: 'PDF',
	file: 'File',
	community: 'Reddit / community',
	official: 'Official / vendor',
	academic: 'Academic',
	finance: 'Finance'
};

export const SOURCE_CATEGORY_ORDER: SourceCategory[] = [
	'web',
	'pdf',
	'file',
	'community',
	'official',
	'academic',
	'finance'
];

const COMMUNITY_HOSTS = [
	'reddit.com',
	'redd.it',
	'news.ycombinator.com',
	'stackexchange.com',
	'stackoverflow.com',
	'quora.com',
	'superuser.com',
	'serverfault.com',
	'askubuntu.com',
	'disqus.com'
];

const ACADEMIC_HOSTS = [
	'arxiv.org',
	'doi.org',
	'dx.doi.org',
	'scholar.google.com',
	'pubmed.ncbi.nlm.nih.gov',
	'ncbi.nlm.nih.gov',
	'nature.com',
	'sciencedirect.com',
	'springer.com',
	'link.springer.com',
	'ieee.org',
	'ieeexplore.ieee.org',
	'acm.org',
	'dl.acm.org',
	'researchgate.net',
	'semanticscholar.org',
	'jstor.org',
	'onlinelibrary.wiley.com',
	'tandfonline.com',
	'frontiersin.org',
	'mdpi.com',
	'journals.plos.org',
	'biorxiv.org',
	'ssrn.com',
	'papers.ssrn.com'
];

const ACADEMIC_SUFFIXES = ['arxiv.org', 'doi.org', 'nature.com', 'sciencedirect.com', 'springer.com', 'ieee.org', 'acm.org', 'wiley.com', 'tandfonline.com', 'frontiersin.org', 'mdpi.com', 'plos.org', 'biorxiv.org', 'ssrn.com'];

const FINANCE_HOSTS = [
	'sec.gov',
	'edgar.com',
	'finance.yahoo.com',
	'bloomberg.com',
	'marketwatch.com',
	'cnbc.com',
	'investing.com',
	'morningstar.com',
	'nasdaq.com',
	'nyse.com',
	'stockanalysis.com',
	'macrotrends.net',
	'wsj.com',
	'ft.com',
	'reuters.com',
	'fool.com',
	'annualreports.com',
	'finviz.com',
	'tradingview.com'
];

const FILE_TYPES = ['file', 'folder', 'collection', 'note', 'canvas', 'artifact', 'chat'];

const isHttpUrl = (value: string) => /^https?:\/\//i.test(value);

const hostMatches = (host: string, domains: string[]) =>
	domains.some((domain) => host === domain || host.endsWith(`.${domain}`));

export const getSourceUrl = (source?: any, citation?: any): string => {
	const metadata = citation?.metadata?.[0] ?? {};
	const candidates = [metadata.url, source?.url, source?.name, source?.id];
	return candidates.find((value) => typeof value === 'string' && isHttpUrl(value)) ?? '';
};

export const getSourceHost = (source?: any, citation?: any): string => {
	const url = getSourceUrl(source, citation);
	if (!url) return '';
	try {
		return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
	} catch {
		return '';
	}
};

export function classifySource(source?: any, citation?: any): SourceCategory {
	const metadata = citation?.metadata?.[0] ?? {};
	const url = getSourceUrl(source, citation);
	const sourceType = String(source?.type ?? '').toLowerCase();
	const fileName = String(metadata.name ?? source?.name ?? source?.id ?? '');
	const isFile = Boolean(metadata.file_id) || FILE_TYPES.includes(sourceType) || !url;

	if (isFile) {
		if (
			/\.pdf(\?|#|$)/i.test(fileName) ||
			String(metadata.content_type ?? metadata.mime_type ?? '').toLowerCase().includes('pdf')
		) {
			return 'pdf';
		}
		return 'file';
	}

	let host = '';
	let path = '';
	try {
		const parsed = new URL(url);
		host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
		path = parsed.pathname.toLowerCase();
	} catch {
		return 'web';
	}

	if (
		hostMatches(host, COMMUNITY_HOSTS) ||
		/(^|\/)(forum|forums|community|communities|discussion|discussions)(\/|$)/.test(path)
	) {
		return 'community';
	}

	if (
		hostMatches(host, ACADEMIC_HOSTS) ||
		host.endsWith('.edu') ||
		ACADEMIC_SUFFIXES.some((domain) => host.endsWith(domain)) ||
		path.includes('/doi/') ||
		host.startsWith('scholar.')
	) {
		return 'academic';
	}

	if (hostMatches(host, FINANCE_HOSTS) || (hostMatches(host, ['yahoo.com']) && path.startsWith('/finance'))) {
		return 'finance';
	}

	if (
		host.endsWith('.gov') ||
		host.endsWith('.mil') ||
		host.endsWith('.int') ||
		host.endsWith('.europa.eu') ||
		/^(docs|support|help|developer|developers|learn|status|trust|security)\./.test(host) ||
		/(\/)(docs|documentation|support|help|official|developers?|security|trust)(\/|$)/.test(path)
	) {
		return 'official';
	}

	return 'web';
}

export function getSourceTitle(source?: any, citation?: any): string {
	const metadata = citation?.metadata?.[0] ?? {};
	const raw = String(metadata.name ?? source?.name ?? source?.id ?? metadata.url ?? '');
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

const stripPreview = (value: string): string =>
	value
		.replace(/<[^>]*>/g, ' ')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s*(?:#{1,6}|>)\s+/gm, '')
		.replace(/\*\*(.+?)\*\*/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();

export function getSourcePreview(citation?: any, limit = 180): string {
	const documents = Array.isArray(citation?.document) ? citation.document : [];
	const first = documents.find((value: unknown) => typeof value === 'string' && value.trim());
	if (!first) return '';
	const preview = stripPreview(first);
	return preview.length > limit ? `${preview.slice(0, limit - 1)}…` : preview;
}
