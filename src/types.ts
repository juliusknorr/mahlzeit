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
	/** Dish the item was added for, else empty */
	dishId: string
	done: boolean
	/** Chosen by hand, empty for the automatic one */
	picture: string
	createdAt: number
	deleted: boolean
}

export interface Category {
	id: string
	name: string
	position: number
	deleted: boolean
}

export interface Dish {
	id: string
	/** Like 2027-01-31. Empty: not in the plan, but in the collection the next ones are planned from. */
	day: string
	position: number
	/** Empty for leftovers, they show the title of the original */
	title: string
	/** One per line */
	ingredients: string
	/** What the ingredients are for, 0 for unknown. Dishes saved by a version before it do not have it. */
	servings?: number
	/** The lines before they were scaled, see readScaling. Empty or missing if the text is the original. */
	scaling?: string
	/** Recipe page, else empty. Dishes saved by a version before recipes do not have it. */
	url?: string
	/** Id of the original dish, else empty */
	leftoversOf: string
	deleted: boolean
}

export interface Shop {
	id: string
	name: string
	/** Ids of the categories, always saved as a whole */
	order: string[]
	/** Ids of the categories this shop does not have */
	off: string[]
	deleted: boolean
}

export type Change = { type: 'item', id: string, fields: Partial<Omit<Item, 'id'>> }
	| { type: 'category', id: string, fields: Partial<Omit<Category, 'id'>> }
	| { type: 'dish', id: string, fields: Partial<Omit<Dish, 'id'>> }
	| { type: 'shop', id: string, fields: Partial<Omit<Shop, 'id'>> }

/** A change waiting to be sent. Keys rise with time, so they also keep the order. */
export type Queued = Change & { key: number }

/** What the server has confirmed */
export interface Base {
	household: string | null
	revision: number
	items: Record<string, Item>
	categories: Record<string, Category>
	dishes: Record<string, Dish>
	shops: Record<string, Shop>
}

export interface SyncResponse {
	household: string
	revision: number
	/** The response holds everything, not only what is new */
	reset: boolean
	items: Item[]
	categories: Category[]
	/** Missing when the server still has the version without the week plan */
	dishes?: Dish[]
	/** Missing when the server still has a version without shops */
	shops?: Shop[]
}
