/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { ref, shallowRef } from 'vue'

export interface Account {
	id: string
	displayName: string
}

export interface Household {
	members: Account[]
	/** Invited by this household, not accepted yet */
	invited: Account[]
	/** Received by this account */
	invitations: { id: number, from: Account }[]
}

export type Request = (method: 'get' | 'post' | 'delete', path: string, data?: object) => Promise<Household>

/**
 * Who shares the list. Unlike the list itself this needs a connection.
 *
 * @param request sends a request, every answer is the new state
 * @param store the list
 * @param store.sync sends and fetches changes
 * @param store.pending number of changes not sent yet
 * @param store.pending.value the number
 */
export function createHousehold(request: Request, store: { sync(): Promise<void>, pending: { readonly value: number } }) {
	const state = shallowRef<Household>({ members: [], invited: [], invitations: [] })
	const busy = ref(false)
	const failed = ref(false)
	let actions = 0

	async function run(...args: Parameters<Request>) {
		actions++
		busy.value = true
		failed.value = false
		try {
			state.value = await request(...args)
		} catch {
			failed.value = true
		} finally {
			busy.value = false
		}
		return !failed.value
	}

	/** Joining and leaving change the whole list: send what is waiting first, fetch the other list after */
	async function move(...args: Parameters<Request>) {
		await store.sync()
		if (store.pending.value > 0) {
			failed.value = true
			return false
		}
		const done = await run(...args)
		await store.sync()
		return done
	}

	return {
		state,
		busy,
		failed,
		/** In the background, so a failure is not worth a message */
		async load() {
			const before = actions
			const answer = await request('get', 'household').catch(() => undefined)
			// An action in the meantime knows better than this older answer
			if (answer && before === actions) {
				state.value = answer
			}
		},
		invite: (userId: string) => run('post', 'household/invited', { userId }),
		revoke: (userId: string) => run('delete', `household/invited/${encodeURIComponent(userId)}`),
		decline: (id: number) => run('delete', `invitations/${id}`),
		accept: (id: number) => move('post', `invitations/${id}`),
		leave: () => move('delete', 'household'),
	}
}

export type HouseholdStore = ReturnType<typeof createHousehold>
