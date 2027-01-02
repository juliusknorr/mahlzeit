/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Plain script on purpose, it is served as it is. src/offline.ts fills the cache.
const CACHE = 'mahlzeit-shell'
const PAGE = new URL(self.registration.scope).pathname
/** Addresses of the views, see src/router.ts */
const VIEWS = ['', 'week', 'list', 'dishes', 'pantry'].map((view) => PAGE + view)
/** A weak signal is worse than none: show the saved page after this time */
const PATIENCE = 3000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

async function openPage(request) {
	const cache = await caches.open(CACHE)
	const saved = await cache.match(new URL(PAGE, self.location.origin).href, { ignoreVary: true })
	if (!saved) {
		return fetch(request)
	}
	return Promise.race([
		fetch(request).then((response) => response.status >= 500 ? saved : response, () => saved),
		new Promise((resolve) => setTimeout(() => resolve(saved), PATIENCE)),
	])
}

async function openAsset(request) {
	const cache = await caches.open(CACHE)
	return await cache.match(request, { ignoreVary: true }) ?? fetch(request)
}

self.addEventListener('fetch', (event) => {
	const { request } = event
	const url = new URL(request.url)
	if (request.method !== 'GET' || url.origin !== self.location.origin) {
		return
	}
	if (request.mode === 'navigate') {
		if (VIEWS.includes(url.pathname)) {
			event.respondWith(openPage(request))
		}
	} else if (['script', 'style', 'image', 'font'].includes(request.destination) || url.pathname.endsWith('.wasm')) {
		event.respondWith(openAsset(request))
	}
})
