/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export interface Item {
	id: string
	name: string
	amount: string
	/** Empty or unknown: shown under "Other" */
	categoryId: string
	done: boolean
	createdAt: number
	deleted: boolean
}

export interface Category {
	id: string
	name: string
	position: number
	deleted: boolean
}

export type Change = { type: 'item', id: string, fields: Partial<Omit<Item, 'id'>> }
	| { type: 'category', id: string, fields: Partial<Omit<Category, 'id'>> }

/** A change waiting to be sent. Keys rise with time, so they also keep the order. */
export type Queued = Change & { key: number }

/** What the server has confirmed */
export interface Base {
	household: string | null
	revision: number
	items: Record<string, Item>
	categories: Record<string, Category>
}

export interface SyncResponse {
	household: string
	revision: number
	/** The response holds everything, not only what is new */
	reset: boolean
	items: Item[]
	categories: Category[]
}
