/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { generateUrl } from '@nextcloud/router'
import { pictureSheet } from './pictures.ts'

const CACHE = 'mahlzeit-shell'
const ASSET = /\.(?:m?js|css|wasm|svg|png|webp|jpe?g|ico|woff2?)$|\/apps\/theming\//

/**
 * Keeps the page and the files it has loaded for the next start without a connection.
 * The service worker only reads this cache, it never stores anything.
 *
 * @param extra files that are needed offline although this page has not loaded them
 */
async function savePage(extra: string[]) {
	const page = new URL(generateUrl('/apps/mahlzeit/'), location.href).href
	// The pictures always, even if the list is empty right now
	const assets = [...performance.getEntriesByType('resource').map(({ name }) => name), new URL(pictureSheet(), location.href).href, ...extra]
		.filter((url) => url.startsWith(`${location.origin}/`) && ASSET.test(new URL(url).pathname))

	const response = await fetch(page, { redirect: 'manual' })
	if (!response.ok) {
		return // Signed out or maintenance: keep the page that works
	}
	const cache = await caches.open(CACHE)
	const known = (await cache.keys()).map(({ url }) => url)
	await Promise.all([...new Set(assets)]
		.filter((url) => !known.includes(url))
		.map((url) => cache.add(url).catch(() => {})))
	await cache.put(page, response)
	await Promise.all(known.filter((url) => url !== page && !assets.includes(url)).map((url) => cache.delete(url)))
}

/**
 * Needs https (or localhost), without it the app works online only
 *
 * @param extra files that are needed offline although this page has not loaded them
 */
export async function enableOffline(extra: string[] = []) {
	if (!('serviceWorker' in navigator)) {
		return
	}
	try {
		await navigator.serviceWorker.register(generateUrl('/apps/mahlzeit/service-worker.js'), { scope: generateUrl('/apps/mahlzeit/') })
		await savePage(extra)
	} catch {
		// Offline right now: the page comes from the cache already
	}
}
