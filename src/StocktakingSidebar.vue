<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Stocktaking')" @close="emit('close')">
		<div v-if="place && !reviewing" class="stocktaking">
			<div>
				<label for="mahlzeit-stocktaking">{{ t('mahlzeit', 'Place') }}</label>
				<select id="mahlzeit-stocktaking" v-model="placeId">
					<option v-for="{ id, name } in pantry.places.value" :key="id" :value="id">
						{{ name }}
					</option>
				</select>
			</div>
			<NcButton wide @click="scan">
				<template #icon>
					<NcIconSvgWrapper :path="mdiBarcodeScan" />
				</template>
				{{ t('mahlzeit', 'Count with the scanner') }}
			</NcButton>
			<ul>
				<li v-for="product in products.slice(0, limit)" :key="product.id">
					<span class="stocktaking__name">{{ product.name }}<small>{{ hint(product) }}</small></span>
					<StockControl
						:pantry="pantry"
						:product="product"
						:place="place"
						stocktaking />
				</li>
			</ul>
			<NcButton
				v-if="products.length > limit"
				variant="tertiary"
				wide
				@click="limit = Infinity">
				{{ t('mahlzeit', 'Show all {count}', { count: products.length }) }}
			</NcButton>
			<p v-if="products.length && pantry.counting.value" class="hint">
				{{ t('mahlzeit', 'Tap "?" if the number is right.') }}
			</p>
			<form @submit.prevent="add(found)">
				<SuggestField
					v-model="found"
					:label="t('mahlzeit', 'Something else is here')"
					maxlength="255"
					enterkeyhint="done"
					:suggestions="suggestions"
					@choose="add($event.name)" />
				<NcButton type="submit" :disabled="found.trim() === ''" :aria-label="t('mahlzeit', 'Add')">
					<template #icon>
						<NcIconSvgWrapper :path="mdiPlus" />
					</template>
				</NcButton>
			</form>
			<PantryMessage :pantry="pantry" />
			<NcButton variant="primary" wide @click="reviewing = true">
				{{ t('mahlzeit', 'Continue') }}
			</NcButton>
			<NcButton
				v-if="open.length < products.length"
				variant="tertiary"
				wide
				@click="pantry.forgetNotes(place.id)">
				{{ t('mahlzeit', 'Start again') }}
			</NcButton>
			<p class="hint">
				{{ t('mahlzeit', 'The stock is changed in the last step. Until then the numbers stay on this device.') }}
			</p>
		</div>

		<form v-else-if="place" class="stocktaking" @submit.prevent="finish">
			<h3>{{ place.name }}</h3>
			<fieldset v-if="open.length">
				<legend>{{ n('mahlzeit', '%n product was not counted', '%n products were not counted', open.length) }}</legend>
				<p class="hint">
					{{ open.slice(0, limit).map(({ name }) => name).join(', ') }}
				</p>
				<NcCheckboxRadioSwitch
					v-model="rest"
					type="radio"
					name="mahlzeit-rest"
					value="keep">
					{{ t('mahlzeit', 'Leave as it was') }}
				</NcCheckboxRadioSwitch>
				<NcCheckboxRadioSwitch
					v-model="rest"
					type="radio"
					name="mahlzeit-rest"
					value="gone">
					{{ t('mahlzeit', 'Is not there any more') }}
				</NcCheckboxRadioSwitch>
			</fieldset>
			<NcNoteCard v-if="outdated.length" type="warning">
				{{ t('mahlzeit', 'The stock has changed since these were counted, they stay as they are: {names}', { names: outdated.map(({ name }) => name).join(', ') }, { escape: false }) }}
			</NcNoteCard>
			<div>
				<h3>{{ t('mahlzeit', 'Changes') }}</h3>
				<p v-if="differences.length === 0" class="hint">
					{{ t('mahlzeit', 'None') }}
				</p>
				<ul>
					<li v-for="{ product, old, value } in differences" :key="product.id">
						<span class="stocktaking__name">{{ product.name }}</span>
						<span>{{ show(old) }} → <strong>{{ show(value) }}</strong></span>
					</li>
				</ul>
			</div>
			<NcCheckboxRadioSwitch v-model="toList">
				{{ t('mahlzeit', 'Put what is missing on the shopping list') }}
			</NcCheckboxRadioSwitch>
			<NcButton type="submit" variant="primary" wide>
				{{ t('mahlzeit', 'Save') }}
			</NcButton>
			<NcButton wide @click="reviewing = false">
				{{ t('mahlzeit', 'Back') }}
			</NcButton>
		</form>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Suggestion } from './SuggestField.vue'
