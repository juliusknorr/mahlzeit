<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar
		:name="original ? t('mahlzeit', 'Leftovers') : isNew ? t('mahlzeit', 'New dish') : t('mahlzeit', 'Edit dish')"
		@opened="isNew && !shared && titleField?.focus()"
		@close="emit('close')">
		<form class="form" @submit.prevent="accept(); emit('close')">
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
				@choose="reuse(history.find(({ key }) => key === $event.key)!.latest)" />
			<Transition name="ideas">
				<div v-if="title === '' && link === '' && ideas.length" class="ideas">
					<div class="ideas__head">
						<span :id="ideasLabel">{{ t('mahlzeit', 'Not had for a while') }}</span>
						<NcButton v-if="ideas.length > shownIdeas.length" variant="tertiary" @click="firstIdea += shownIdeas.length">
							{{ t('mahlzeit', 'More ideas') }}
						</NcButton>
					</div>
					<ul :aria-labelledby="ideasLabel">
						<li v-for="{ key, latest } in shownIdeas" :key="key">
							<NcButton
								class="ideas__button"
								wide
								alignment="start"
								@click="takeIdea(latest, $event)">
								{{ latest.title }}
							</NcButton>
						</li>
					</ul>
				</div>
			</Transition>
			<div v-if="!original" class="recipe">
				<SuggestField
					:modelValue="link"
					:label="cookbook ? t('mahlzeit', 'Recipe link or search in Cookbook') : t('mahlzeit', 'Recipe link')"
					placeholder="https://"
					:inputmode="cookbook ? undefined : 'url'"
					:suggestions="found"
					@update:modelValue="typeLink"
					@change="save(); importLink(false)"
					@keydown.enter.prevent="importLink(true)"
					@choose="importing(getCookbookRecipe($event.key))" />
				<p role="status" :class="{ recipe__error: failed }">
					{{ note }}
				</p>
				<NcButton v-if="importable" @click="importLink(true)">
					{{ t('mahlzeit', 'Load recipe') }}
				</NcButton>
				<NcButton
					v-if="toWebAddress(url)"
					variant="tertiary"
					:href="toWebAddress(url)"
					target="_blank"
					rel="noopener noreferrer">
					<template #icon>
						<NcIconSvgWrapper :path="mdiOpenInNew" />
					</template>
					{{ t('mahlzeit', 'Open recipe') }}
				</NcButton>
			</div>
			<NcNoteCard
				v-if="offered"
				class="offer"
				type="info"
				role="alert">
				{{ t('mahlzeit', 'Replace the current ingredients?') }}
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
				{{ shared ? t('mahlzeit', 'Add to plan') : t('mahlzeit', 'Done') }}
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
import type { Recipe } from './recipe.ts'
import type { Store } from './store.ts'
import type { Dish } from './types.ts'

import { mdiOpenInNew } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextArea from '@nextcloud/vue/components/NcTextArea'
import SuggestField from './SuggestField.vue'
import { createId } from './id.ts'
import { getCookbookRecipe, hasCookbook, importRecipe, searchCookbook, toWebAddress } from './recipe.ts'
import { isInstalled } from './share.ts'
import { dishHistory, findIdeas, findMatches, pickIdeas } from './suggestions.ts'
import { addDays, formatDay, ingredientsToList, lastPosition } from './week.ts'

const props = defineProps<{
	store: Store
	dish: Dish
	today: string
	/** Filled in by another app and not in the plan yet */
	shared?: boolean
}>()
const emit = defineEmits<{ close: [], open: [id: string], listed: [] }>()

/** Also in lib/Service/SyncService.php */
const MAX_INGREDIENTS = 4000

const titleField = ref<InstanceType<typeof SuggestField>>()
const title = ref(props.dish.title)
const ingredients = ref(props.dish.ingredients)
const url = ref(props.dish.url ?? '')
const day = ref(props.dish.day)
// Dragged, or changed on another device: show it, but keep what is being typed here
watch(() => props.dish.title, (value, old) => title.value === old && (title.value = value))
watch(() => props.dish.ingredients, (value, old) => ingredients.value === old && (ingredients.value = value))
watch(() => props.dish.url ?? '', (value, old) => url.value === old && setUrl(value))
watch(() => props.dish.day, (value, old) => day.value === old && (day.value = value))

