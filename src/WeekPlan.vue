<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="week">
		<div class="head">
			<h2>{{ t('mahlzeit', 'Week') }}</h2>
			<NcButton class="wide" variant="tertiary" @click="emit('dishes')">
				<template #icon>
					<NcIconSvgWrapper :path="mdiSilverwareForkKnife" />
				</template>
				{{ t('mahlzeit', 'Dishes') }}
			</NcButton>
		</div>
		<div
			v-for="{ day, dishes } in week"
			:key="day"
			class="day"
			:class="{ 'day--today': day === today }">
			<h3>
				{{ formatDay(day, { weekday: 'short' }) }}
				<small>{{ day === today ? t('mahlzeit', 'Today') : formatDay(day, { day: 'numeric', month: 'short' }) }}</small>
			</h3>
			<ul v-drag="{ start, stop }" :data-day="day">
				<li v-for="dish in dishes" :key="dish.id" :data-id="dish.id">
					<button type="button" class="dish" @click="emit('open', dish.id)">
						<DishPicture :title="titleOf(dish)" />
						<span class="dish__title">
							<small v-if="dish.leftoversOf">{{ t('mahlzeit', 'Leftovers') }}</small>
							{{ titleOf(dish) }}
						</span>
					</button>
				</li>
			</ul>
			<NcButton
				variant="tertiary"
				:aria-label="t('mahlzeit', 'Add a dish on {day}', { day: formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' }) }, { escape: false })"
				@click="emit('create', day)">
				<template #icon>
					<NcIconSvgWrapper :path="mdiPlus" />
				</template>
			</NcButton>
		</div>
		<div v-if="freeDay && ideas.length" class="ideas">
			<div class="ideas__head">
				<span :id="ideasLabel">{{ t('mahlzeit', 'Ideas for {day}', { day: formatDay(freeDay) }, { escape: false }) }}</span>
				<NcButton
					v-if="ideas.length > shownIdeas.length"
					variant="tertiary"
					:aria-label="t('mahlzeit', 'Other ideas')"
					:title="t('mahlzeit', 'Other ideas')"
					@click="firstIdea += shownIdeas.length">
					<template #icon>
						<NcIconSvgWrapper :path="mdiShuffleVariant" />
					</template>
				</NcButton>
			</div>
			<ul ref="ideaList" class="ideas__list" :aria-labelledby="ideasLabel">
				<li v-for="({ key, latest }, index) in shownIdeas" :key="key">
					<NcButton class="ideas__button" :aria-label="t('mahlzeit', 'Plan {dish}', { dish: latest.title }, { escape: false })" @click="planIdea(latest, index, $event)">
						<template v-if="findDishPicture(latest.title)" #icon>
							<DishPicture :title="latest.title" />
						</template>
						{{ latest.title }}
					</NcButton>
				</li>
			</ul>
		</div>
		<NcButton
			v-if="days === 7"
			class="more"
			variant="tertiary"
			@click="days = 14">
			{{ t('mahlzeit', 'Show next week') }}
		</NcButton>
	</div>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Dish } from './types.ts'

import { mdiPlus, mdiShuffleVariant, mdiSilverwareForkKnife } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, nextTick, ref, shallowRef, useId, useTemplateRef } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DishPicture from './DishPicture.vue'
import { vDrag } from './drag.ts'
import { createId } from './id.ts'
import { findDishPicture } from './pictures.ts'
import { findCollectedIdeas, pickIdeas, toRecipe } from './suggestions.ts'
import { addDays, formatDay, moveDish } from './week.ts'

/** Number of days to show */
const days = defineModel<number>('days', { required: true })
const props = defineProps<{ store: Store, today: string }>()
const emit = defineEmits<{ open: [id: string], create: [day: string], dishes: [] }>()
const current = computed(() => Array.from({ length: days.value }, (_, index) => addDays(props.today, index))
	.map((day) => ({ day, dishes: props.store.dishes.value.filter((dish) => dish.day === day) })))
/** While dragging the elements belong to Sortable, news from other devices have to wait */
const held = shallowRef<typeof current.value>()
const week = computed(() => held.value ?? current.value)

const titleOf = (dish: Dish) => dish.leftoversOf ? props.store.allDishes.value[dish.leftoversOf]?.title ?? '' : dish.title

