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

/** Where things are kept */
export interface Place {
	id: string
	name: string
	position: number
	deleted: boolean
}

export interface Product {
	id: string
	name: string
	categoryId: string
	/** Where it was put last */
	placeId: string
	/** With fewer packs it goes on the list, if the household wants that */
	minimum: number
	deleted: boolean
}

/** The id is the number below the bars */
export interface Barcode {
	id: string
	productId: string
	deleted: boolean
}

/** One product in one place. Both numbers are saved, so a household can change how it counts. */
export interface Stock {
	id: string
	productId: string
	placeId: string
	count: number
	/** 0 empty, 1 low, 2 there */
	level: number
	deleted: boolean
}

/** The ids are in src/pantry.ts */
export interface Setting {
	id: string
	value: string
	deleted: boolean
}

export type Change = { type: 'item', id: string, fields: Partial<Omit<Item, 'id'>> }
	| { type: 'category', id: string, fields: Partial<Omit<Category, 'id'>> }
	| { type: 'dish', id: string, fields: Partial<Omit<Dish, 'id'>> }
	| { type: 'shop', id: string, fields: Partial<Omit<Shop, 'id'>> }
	| { type: 'place', id: string, fields: Partial<Omit<Place, 'id'>> }
	| { type: 'product', id: string, fields: Partial<Omit<Product, 'id'>> }
	| { type: 'barcode', id: string, fields: Partial<Omit<Barcode, 'id'>> }
	| { type: 'stock', id: string, fields: Partial<Omit<Stock, 'id'>> }
	| { type: 'setting', id: string, fields: Partial<Omit<Setting, 'id'>> }

/** A change waiting to be sent. Keys rise with time, so they also keep the order. */
export type Queued = Change & { key: number }

/** Something that was counted and is not saved for the household yet */
export interface Note {
	value: number
	/** What the stock was then. If it is another one now, somebody was there since. */
	seen: number
}

/** What the server has confirmed */
export interface Base extends Tables {
	household: string | null
	revision: number
}

export interface Tables {
	items: Record<string, Item>
	categories: Record<string, Category>
	dishes: Record<string, Dish>
	shops: Record<string, Shop>
	places: Record<string, Place>
	products: Record<string, Product>
	barcodes: Record<string, Barcode>
	stock: Record<string, Stock>
	settings: Record<string, Setting>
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
	/** These are missing when the server still has a version without the pantry */
	places?: Place[]
	products?: Product[]
	barcodes?: Barcode[]
	stock?: Stock[]
	settings?: Setting[]
}