const history = computed(() => dishHistory(Object.values(props.store.allDishes.value), props.dish.id))
const suggestions = computed(() => findMatches(history.value, title.value).map(({ key, latest }) => ({ key, name: latest.title })))
/** Ingredients of an earlier dish or a recipe, waiting for an answer */
const offered = ref('')
/** What came from an earlier dish or a recipe, not typed by hand */
const filled = { title: props.shared ? props.dish.title : '', ingredients: '', url: '' }

const cookbook = hasCookbook()
/** Content of the field: the link, or words to search in the cookbook */
const link = ref(url.value)
const found = ref<Awaited<ReturnType<typeof searchCookbook>>>([])
const loading = ref(false)
const failed = ref('')
const servings = ref('')
/** A shared link that waits for a tap */
const importable = ref(false)
const offline = computed(() => props.store.status.value === 'offline')
const note = computed(() => {
	if (loading.value) {
		return t('mahlzeit', 'Loading the recipe …')
	}
	return failed.value
		|| (offline.value && t('mahlzeit', 'Importing recipes needs a connection.'))
		|| (servings.value && t('mahlzeit', 'Recipe amount: {servings}', { servings: servings.value }, { escape: false }))
		|| ''
})
/** Grows with every input, so a slow answer to an older one is ignored */
let request = 0
/** Link that is already loaded or came from elsewhere, leaving the field does not load it */
let imported = ''
let searchTimer: ReturnType<typeof setTimeout> | undefined

const isNew = computed(() => !(props.dish.id in props.store.allDishes.value))
const original = computed<Dish | undefined>(() => props.store.allDishes.value[props.dish.leftoversOf])
const dayOptions = computed(() => {
	const options = Array.from({ length: 14 }, (_, index) => addDays(props.today, index))
	return options.includes(day.value) ? options : [day.value, ...options]
})
// What was known when the sidebar opened, so news from other devices do not move the buttons
const { today } = props
const known = isNew.value ? props.store.allDishes.value : {}
const ideas = computed(() => findIdeas(known, day.value, today))
const firstIdea = ref(0)
const shownIdeas = computed(() => pickIdeas(ideas.value, firstIdea.value))
const ideasLabel = useId()
const removeText = computed(() => {
	if (original.value) {
		return t('mahlzeit', 'Remove leftovers')
	}
	return props.store.dishes.value.some(({ leftoversOf }) => leftoversOf === props.dish.id)
		? t('mahlzeit', 'Remove dish and leftovers')
		: t('mahlzeit', 'Remove dish')
})

/** Any page can link here with a dish filled in, so a shared one needs a tap on a button. Closing discards it. */
let accepted = !props.shared
function accept() {
	accepted = true
	save()
}

/** Sends only what was changed, so the other fields keep what somebody else has entered */
function save() {
	const { id } = props.dish
	// The store is ahead of the props until the next rendering
	const saved = props.store.allDishes.value[id] ?? props.dish
	const next = { title: title.value.trim() || saved.title, ingredients: ingredients.value.trim(), url: url.value }
	if (!accepted || original.value || next.title === '') {
		return
	}
	if (isNew.value) {
		props.store.change({ type: 'dish', id, fields: { ...next, day: day.value, position: lastPosition(props.store.dishes.value, day.value) } })
		return
	}
	const fields = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== (saved[key as keyof typeof next] ?? '')))
	if (Object.keys(fields).length > 0) {
		props.store.change({ type: 'dish', id, fields })
	}
}

function takeIdea(dish: Dish, event: MouseEvent) {
	reuse(dish)
	// The button goes away. With a keyboard (no clicks counted) continue in the field
	if (event.detail === 0) {
		titleField.value?.focus()
	}
}

/** @param latest the earlier dish */
function reuse(latest: Dish) {
	title.value = latest.title
	if (url.value === '' || url.value === filled.url) {
		filled.url = latest.url ?? ''
		setUrl(filled.url)
	}
	offerIngredients(latest.ingredients)
	save()
}

/** Fills in the ingredients, or asks first if there are some typed by hand */
function offerIngredients(value: string) {
	offered.value = ''
	if (ingredients.value.trim() === '' || ingredients.value === filled.ingredients) {
		ingredients.value = filled.ingredients = value
	} else if (value !== ingredients.value.trim()) {
		offered.value = value
	}
}

