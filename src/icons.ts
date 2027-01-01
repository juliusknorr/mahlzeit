/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { mdiBasketOutline, mdiBottleWineOutline, mdiBreadSliceOutline, mdiCarrot, mdiCheese, mdiFoodDrumstickOutline, mdiHammerWrench, mdiPasta, mdiPaw, mdiSnowflake, mdiSprayBottle } from '@mdi/js'

/** Starter categories of lib/Service/SyncService.php */
const CATEGORY_ICONS: Record<string, string> = {
	produce: mdiCarrot,
	bread: mdiBreadSliceOutline,
	meat: mdiFoodDrumstickOutline,
	dairy: mdiCheese,
	pantry: mdiPasta,
	frozen: mdiSnowflake,
	drinks: mdiBottleWineOutline,
	household: mdiSprayBottle,
	pets: mdiPaw,
	home: mdiHammerWrench,
}

/** @param id category id, empty for "Other" */
export function categoryIcon(id: string): string {
	return CATEGORY_ICONS[id] ?? mdiBasketOutline
}
