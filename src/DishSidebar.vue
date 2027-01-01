<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar
		:name="original ? t('mahlzeit', 'Leftovers') : isNew ? t('mahlzeit', 'New dish') : t('mahlzeit', 'Edit dish')"
		@opened="isNew && titleField?.focus()"
		@close="emit('close')">
		<form class="form" @submit.prevent="emit('close')">
			<NcButton
				v-if="original"
				wide
				alignment="start"
				@click="emit('open', original.id)">
				{{ t('mahlzeit', 'From {dish}, {day}', { dish: original.title, day: formatDay(original.day) }, { escape: false }) }}
			</NcButton>
			<SuggestField
				v-else
				ref="titleField"
				v-model="title"
				:label="t('mahlzeit', 'Dish')"
				:placeholder="t('mahlzeit', 'For example pizza')"
				maxlength="255"
				:suggestions="suggestions"
				@change="save"
				@choose="reuse($event.key)" />
			<NcNoteCard
				v-if="offered"
				class="offer"
				type="info"
				role="alert">
				{{ t('mahlzeit', 'Replace the ingredients with the ones from last time?') }}
				<div class="offer__buttons">
					<NcButton variant="primary" @click="replaceIngredients">
						{{ t('mahlzeit', 'Replace') }}
					</NcButton>
					<NcButton @click="offered = ''">
						{{ t('mahlzeit', 'Keep') }}
					</NcButton>
				</div>
			</NcNoteCard>
			<div>
				<label for="mahlzeit-day">{{ t('mahlzeit', 'Day') }}</label>
				<select id="mahlzeit-day" :value="day" @change="moveTo(($event.target as HTMLSelectElement).value)">
					<option v-for="option in dayOptions" :key="option" :value="option">
						{{ formatDay(option) }}
					</option>
				</select>
			</div>
			<NcTextArea
				v-if="!original"
				v-model="ingredients"
				:label="t('mahlzeit', 'Ingredients (optional), one per line')"
				rows="6"
				resize="vertical"
				:maxlength="MAX_INGREDIENTS"
				@change="save" />
			<NcButton
				type="submit"
				variant="primary"
				wide
				:disabled="!original && title.trim() === ''">
				{{ t('mahlzeit', 'Done') }}
			</NcButton>
			<template v-if="!original">
				<NcButton
					v-if="ingredients.trim() !== ''"
					wide
					:disabled="title.trim() === ''"
					@click="toList">
					{{ t('mahlzeit', 'Add ingredients to list') }}
				</NcButton>
				<NcButton wide :disabled="title.trim() === ''" @click="planLeftovers">
					{{ t('mahlzeit', 'Plan leftovers') }}
				</NcButton>
			</template>
			<NcButton
				v-if="!isNew"
				variant="error"
				wide
				@click="remove">
				{{ removeText }}
			</NcButton>
		</form>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Dish } from './types.ts'

import { t } from '@nextcloud/l10n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextArea from '@nextcloud/vue/components/NcTextArea'
import SuggestField from './SuggestField.vue'
import { createId } from './id.ts'
import { dishHistory, findMatches } from './suggestions.ts'
import { addDays, formatDay, ingredientsToList, lastPosition } from './week.ts'

const props = defineProps<{ store: Store, dish: Dish, today: string }>()
const emit = defineEmits<{ close: [], open: [id: string], listed: [] }>()

/** Also in lib/Service/SyncService.php */
const MAX_INGREDIENTS = 4000

const titleField = ref<InstanceType<typeof SuggestField>>()
const title = ref(props.dish.title)
const ingredients = ref(props.dish.ingredients)
const day = ref(props.dish.day)
// Dragged, or changed on another device: show it, but keep what is being typed here
watch(() => props.dish.title, (value, old) => title.value === old && (title.value = value))
watch(() => props.dish.ingredients, (value, old) => ingredients.value === old && (ingredients.value = value))
watch(() => props.dish.day, (value) => (day.value = value))

