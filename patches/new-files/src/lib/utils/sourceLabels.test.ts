import { describe, expect, it } from 'vitest';
import { classifySource, getSourcePreview, getSourceTitle } from './sourceLabels';

const source = (url: string, extra: Record<string, unknown> = {}) => ({
	source: { name: url, url, type: 'web', ...extra },
	metadata: [{ url, name: url, ...extra }],
	document: ['Some preview text']
});

const classifyUrl = (url: string) => {
	const citation = source(url) as any;
	return classifySource(citation.source, citation);
};

describe('classifySource', () => {
	it('labels web, community, academic, finance and official sources', () => {
		expect(classifyUrl('https://example.com/news')).toBe('web');
		expect(classifyUrl('https://www.reddit.com/r/gadgets/comments/x')).toBe('community');
		expect(classifyUrl('https://news.ycombinator.com/item?id=1')).toBe('community');
		expect(classifyUrl('https://arxiv.org/abs/2401.00001')).toBe('academic');
		expect(classifyUrl('https://pubmed.ncbi.nlm.nih.gov/123')).toBe('academic');
		expect(classifyUrl('https://www.sec.gov/Archives/edgar/data/1')).toBe('finance');
		expect(classifyUrl('https://finance.yahoo.com/quote/ACME')).toBe('finance');
		expect(classifyUrl('https://www.energy.gov/efficiency')).toBe('official');
		expect(classifyUrl('https://docs.example.com/guide')).toBe('official');
	});

	it('labels PDFs and other uploaded files', () => {
		const pdf = {
			source: { name: 'report.pdf', type: 'file' },
			metadata: [{ name: 'report.pdf', file_id: 'f1', content_type: 'application/pdf' }],
			document: ['PDF text']
		};
		expect(classifySource(pdf.source as any, pdf as any)).toBe('pdf');
		const doc = {
			source: { name: 'notes.txt', type: 'file' },
			metadata: [{ name: 'notes.txt', file_id: 'f2', content_type: 'text/plain' }],
			document: ['Text']
		};
		expect(classifySource(doc.source as any, doc as any)).toBe('file');
	});

	it('builds titles and short previews', () => {
		const citation = source('https://example.com/a%20b') as any;
		expect(getSourceTitle(citation.source, citation)).toBe('https://example.com/a b');
		const preview = getSourcePreview({ document: ['**Hello** [world](https://x) ' + 'x'.repeat(400)] }, 50);
		expect(preview.startsWith('Hello world')).toBe(true);
		expect(preview.length).toBeLessThanOrEqual(50);
	});
});