/** The first day on the screen without a dish */
const freeDay = computed(() => current.value.find(({ dishes }) => dishes.length === 0)?.day)
// For today and not for the free day: that changes with every tap and would mix up the buttons
const ideas = computed(() => findCollectedIdeas(props.store.allDishes.value, props.today, props.today))
const firstIdea = ref(0)
const shownIdeas = computed(() => pickIdeas(ideas.value, firstIdea.value))
const ideasLabel = useId()
const ideaList = useTemplateRef('ideaList')

async function planIdea(dish: Dish, index: number, event: MouseEvent) {
	// The next idea moves up, the second tap of a double tap must not plan it
	if (event.detail > 1) {
		return
	}
	props.store.change({ type: 'dish', id: createId(), fields: { ...toRecipe(dish), day: freeDay.value!, position: 1 } })
	// The button goes away. With a keyboard (no clicks counted) continue at the next one
	if (event.detail === 0) {
		await nextTick()
		const left = ideaList.value?.querySelectorAll('button')
		left?.[Math.min(index, left.length - 1)]?.focus()
	}
}

function start() {
	held.value = current.value
}

function stop(id: string, day: string, index?: number) {
	held.value = undefined
	const dishes = props.store.dishes.value
	const dish = dishes.find((entry) => entry.id === id)
	const before = dishes.filter((entry) => entry.day === day)
	if (!dish || (dish.day === day && (index === undefined || before.indexOf(dish) === index))) {
		return
	}
	props.store.change(...moveDish(dishes, id, day, index ?? before.length))
}
</script>

<style scoped>
.head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

/* Narrow screens have it in the tabs */
@container (max-width: 699.98px) {
	.head .wide {
		display: none;
	}
}

h2 {
	margin: 0;
	font-size: 22px;
	line-height: var(--default-clickable-area);
}

.day {
	display: grid;
	grid-template-columns: 56px 1fr auto;
	gap: 4px;
	align-items: start;
	padding: 6px 0;
	border-bottom: 1px solid var(--color-border);
}

h3 {
	margin: 2px 0 0;
	font-size: 15px;
	font-weight: bold;
	line-height: 1.3;
}

.day--today h3 {
	color: var(--color-primary-element);
}

small {
	display: block;
	color: var(--color-text-maxcontrast);
	font-size: 13px;
	font-weight: normal;
}

ul {
	display: grid;
	gap: 4px;
	min-width: 0;
	min-height: 44px;
}

li {
	list-style: none;
}

/* Doubled to win over the button style of the server. Not below .day: while dragging it hangs on the body */
li .dish.dish {
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	min-height: 44px;
	margin: 0;
	padding: 8px 12px;
	border: 0;
	border-radius: var(--border-radius-element);
	background-color: var(--color-primary-element-light);
	color: var(--color-primary-element-light-text);
	font-weight: normal;
	text-align: start;
	white-space: normal;
	overflow-wrap: anywhere;
	cursor: grab;
	/* Press and hold moves the dish, it must not select text or open a menu */
	touch-action: manipulation;
	user-select: none;
	-webkit-user-select: none;
	-webkit-touch-callout: none;
}

.dish__title {
	min-width: 0;
}

.dish > * {
	cursor: inherit;
}

.dish:hover {
	background-color: var(--color-primary-element-light-hover);
}

.dish small {
	color: inherit;
	opacity: .8;
}

/* Shows that holding has worked, before the finger moves */
.dish--chosen {
	border-radius: var(--border-radius-element);
	box-shadow: 0 2px 8px rgb(0 0 0 / .3);
}

.dish--ghost {
	opacity: .35;
}

.dish--held {
	/* Sortable sets .8 on the element */
	opacity: 1 !important;
	border-radius: var(--border-radius-element);
	box-shadow: 0 4px 14px rgb(0 0 0 / .25);
}

.ideas {
	padding: 8px 0;
	border-bottom: 1px solid var(--color-border);
}

.ideas__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	min-height: 44px;
	color: var(--color-text-maxcontrast);
}

.ideas__list {
	display: flex;
	gap: 8px;
	/* Room for the focus ring, which would be cut off */
	margin: 0 -4px;
	padding: 4px;
	overflow-x: auto;
	scrollbar-width: none;
}

.ideas__list li {
	flex: none;
	max-width: 100%;
}

.ideas .ideas__button {
	min-height: 44px;
	font-weight: normal;
}

/* A mouse can't swipe */
@media (hover: hover) {
	.ideas__list {
		flex-wrap: wrap;
	}
}

.more {
	margin: 8px auto 0;
}
</style>
