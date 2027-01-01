/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Household } from '../../src/household.ts'

import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createHousehold } from '../../src/household.ts'

const anna = { id: 'anna', displayName: 'Anna' }
const answer: Household = { members: [anna], invited: [], invitations: [] }

function setup(pending = 0) {
	const log: string[] = []
	const request = vi.fn(async (method: string, path: string) => {
		log.push(`${method} ${path}`)
		return answer
	})
	const store = { pending: ref(pending), sync: async () => void log.push('sync') }
	return { log, request, store, household: createHousehold(request, store) }
}

describe('household', () => {
	it('takes over the state from every answer', async () => {
		const { household, request } = setup()
		expect(await household.invite('ben')).toBe(true)
		expect(request).toHaveBeenCalledWith('post', 'household/invited', { userId: 'ben' })
		expect(household.state.value).toEqual(answer)
	})

	it('escapes account names in the address', async () => {
		const { household, log } = setup()
		await household.revoke('a/b c')
		expect(log).toEqual(['delete household/invited/a%2Fb%20c'])
	})

	it('sends waiting changes before joining and fetches the new list after', async () => {
		const { household, log } = setup()
		await household.accept(7)
		expect(log).toEqual(['sync', 'post invitations/7', 'sync'])
	})

	it('does not join or leave while changes cannot be sent', async () => {
		const { household, log } = setup(1)
		expect(await household.leave()).toBe(false)
		expect(log).toEqual(['sync'])
		expect(household.failed.value).toBe(true)
	})

	it('ignores a slow refresh that started before an action', async () => {
		const { household, request } = setup()
		let finish: (answer: Household) => void = () => {}
		request.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
		const refresh = household.load()
		await household.decline(7)
		finish({ ...answer, invitations: [{ id: 7, from: anna }] })
		await refresh
		expect(household.state.value.invitations).toEqual([])
	})

	it('keeps the state when the server cannot be reached', async () => {
		const { household, request } = setup()
		await household.load()
		request.mockRejectedValue(new Error('Network Error'))
		await household.load()
		expect(household.failed.value).toBe(false)
		expect(await household.invite('ben')).toBe(false)
		expect(household.failed.value).toBe(true)
		expect(household.state.value).toEqual(answer)
	})
})
