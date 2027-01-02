<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="start === 'count' ? t('mahlzeit', 'Count with the scanner') : t('mahlzeit', 'Scan')" @close="emit('close')">
		<div class="scan">
			<div
				v-if="mode !== 'count'"
				class="scan__modes"
				role="group"
				:aria-label="t('mahlzeit', 'What has happened?')">
				<NcButton wide :pressed="mode === 'empty'" @click="switchTo('empty')">
					{{ t('mahlzeit', 'Is empty') }}
				</NcButton>
				<NcButton wide :pressed="mode === 'buy'" @click="switchTo('buy')">
					{{ t('mahlzeit', 'Was bought') }}
				</NcButton>
			</div>

			<div v-if="mode === 'buy'" class="scan__place">
				<label for="mahlzeit-place">{{ t('mahlzeit', 'Goes to') }}</label>
				<select id="mahlzeit-place" v-model="placeId">
					<option v-for="place in pantry.places.value" :key="place.id" :value="place.id">
						{{ place.name }}
					</option>
				</select>
			</div>

			<div v-show="!failed" class="scan__camera" :class="{ 'scan__camera--hit': hit }">
				<video ref="video" playsinline muted />
			</div>
			<NcNoteCard v-if="failed" type="warning">
				{{ t('mahlzeit', 'The camera does not work here. It needs https and the permission of the browser. The number below the bars works too.') }}
			</NcNoteCard>

			<div
				v-if="choice"
				ref="question"
				class="scan__question"
				tabindex="-1">
				<p>{{ t('mahlzeit', '{name} is in several places. Which one is empty?', { name: choice.product.name }, { escape: false }) }}</p>
				<NcButton
					v-for="place in pantry.placesOf(choice.product.id)"
					:key="place.id"
					wide
					@click="take(choice.product, place.id, choice.changes)">
					{{ pantry.counting.value ? t('mahlzeit', '{place} ({count})', { place: place.name, count: pantry.amount(choice.product.id, place.id) }, { escape: false }) : place.name }}
				</NcButton>
				<NcButton variant="tertiary" wide @click="forget">
					{{ t('mahlzeit', 'Cancel') }}
				</NcButton>
			</div>
			<form v-else-if="code" class="scan__question" @submit.prevent="save(name)">
				<p>{{ t('mahlzeit', 'New barcode {code}. What is it?', { code }) }}</p>
				<SuggestField
					ref="field"
					v-model="name"
					class="scan__name"
					:label="t('mahlzeit', 'Name')"
					maxlength="255"
					enterkeyhint="done"
					:suggestions="suggestions"
					:showTrailingButton="name !== ''"
					trailingButtonIcon="close"
					:trailingButtonLabel="t('mahlzeit', 'Clear')"
					@trailingButtonClick="name = ''; field?.focus()"
					@choose="save($event.name)" />
				<p class="hint" role="status">
					<template v-if="lookup === 'busy'">
						{{ t('mahlzeit', 'Looking for the name …') }}
					</template>
					<template v-else-if="lookup === 'none' && name === ''">
						{{ t('mahlzeit', 'No name found, please enter one.') }}
					</template>
					<a
						v-else-if="suggestion !== '' && name === suggestion"
						:href="`https://world.openfoodfacts.org/product/${code}`"
						target="_blank"
						rel="noreferrer">{{ t('mahlzeit', 'Suggestion from Open Food Facts, it can be changed') }}</a>
				</p>
				<p class="hint">
					{{ t('mahlzeit', 'Remembered for the next time. A product can have several barcodes.') }}
				</p>
				<NcButton
					type="submit"
					variant="primary"
					wide
					:disabled="name.trim() === ''">
					{{ t('mahlzeit', 'Save') }}
				</NcButton>
				<NcButton wide @click="forget">
					{{ t('mahlzeit', 'Cancel') }}
				</NcButton>
			</form>

			<PantryMessage :pantry="pantry" />

			<form class="scan__number" @submit.prevent="type">
				<NcTextField
					v-model="typed"
					inputmode="numeric"
					:label="t('mahlzeit', 'Number below the bars')"
					:error="wrong"
					:helperText="wrong ? t('mahlzeit', 'This number is not complete or has a typo.') : undefined"
					maxlength="20"
					@update:modelValue="wrong = false" />
				<NcButton type="submit" :disabled="typed.trim() === ''">
					{{ t('mahlzeit', 'OK') }}
				</NcButton>
			</form>
			<NcButton
				v-if="mode === 'count'"
				variant="primary"
				wide
				@click="emit('close')">
				{{ t('mahlzeit', 'Back to stocktaking') }}
			</NcButton>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Store } from './store.ts'