function replaceIngredients() {
	ingredients.value = filled.ingredients = offered.value
	offered.value = ''
	save()
}

function setUrl(value: string) {
	stopRequests()
	url.value = link.value = imported = value
}

/** Also clears what belonged to the last recipe */
function stopRequests() {
	request++
	clearTimeout(searchTimer)
	found.value = []
	loading.value = importable.value = false
	failed.value = servings.value = ''
}

function typeLink(text: string) {
	const typed = Math.abs(text.length - link.value.length) === 1
	stopRequests()
	link.value = text
	const address = toWebAddress(text)
	if (address || text.trim() === '') {
		url.value = address
		// Pasted. Not the paste event, some phone keyboards do without.
		if (address && !typed) {
			importLink(true)
		}
	} else if (cookbook && text.trim().length > 1 && !/^https?:/i.test(text.trim())) {
		const current = request
		searchTimer = setTimeout(async () => {
			const recipes = await searchCookbook(text).catch(() => [])
			if (current === request) {
				found.value = recipes
			}
		}, 300)
	}
}

/** @param again also if this link was the last one that was loaded */
function importLink(again: boolean) {
	const address = toWebAddress(link.value)
	if (address && !loading.value && (again || address !== imported)) {
		imported = address
		save()
		importing(importRecipe(address))
	}
}

/** Fills in a recipe. The link stays with the dish, also when the page cannot be read. */
async function importing(answer: Promise<Recipe>) {
	stopRequests()
	const current = request
	loading.value = true
	try {
		const recipe = await answer
		if (current !== request) {
			return
		}
		setUrl(recipe.url)
		servings.value = recipe.servings
		if (title.value.trim() === '' || title.value === filled.title) {
			title.value = filled.title = recipe.title.slice(0, 255)
		}
		offerIngredients(recipe.ingredients.join('\n').slice(0, MAX_INGREDIENTS))
		save()
	} catch (error) {
		if (current === request) {
			loading.value = false
			const status = (error as { response?: { status?: number } }).response?.status
			importable.value = Boolean(props.shared) && status === undefined
			failed.value = status === undefined
				? t('mahlzeit', 'Importing recipes needs a connection.')
				: status === 422 ? t('mahlzeit', 'This page has no recipe data.') : t('mahlzeit', 'The recipe could not be loaded.')
		}
	}
}

function moveTo(value: string) {
	day.value = value
	if (!isNew.value) {
		props.store.change({ type: 'dish', id: props.dish.id, fields: { day: value, position: lastPosition(props.store.dishes.value, value) } })
	}
}

function toList() {
	accept()
	props.store.change(...ingredientsToList({ id: props.dish.id, ingredients: ingredients.value }, props.store.allItems.value, props.store.categories.value))
	emit('listed')
}

function planLeftovers() {
	accept()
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

onMounted(() => {
	if (props.shared && url.value !== '') {
		// The server loads the page then, that must not happen just because somebody followed a link
		if (isInstalled()) {
			importLink(true)
		} else {
			importable.value = true
		}
	}
})

// A tap on a button does not end typing on iPhones, and a phone may close the app in the background
const saveIfHidden = () => document.visibilityState === 'hidden' && save()
document.addEventListener('visibilitychange', saveIfHidden)
onBeforeUnmount(() => {
	stopRequests()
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

.ideas__head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	min-height: 44px;
	color: var(--color-text-maxcontrast);
}

.ideas ul {
	display: grid;
	gap: 4px;
}

.ideas li {
	min-width: 0;
	list-style: none;
}

.ideas .ideas__button {
	min-height: 44px;
	font-weight: normal;
}

/* Keeps its place for a moment, so a second tap does not hit what moves up */
.ideas-leave-active {
	transition: opacity .4s step-start;
	pointer-events: none;
}

.ideas-leave-to {
	opacity: 0;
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

.recipe {
	display: grid;
	gap: 4px;
	justify-items: start;
}

.recipe > :first-child {
	width: 100%;
}

.recipe p {
	color: var(--color-text-maxcontrast);
}

.recipe .recipe__error {
	color: var(--color-text-error);
}

select {
	width: 100%;
	margin: 4px 0 0;
}
</style>
