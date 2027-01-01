/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Directive } from 'vue'

import Sortable from 'sortablejs'

export interface DragHandlers {
	/** The list must not render again until stop */
	start(): void
	/** Index is undefined for "at the end" */
	stop(id: string, day: string, index?: number): void
}

/**
 * Makes the dishes of one day draggable, also to the other days. Expects data-day on the list and data-id
 * on its children, and the lists in rows with the class "day" within an element with the class "week".
 */
export const vDrag: Directive<HTMLElement, DragHandlers> = {
	mounted(list, { value: { start, stop } }) {
		let next: Node | null
		Sortable.create(list, {
			group: 'dishes',
			// Rows that still move while dropping made dishes land one day off
			animation: 0,
			// The browser's own dragging does not work on touch screens
			forceFallback: true,
			fallbackOnBody: true,
			fallbackTolerance: 4,
			fallbackClass: 'dish--held',
			ghostClass: 'dish--ghost',
			chosenClass: 'dish--chosen',
			// Press and hold, a quick swipe still scrolls
			delay: 250,
			delayOnTouchOnly: true,
			touchStartThreshold: 5,
			onStart({ item }) {
				next = item.nextSibling
				start()
			},
			onEnd(event) {
				const { from, to, item, newIndex } = event
				const { originalEvent } = event as unknown as { originalEvent: MouseEvent | TouchEvent }
				const y = 'changedTouches' in originalEvent ? originalEvent.changedTouches[0]?.clientY : originalEvent.clientY
				// The row under the finger wins over what Sortable shows
				const row = y === undefined
					? undefined
					: [...list.closest('.week')!.querySelectorAll('.day')].find((element) => {
							const { top, bottom } = element.getBoundingClientRect()
							return y >= top && y < bottom
						})
				const target = row?.querySelector<HTMLElement>('[data-day]') ?? to
				// Give the elements back to Vue before the data changes
				from.insertBefore(item, next)
				stop(item.dataset.id!, target.dataset.day!, target === to ? newIndex : undefined)
			},
		})
	},
	unmounted(list) {
		Sortable.get(list)?.destroy()
	},
}