import type { Suggestion } from './SuggestField.vue'
import type { Change, Product } from './types.ts'

import { t } from '@nextcloud/l10n'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import PantryMessage from './PantryMessage.vue'
import SuggestField from './SuggestField.vue'
import { readCode } from './pantry.ts'
import { chosenPictures } from './pictures.ts'
import { findProductName } from './productNames.ts'
import { startScanner } from './scanner.ts'
import { findMatches, itemHistory } from './suggestions.ts'
import { useRemembered } from './view.ts'

const props = defineProps<{ store: Store, pantry: Pantry, start: 'empty' | 'buy' | 'count', countIn?: string }>()
const emit = defineEmits<{ close: [] }>()

const mode = ref(props.start)
/** Each phone remembers where things were put last */
const remembered = useRemembered('place')
const placeId = computed({
	get: () => (props.pantry.places.value.find(({ id }) => id === remembered.value) ?? props.pantry.places.value[0])?.id ?? '',
	set: (id) => (remembered.value = id),
})

// Somebody else has removed the place that is being counted
watch(() => props.start === 'count' && !props.pantry.places.value.some(({ id }) => id === props.countIn), (isGone) => isGone && emit('close'))

/** Scanned and not known yet */
const code = ref('')
const name = ref('')
/** Is in several places */
const choice = ref<{ product: Product, changes: Change[] }>()
/** Open Food Facts is asked for the code */
const lookup = ref<'' | 'busy' | 'none'>('')
const suggestion = ref('')
let asked = 0
let last = ''
const typed = ref('')
const wrong = ref(false)
const failed = ref(false)
const hit = ref(false)
const video = useTemplateRef('video')
const field = useTemplateRef('field')
const question = useTemplateRef('question')

const pictures = computed(() => chosenPictures(props.store.allItems.value))
const suggestions = computed<Suggestion[]>(() => {
	const products = props.pantry.products.value.map((product) => ({ key: product.name.toLowerCase(), count: 1, latest: product }))
	const known = new Set(products.map(({ key }) => key))
	const items = itemHistory(props.store.allItems.value).filter(({ key }) => !known.has(key))
	return findMatches<{ name: string, categoryId: string }>([...products, ...items], name.value)
		.map(({ key, latest }) => ({ key, name: latest.name, picture: { categoryId: latest.categoryId, chosen: pictures.value.get(key) } }))
})

function forget() {
	code.value = ''
	name.value = ''
	lookup.value = ''
	suggestion.value = ''
	asked++
	choice.value = undefined
}

/** The number of packs while somebody types it. To leave it saves it. */
const typingField = () => (document.activeElement as HTMLElement | null)?.closest<HTMLInputElement>('.packs input')

function switchTo(next: 'empty' | 'buy') {
	if (next === mode.value) {
		return
	}
	typingField()?.blur()
	mode.value = next
	if (!props.pantry.message.value?.ask) {
		props.pantry.forgetMessage()
	}
	choice.value = undefined
}

function take(product: Product, from: string | undefined, changes: Change[]) {
	props.pantry.take(product, from, changes)
	forget()
}

async function count(product: Product, changes: Change[] = []) {
	if (mode.value === 'count') {
		props.pantry.noteOne(product, props.countIn!, changes)
		forget()
		return
	}
	if (mode.value === 'buy') {
		props.pantry.buy(product, placeId.value, changes)
		forget()
		return
	}
	const places = props.pantry.placesOf(product.id)
	if (places.length < 2) {
		take(product, places[0]?.id, changes)
		return
	}
	forget()
	props.pantry.forgetMessage()
	choice.value = { product, changes }
	await nextTick()
	question.value?.focus()
}

