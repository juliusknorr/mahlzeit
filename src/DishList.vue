<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="dishes">
		<div class="head">
			<h2>{{ t('mahlzeit', 'Dishes') }}</h2>
			<div class="head__actions">
				<NcButton
					variant="tertiary"
					:aria-label="order === 'name' ? t('mahlzeit', 'Sort by how often planned') : t('mahlzeit', 'Sort by name')"
					:title="order === 'name' ? t('mahlzeit', 'Sort by how often planned') : t('mahlzeit', 'Sort by name')"
					@click="order = order === 'name' ? 'often' : 'name'">
					<template #icon>
						<NcIconSvgWrapper :path="order === 'name' ? mdiSortNumericDescending : mdiSortAlphabeticalAscending" />
					</template>
				</NcButton>
				<NcButton class="wide" variant="tertiary" @click="emit('week')">
					<template #icon>
						<NcIconSvgWrapper :path="mdiCalendarWeek" />
					</template>
					{{ t('mahlzeit', 'Week') }}
				</NcButton>
			</div>
		</div>
		<div class="tools">
			<NcTextField
				ref="field"
				v-model="search"
				type="search"
				:label="t('mahlzeit', 'Search or add')"
				maxlength="255" />
			<NcButton @click="emit('create')">
				{{ t('mahlzeit', 'New dish') }}
			</NcButton>
		</div>
		<ul v-if="shown.length" :aria-label="t('mahlzeit', 'Dishes')">
			<li v-for="dish in shown" :key="dish.id">
				<button type="button" class="entry" @click="emit('open', dish.id)">
					<span class="entry__picture"><DishPicture :title="dish.title" /></span>
					<span class="entry__text">
						{{ dish.title }}
						<small>{{ describe(dish) }}</small>
					</span>
				</button>
				<NcButton
					variant="tertiary"
					:aria-label="t('mahlzeit', 'Plan {dish}', { dish: dish.title }, { escape: false })"
					:title="t('mahlzeit', 'Plan for the next free day')"
					@click="emit('plan', dish.id)">
					<template #icon>
						<NcIconSvgWrapper :path="mdiPlus" />
					</template>
				</NcButton>
			</li>
		</ul>
		<button
			v-if="newTitle"
			type="button"
			class="entry entry--new"
			@click="add">
			<span class="entry__picture"><DishPicture :title="newTitle" /></span>
			<span class="entry__text">
				{{ newTitle }}
				<small>{{ t('mahlzeit', 'Add as a new dish') }}</small>
			</span>
			<NcIconSvgWrapper class="entry__add" :path="mdiPlus" />
		</button>
		<p v-else-if="shown.length === 0" class="empty">
			{{ t('mahlzeit', 'Dishes you plan are collected here.') }}
		</p>
	</div>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Dish } from './types.ts'

import { mdiCalendarWeek, mdiPlus, mdiSortAlphabeticalAscending, mdiSortNumericDescending } from '@mdi/js'
import { getLanguage, n, t } from '@nextcloud/l10n'
import { computed, ref, useTemplateRef } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import DishPicture from './DishPicture.vue'
import { collectDish, dishUses } from './suggestions.ts'
import { useChoice } from './view.ts'
import { formatDay } from './week.ts'

const props = defineProps<{ store: Store, today: string }>()
const emit = defineEmits<{ open: [id: string], create: [], plan: [id: string], week: [] }>()

const search = ref('')
const order = useChoice('dishes-order', ['name', 'often'])
const uses = computed(() => dishUses(props.store.dishes.value, props.today))
/** The number each dish shows */
const count = ({ title }: Dish) => uses.value.get(title.toLowerCase())?.count ?? 0
const sorted = computed(() => {
	const { compare } = new Intl.Collator(getLanguage().replace('_', '-'))
	return Object.values(props.store.allDishes.value)
		.filter(({ day, title, deleted }) => day === '' && title !== '' && !deleted)
		.sort((a, b) => (order.value === 'often' ? count(b) - count(a) : 0) || compare(a.title, b.title) || a.id.localeCompare(b.id))
})
const shown = computed(() => {
	const words = search.value.toLowerCase().split(/\s+/)
	return sorted.value.filter(({ title }) => words.every((word) => title.toLowerCase().includes(word)))
})
/** What was typed, unless there is a dish with exactly this title */
const newTitle = computed(() => {
	const title = search.value.trim()
	return sorted.value.some((dish) => dish.title.toLowerCase() === title.toLowerCase()) ? '' : title
})
const field = useTemplateRef('field')

/** The search stays, so the new dish is there to open or to plan */
function add(event: MouseEvent) {
	const dish = { id: '', day: props.today, position: 0, title: newTitle.value, ingredients: '', leftoversOf: '', deleted: false }
	props.store.change(...collectDish(props.store.allDishes.value, dish, true))
	// The button goes away. With a keyboard (no clicks counted) continue in the field
	if (event.detail === 0) {
		field.value?.focus()
	}
}

function describe({ title }: Dish): string {
	const { count = 0, last, next } = uses.value.get(title.toLowerCase()) ?? {}
	const day = next ?? last
	if (!day) {
		return t('mahlzeit', 'Not planned yet')
	}
	const year = day.slice(0, 4) === props.today.slice(0, 4) ? undefined : 'numeric'
	return [
		next
			? t('mahlzeit', 'Planned for {day}', { day: formatDay(next) }, { escape: false })
			: t('mahlzeit', 'Last on {day}', { day: formatDay(day, { day: 'numeric', month: 'short', year }) }, { escape: false }),
		...(count > 0 ? [n('mahlzeit', '%n time so far', '%n times so far', count)] : []),
	].join(' · ')
}
</script>

<style scoped>
.head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.head__actions {
	display: flex;
}

h2 {
	margin: 0;
	font-size: 22px;
	line-height: var(--default-clickable-area);
}

.tools {
	display: flex;
	align-items: end;
	gap: 8px;
	margin-bottom: 8px;
}

.tools > :last-child {
	flex: none;
}

li {
	display: flex;
	align-items: center;
	gap: 4px;
	list-style: none;
	border-bottom: 1px solid var(--color-border);
}

/* Doubled to win over the button style of the server */
.entry.entry {
	display: flex;
	flex: 1;
	align-items: center;
	gap: 12px;
	min-width: 0;
	min-height: 56px;
	margin: 0;
	padding: 6px 4px;
	border: 0;
	background: none;
	font-weight: normal;
	text-align: start;
	white-space: normal;
}

.entry.entry:hover {
	background: var(--color-background-hover);
}

.entry--new.entry--new {
	width: 100%;
	margin-top: 8px;
	border: 2px dashed var(--color-border-dark);
	border-radius: var(--border-radius-element);
}

.entry__add {
	margin-inline-start: auto;
}

.entry > * {
	cursor: inherit;
}

.entry__picture {
	--picture-size: 36px;
	flex: none;
	width: 36px;
	height: 36px;
}

.entry__picture > :deep(*) {
	display: block;
}

.entry__text {
	min-width: 0;
	overflow-wrap: anywhere;
}

small,
.empty {
	color: var(--color-text-maxcontrast);
}

small {
	display: block;
	font-size: 13px;
}

/* Narrow screens have it in the tabs */
@container (max-width: 699.98px) {
	.head .wide {
		display: none;
	}
}
</style>
