/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, test } from '@playwright/test'
import { api, headers, reset } from './helpers.ts'

const CALENDAR = '/remote.php/dav/calendars/anna/app-generated--mahlzeit--week-plan/'
const SYNC_COLLECTION = '<d:sync-collection xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:sync-token/><d:sync-level>1</d:sync-level><d:prop><d:getetag/><c:calendar-data/></d:prop></d:sync-collection>'

test('the week plan is a calendar that cannot be changed', async ({ browser, playwright, baseURL }) => {
	await reset(browser, 'anna')
	const day = new Date().toISOString().slice(0, 10)
	await api(browser, 'anna', 'POST', 'sync', { changes: [{ type: 'dish', id: 'calendar-test', fields: { day, title: 'Lasagne', deleted: false } }] })

	const dav = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: headers('anna').Authorization, 'Content-Type': 'application/xml' } })
	const home = await dav.fetch('/remote.php/dav/calendars/anna/', { method: 'PROPFIND', headers: { Depth: '1' } })
	expect(await home.text()).toContain(CALENDAR)

	const report = await dav.fetch(CALENDAR, { method: 'REPORT', data: SYNC_COLLECTION })
	expect(report.status()).toBe(207)
	const text = await report.text()
	expect(text).toContain('SUMMARY:Lasagne')
	expect(text).toContain(`DTSTART;VALUE=DATE:${day.replaceAll('-', '')}`)

	const event = `${CALENDAR}calendar-test.ics`
	expect((await dav.put(event, { headers: { 'Content-Type': 'text/calendar' }, data: await (await dav.get(event)).text() })).status()).toBe(403)
	expect((await dav.delete(event)).status()).toBe(403)
	expect((await dav.delete(CALENDAR)).status()).toBe(403)
	await dav.dispose()
	await reset(browser, 'anna')
})