/** Nobody has to wait for it, and what was typed in the meantime stays */
async function suggestName(found: string) {
	const mine = ++asked
	// Screen readers only read what changes in a place that is there already
	await nextTick()
	lookup.value = 'busy'
	let answer = ''
	let isUnknown = false
	try {
		answer = await findProductName(found)
	} catch (error) {
		isUnknown = (error as { response?: { status?: number } }).response?.status === 404
	}
	// Somebody has gone on, maybe even back to the same one
	if (mine !== asked) {
		return
	}
	lookup.value = isUnknown ? 'none' : ''
	if (answer !== '' && name.value === '') {
		name.value = suggestion.value = answer
		await nextTick()
		// So typing replaces it
		if (document.activeElement?.closest('.scan__name')) {
			field.value?.select()
		}
	}
}

async function read(text: string) {
	const found = readCode(text)
	if (found === '') {
		return false
	}
	last = found
	hit.value = true
	setTimeout(() => (hit.value = false), 600)
	navigator.vibrate?.(60)
	const product = props.pantry.findCode(found)
	if (product) {
		await count(product)
	} else if (found !== code.value) {
		forget()
		props.pantry.forgetMessage()
		code.value = found
		// Shops print their own with a 2 at the start, they mean something else everywhere
		if (props.pantry.suggesting.value && !/^2\d{12}$/.test(found)) {
			suggestName(found)
		}
		await nextTick()
		field.value?.focus()
	}
	return true
}

async function type() {
	if (await read(typed.value)) {
		typed.value = ''
	} else {
		wrong.value = true
	}
}

function save(text: string) {
	if (text.trim() !== '') {
		const { product, changes } = props.pantry.prepare(text, code.value)
		count(product, changes)
	}
}

/** One pack after the other: the next one waits until the question is answered */
function readPicture(text: string) {
	// Somebody types how many there are, with the same pack in the other hand
	const typing = typingField()
	if (code.value === '' && !choice.value && !(typing && readCode(text) === last)) {
		// Saves what was typed before the next one
		typing?.blur()
		// It was the last one, and that question comes first
		if (!typing || !props.pantry.message.value?.ask) {
			read(text)
		}
	}
}

let camera: AbortController | undefined
async function startCamera() {
	camera?.abort()
	const { signal } = camera = new AbortController()
	try {
		await startScanner(video.value!, readPicture, signal)
		failed.value = false
	} catch {
		failed.value = !signal.aborted
	}
}
/** No camera while nobody looks */
function onVisibility() {
	if (document.hidden) {
		camera?.abort()
	} else {
		startCamera()
	}
}
onMounted(() => {
	props.pantry.forgetMessage()
	startCamera()
	document.addEventListener('visibilitychange', onVisibility)
})
onUnmounted(() => {
	camera?.abort()
	document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<style scoped>
.scan {
	display: grid;
	gap: 12px;
	padding: 4px 16px 16px;
}

.scan__modes,
.scan__place,
.scan__number {
	display: flex;
	align-items: center;
	gap: 8px;
}

.scan__number {
	align-items: start;
}

.scan__number > :last-child {
	flex: none;
	margin-top: 6px;
}

select {
	flex: 1;
	min-width: 0;
	margin: 0;
}

.scan__camera {
	height: 220px;
	border: 4px solid transparent;
	border-radius: var(--border-radius-container);
	background: #222;
	overflow: hidden;
}

.scan__camera--hit {
	border-color: var(--color-border-success, var(--color-success));
}

video {
	display: block;
	width: 100%;
	height: 100%;
	object-fit: cover;
}

.scan__question {
	display: grid;
	gap: 8px;
	padding: 12px;
	border-radius: var(--border-radius-container);
	background: var(--color-background-dark);
}

.hint a {
	text-decoration: underline;
}

.hint:empty {
	margin: 0;
}

.hint {
	color: var(--color-text-maxcontrast);
}
</style>
