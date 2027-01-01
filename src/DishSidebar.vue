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
			<NcTextField
				v-else
				ref="titleField"
				v-model="title"
				:label="t('mahlzeit', 'Dish')"
				:placeholder="t('mahlzeit', 'For example pizza')"
				maxlength="255"
				@change="save" />
			<div>
				<label for="mahlzeit-day">{{ t('mahlzeit', 'Day') }}</label>
				<select id="mahlzeit-day" :value="day" @change="moveTo(($event.target as HTMLSelectElement).value)">
					<option v-for="option in dayOptions" :key="option" :value="option">
						{{ formatDay(option) }}
					</option>
				</select>
			</div>
			<template v-if="!original">
				<NcTextArea
					v-model="ingredients"
					:label="t('mahlzeit', 'Ingredients, one per line')"
					rows="6"
					resize="vertical"
					:maxlength="MAX_INGREDIENTS"
					@change="save" />
				<NcButton
					variant="primary"
					wide
					:disabled="title.trim() === '' || ingredients.trim() === ''"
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
import NcTextArea from '@nextcloud/vue/components/NcTextArea'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import { createId } from './id.ts'
import { addDays, formatDay, ingredientsToList, lastPosition } from './week.ts'

const props = defineProps<{ store: Store, dish: Dish, today: string }>()
const emit = defineEmits<{ close: [], open: [id: string], listed: [] }>()

/** Also in lib/Service/SyncService.php */
const MAX_INGREDIENTS = 4000

const titleField = ref<InstanceType<typeof NcTextField>>()
const title = ref(props.dish.title)
const ingredients = ref(props.dish.ingredients)
const day = ref(props.dish.day)
// Dragged, or changed on another device: show it, but keep what is being typed here
watch(() => props.dish.title, (value, old) => title.value === old && (title.value = value))
watch(() => props.dish.ingredients, (value, old) => ingredients.value === old && (ingredients.value = value))
watch(() => props.dish.day, (value) => (day.value = value))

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

select {
	width: 100%;
	margin: 4px 0 0;
}
</style>