const history = computed(() => dishHistory(Object.values(props.store.allDishes.value), props.dish.id))
const suggestions = computed(() => findMatches(history.value, title.value).map(({ key, latest }) => ({ key, name: latest.title })))
/** Ingredients of an earlier dish, waiting for an answer */
const offered = ref('')
/** Ingredients that came from an earlier dish, not typed by hand */
let filled = ''

const isNew = computed(() => !(props.dish.id in props.store.allDishes.value))
const original = computed<Dish | undefined>(() => props.store.allDishes.value[props.dish.leftoversOf])
const dayOptions = computed(() => {
	const options = Array.from({ length: 14 }, (_, index) => addDays(props.today, index))
	return options.includes(day.value) ? options : [day.value, ...options]
})
const removeText = computed(() => {
	if (original.value) {
		return t('mahlzeit', 'Remove leftovers')
	}
	return props.store.dishes.value.some(({ leftoversOf }) => leftoversOf === props.dish.id)
		? t('mahlzeit', 'Remove dish and leftovers')
		: t('mahlzeit', 'Remove dish')
})

/** Sends only what was changed, so the other fields keep what somebody else has entered */
function save() {
	const { id } = props.dish
	// The store is ahead of the props until the next rendering
	const saved = props.store.allDishes.value[id] ?? props.dish
	const next = { title: title.value.trim() || saved.title, ingredients: ingredients.value.trim() }
	if (original.value || next.title === '') {
		return
	}
	if (isNew.value) {
		props.store.change({ type: 'dish', id, fields: { ...next, day: day.value, position: lastPosition(props.store.dishes.value, day.value) } })
		return
	}
	const fields = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== saved[key as keyof typeof next]))
	if (Object.keys(fields).length > 0) {
		props.store.change({ type: 'dish', id, fields })
	}
}

function reuse(key: string) {
	const { latest } = history.value.find((known) => known.key === key)!
	title.value = latest.title
	offered.value = ''
	if (ingredients.value.trim() === '' || ingredients.value === filled) {
		ingredients.value = filled = latest.ingredients
	} else if (latest.ingredients !== ingredients.value.trim()) {
		offered.value = latest.ingredients
	}
	save()
}

function replaceIngredients() {
	ingredients.value = filled = offered.value
	offered.value = ''
	save()
}

function moveTo(value: string) {
	day.value = value
	if (!isNew.value) {
		props.store.change({ type: 'dish', id: props.dish.id, fields: { day: value, position: lastPosition(props.store.dishes.value, value) } })
	}
}

function toList() {
	save()
	props.store.change(...ingredientsToList({ id: props.dish.id, ingredients: ingredients.value }, props.store.allItems.value, props.store.categories.value))
	emit('listed')
}

function planLeftovers() {
	save()
	const id = createId()
	const last = addDays(props.today, 13)
	const next = addDays(day.value, 1)
	const leftoversDay = next > last ? last : next
	props.store.change({ type: 'dish', id, fields: { day: leftoversDay, position: lastPosition(props.store.dishes.value, leftoversDay), leftoversOf: props.dish.id } })
	emit('open', id)
}

let removed = false
function remove() {
	removed = true
	props.store.change({ type: 'dish', id: props.dish.id, fields: { deleted: true } })
	emit('close')
}

// A tap on a button does not end typing on iPhones, and a phone may close the app in the background
const saveIfHidden = () => document.visibilityState === 'hidden' && save()
document.addEventListener('visibilitychange', saveIfHidden)
onBeforeUnmount(() => {
	document.removeEventListener('visibilitychange', saveIfHidden)
	if (!removed) {
		save()
	}
})
</script>

<style scoped>
.form {
	display: grid;
	gap: 16px;
	padding: 4px 16px 16px;
}

/* The form has its own gaps */
.form .offer {
	margin: 0;
}

.offer__buttons {
	display: flex;
	gap: 8px;
	margin-top: 8px;
}

select {
	width: 100%;
	margin: 4px 0 0;
}
</style>
