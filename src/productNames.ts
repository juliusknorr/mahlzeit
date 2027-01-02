/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { OCSResponse } from '@nextcloud/typings/ocs'

import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'

/**
 * Asks Open Food Facts through the server. Rejects if it is not known there.
 *
 * @param code barcode with 8 or 13 digits
 */
export async function findProductName(code: string): Promise<string> {
	const { data } = await axios.get<OCSResponse<{ name: string }>>(generateOcsUrl('/apps/mahlzeit/api/v1/barcodes/{code}', { code }), {
		// Replaces the request token, which is outdated when the page comes from the cache
		headers: { 'OCS-APIRequest': 'true' },
		timeout: 10_000,
	})
	return data.ocs.data.name
}