import type { Product } from './types.ts'

import { mdiBarcodeScan, mdiPlus } from '@mdi/js'
import { n, t } from '@nextcloud/l10n'
import { computed, ref, watch } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import PantryMessage from './PantryMessage.vue'
import StockControl from './StockControl.vue'
import SuggestField from './SuggestField.vue'
import { levelName } from './pantry.ts'
import { findMatches } from './suggestions.ts'

const chosen = defineModel<string>('place', { required: true })
const props = defineProps<{ pantry: Pantry }>()
const emit = defineEmits<{ close: [], scan: [] }>()
const place = computed(() => props.pantry.places.value.find(({ id }) => id === chosen.value) ?? props.pantry.places.value[0])
const placeId = computed({
	get: () => place.value?.id ?? '',
	set: (id) => (chosen.value = id),
})
const reviewing = ref(false)
const rest = ref<'keep' | 'gone'>('keep')
// Also when somebody else has removed the place: what was chosen for it must not empty the next one
watch(placeId, () => {
	reviewing.value = false
	rest.value = 'keep'
	props.pantry.forgetMessage()
})
const toList = ref(props.pantry.emptyRule.value !== 'ask')
const found = ref('')
/** See PantryView.vue */
const limit = ref(100)

const isNoted = ({ id }: Product) => props.pantry.noted(id, placeId.value) !== undefined
/** What should be here, and what was found */
const isOutdated = ({ id }: Product) => props.pantry.isOutdated(id, placeId.value)
const products = computed(() => props.pantry.products.value.filter((product) => isNoted(product) || isOutdated(product) || props.pantry.amount(product.id, placeId.value) > 0))
const outdated = computed(() => products.value.filter(isOutdated))
const open = computed(() => products.value.filter((product) => !isNoted(product) && !isOutdated(product)))
const differences = computed(() => props.pantry.findDifferences(placeId.value, rest.value === 'gone'))
const suggestions = computed<Suggestion[]>(() => {
	const here = new Set(products.value.map(({ id }) => id))
	const others = props.pantry.products.value.filter(({ id }) => !here.has(id)).map((product) => ({ key: product.name.toLowerCase(), count: 1, latest: product }))
	return findMatches(others, found.value).map(({ key, latest: { name, categoryId } }) => ({ key, name, picture: { categoryId } }))
})

const show = (value: number) => props.pantry.counting.value ? String(value) : levelName(value)
function hint(product: Product): string {
	return isNoted(product)
		? t('mahlzeit', 'Counted')
		: isOutdated(product)
			? t('mahlzeit', 'Has changed since it was counted')
			: t('mahlzeit', 'Should be: {amount}', { amount: show(props.pantry.amount(product.id, placeId.value)) })
}

function scan() {
	// The scanner needs to know it too, if it was never chosen
	chosen.value = placeId.value
	emit('scan')
}

function add(name: string) {
	if (name.trim() !== '') {
		const { product, changes } = props.pantry.prepare(name)
		// What is in the list already is counted there
		if (!products.value.some(({ id }) => id === product.id)) {
			props.pantry.noteOne(product, placeId.value, changes)
		}
		found.value = ''
	}
}

function finish() {
	props.pantry.finishStocktaking(placeId.value, rest.value === 'gone', toList.value)
	emit('close')
}
</script>

<style scoped>
.stocktaking {
	display: grid;
	gap: 16px;
	padding: 4px 16px 16px;
}

li {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: 48px;
}

.stocktaking__name {
	flex: 1;
	min-width: 0;
	font-weight: 600;
	overflow-wrap: anywhere;
}

small,
.hint {
	color: var(--color-text-maxcontrast);
}

small {
	display: block;
	font-weight: normal;
}

select {
	width: 100%;
	margin: 4px 0 0;
}

form:not(.stocktaking) {
	display: flex;
	align-items: end;
	gap: 8px;
}

legend,
h3 {
	margin: 0;
	font-size: 16px;
	font-weight: bold;
}
</style>
