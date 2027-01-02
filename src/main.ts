/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { OCSResponse } from '@nextcloud/typings/ocs'
import type { Household } from './household.ts'
import type { SyncResponse } from './types.ts'

import { getCurrentUser } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'
import { createApp, watch } from 'vue'
import App from './App.vue'
import { openDatabase, protectStorage } from './db.ts'
import { createHousehold } from './household.ts'
import { countEchoes, keepFresh } from './live.ts'
import { enableOffline } from './offline.ts'
import { createViews } from './router.ts'
import { scannerFile } from './scanner.ts'
import { linkManifest, readShare, setSearch } from './share.ts'
import { createStore } from './store.ts'

const { search } = location
const share = readShare(search)
if (search !== '') {
	setSearch('')
}
// Before the page has loaded, that is when browsers read it
linkManifest()
protectStorage()
performance.setResourceTimingBufferSize(1000)

// The keyboard of a phone covers the page without making it smaller. App.vue adds the height below everything that scrolls
window.visualViewport?.addEventListener('resize', () => {
	const { height, scale } = window.visualViewport!
	const covered = Math.max(0, document.documentElement.clientHeight - height * scale)
	document.documentElement.style.setProperty('--mahlzeit-keyboard', `${covered}px`)
})

const userId = getCurrentUser()!.uid
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel(`mahlzeit-${userId}`) : undefined
const { send, isEcho } = countEchoes(async (body) => {
	// The header replaces the request token, which is outdated when the page comes from the cache
	const { data } = await axios.post<OCSResponse<SyncResponse>>(generateOcsUrl('/apps/mahlzeit/api/v1/sync'), body, {
		headers: { 'OCS-APIRequest': 'true' },
		timeout: 15_000,
	})
	return data.ocs.data
})
const store = createStore({
	db: await openDatabase(userId),
	send,
	lock: navigator.locks ? async (task) => { await navigator.locks.request(`mahlzeit-${userId}`, task) } : undefined,
	announce: () => tabs?.postMessage(null),
})
const household = createHousehold(async (method, path, data) => {
	const { data: { ocs } } = await axios.request<OCSResponse<Household>>({
		method,
		url: generateOcsUrl(`/apps/mahlzeit/api/v1/${path}`),
		data,
		headers: { 'OCS-APIRequest': 'true' },
	})
	return ocs.data
}, store)
tabs?.addEventListener('message', () => store.load())

await store.load()
const router = createViews()
const app = createApp(App, { store, household, share }).use(router)
await router.isReady()
app.mount('#mahlzeit')

/** Members and invitations are not part of the sync */
function loadHousehold() {
	if (document.visibilityState === 'visible') {
		household.load()
	}
}
keepFresh(store, isEcho, loadHousehold)
loadHousehold()
window.addEventListener('online', loadHousehold)
document.addEventListener('visibilitychange', loadHousehold)

/** Only who has a pantry needs the scanner, it takes 1 MB */
const hasPantry = () => store.view.value.settings.pantry?.value === 'on'
const saveOffline = () => enableOffline(hasPantry() ? [scannerFile()] : [])
if (document.readyState === 'complete') {
	saveOffline()
} else {
	window.addEventListener('load', saveOffline)
}
watch(hasPantry, saveOffline)
