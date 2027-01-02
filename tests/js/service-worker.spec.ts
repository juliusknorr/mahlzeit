/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const PAGE = 'https://cloud.example/apps/mahlzeit/'

/** Runs the real script with a fake browser around it */
function startWorker(saved: Record<string, string>, network: (url: string) => Promise<Response>) {
	const listeners: Record<string, (event: unknown) => void> = {}
	const self = {
		registration: { scope: PAGE },
		location: new URL(PAGE),
		addEventListener: (name: string, listener: (event: unknown) => void) => (listeners[name] = listener),
	}
	const cache = { match: async (request: string | { url: string }) => {
		const body = saved[typeof request === 'string' ? request : request.url]
		return body === undefined ? undefined : new Response(body)
	} }
	new Function('self', 'caches', 'fetch', readFileSync('resources/service-worker.js', 'utf8'))(self, { open: async () => cache }, (request: { url: string }) => network(request.url))

	return (url: string, init: object): Promise<Response> | undefined => {
		let answer: Promise<Response> | undefined
		listeners.fetch!({ request: { method: 'GET', mode: 'no-cors', destination: '', url, ...init }, respondWith: (response: Promise<Response>) => (answer = response) })
		return answer
	}
}

describe('service worker', () => {
	const navigate = { mode: 'navigate', destination: 'document' }
	const saved = { [PAGE]: 'saved page', 'https://cloud.example/core.js?v=1': 'saved script' }
	const text = async (response?: Promise<Response>) => (await response)?.text()

	beforeEach(() => {
		vi.useFakeTimers()
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	it('shows the current page when online', async () => {
		const open = startWorker(saved, async () => new Response('new page'))
		expect(await text(open(PAGE, navigate))).toBe('new page')
	})

	it('shows the saved page without a connection', async () => {
		const open = startWorker(saved, () => Promise.reject(new TypeError('Failed to fetch')))
		expect(await text(open(PAGE, navigate))).toBe('saved page')
		expect(await text(open('https://cloud.example/core.js?v=1', { destination: 'script' }))).toBe('saved script')
	})

	it('opens with a shared link, also without a connection', async () => {
		const shared = `${PAGE}?title=Soup&text=https%3A%2F%2Fexample.com%2Fsoup`
		expect(await text(startWorker(saved, async (url) => new Response(url))(shared, navigate))).toBe(shared)
		expect(await text(startWorker(saved, () => Promise.reject(new TypeError('Failed to fetch')))(shared, navigate))).toBe('saved page')
	})

	it.each(['week', 'list', 'dishes', 'pantry'])('opens the address of %s, also without a connection', async (view) => {
		expect(await text(startWorker(saved, async (url) => new Response(url))(PAGE + view, navigate))).toBe(PAGE + view)
		expect(await text(startWorker(saved, () => Promise.reject(new TypeError('Failed to fetch')))(PAGE + view, navigate))).toBe('saved page')
	})

	it('shows the saved page during maintenance', async () => {
		const open = startWorker(saved, async () => new Response('maintenance', { status: 503 }))
		expect(await text(open(PAGE, navigate))).toBe('saved page')
	})

	it('does not wait for a weak signal', async () => {
		const open = startWorker(saved, () => new Promise(() => {}))
		const answer = text(open(PAGE, navigate))
		await vi.advanceTimersByTimeAsync(3000)
		expect(await answer).toBe('saved page')
	})

	it('has the scanner without a connection', async () => {
		const url = 'https://cloud.example/apps/mahlzeit/dist/reader.wasm'
		const open = startWorker({ ...saved, [url]: 'saved scanner' }, () => Promise.reject(new TypeError('Failed to fetch')))
		expect(await text(open(url, { mode: 'cors' }))).toBe('saved scanner')
	})

	it('leaves everything else alone', () => {
		const open = startWorker(saved, async () => new Response(''))
		expect(open('https://cloud.example/ocs/v2.php/apps/mahlzeit/api/v1/sync', { method: 'POST' })).toBeUndefined()
		expect(open('https://cloud.example/ocs/v2.php/cloud/capabilities', {})).toBeUndefined()
		expect(open(`${PAGE}other`, navigate)).toBeUndefined()
		expect(open('https://other.example/a.js', { destination: 'script' })).toBeUndefined()
	})
})
