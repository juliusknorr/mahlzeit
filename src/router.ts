/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { generateUrl } from '@nextcloud/router'
import { createRouter, createWebHistory } from 'vue-router'
import { useChoice } from './view.ts'

/** The server (PageController) and the service worker know these addresses too */
const VIEWS = ['week', 'list', 'dishes', 'pantry'] as const
export type View = typeof VIEWS[number]

/** Every view has its own address. Without one the app opens the view this device has used last. */
export function createViews() {
	const remembered = useChoice<View>('tab', VIEWS)
	const router = createRouter({
		history: createWebHistory(generateUrl('/apps/mahlzeit/')),
		routes: [
			// No component: App.vue shows several views next to each other on wide screens
			{ path: `/:view(${VIEWS.join('|')})`, name: 'view', children: [] },
			{ path: '/:other(.*)', redirect: () => `/${remembered.value}` },
		],
	})
	router.afterEach(({ params }) => {
		remembered.value = params.view as View
	})
	return router
}
