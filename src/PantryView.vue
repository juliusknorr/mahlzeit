<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="pantry">
		<div class="pantry__head">
			<h2>{{ t('mahlzeit', 'Pantry') }}</h2>
			<NcButton class="pantry__stocktaking" variant="tertiary" @click="emit('open', 'stocktaking')">
				{{ t('mahlzeit', 'Stocktaking') }}
			</NcButton>
			<NcButton
				variant="tertiary"
				:aria-label="t('mahlzeit', 'Set up the pantry')"
				:title="t('mahlzeit', 'Set up the pantry')"
				@click="emit('open', 'pantry')">
				<template #icon>
					<NcIconSvgWrapper :path="mdiCogOutline" />
				</template>
			</NcButton>
		</div>

		<div class="pantry__scan">
			<NcButton variant="primary" wide @click="emit('open', 'scan-empty')">
				<template #icon>
					<NcIconSvgWrapper :path="mdiBarcodeScan" />
				</template>
				{{ t('mahlzeit', 'Scan empty') }}
			</NcButton>
			<NcButton variant="primary" wide @click="emit('open', 'scan-buy')">
				<template #icon>
					<NcIconSvgWrapper :path="mdiBarcodeScan" />
				</template>
				{{ t('mahlzeit', 'Scan shopping') }}
			</NcButton>
		</div>

		<form class="pantry__find" @submit.prevent="add">
			<NcTextField
				v-model="text"
				:label="t('mahlzeit', 'Find or add')"
				maxlength="255"
				enterkeyhint="done" />
			<NcButton type="submit" :disabled="!isNew" :aria-label="t('mahlzeit', 'Add to the pantry')">
				<template #icon>
					<NcIconSvgWrapper :path="mdiPlus" />
				</template>
			</NcButton>
		</form>

		<!-- One after the other on a phone, next to each other on a wide screen -->
		<div class="pantry__filter" role="group" :aria-label="t('mahlzeit', 'Places')">
			<NcButton
				v-for="{ id, name } in [{ id: '', name: t('mahlzeit', 'All') }, ...pantry.places.value]"
				:key="id"
				:pressed="shown === id"
				@click="chosen = id">
				{{ name }}
			</NcButton>
		</div>

		<div class="pantry__places">
			<section v-for="{ place, products } in groups" :key="place.id">
				<h3>{{ place.name }}</h3>
				<p v-if="products.length === 0" class="pantry__none">
					{{ t('mahlzeit', 'Nothing here') }}
				</p>
				<ul>
					<li v-for="product in products.slice(0, limit)" :key="product.id">
						<button type="button" class="product" @click="emit('open', product.id)">
							<ItemPicture :name="product.name" :categoryId="product.categoryId" :chosen="pictures.get(product.name.toLowerCase())" />
							<span>{{ product.name }}</span>
						</button>
						<StockControl :pantry="pantry" :product="product" :place="place" />
					</li>
				</ul>
				<NcButton
					v-if="products.length > limit"
					variant="tertiary"
					wide
					@click="limit = Infinity">
					{{ t('mahlzeit', 'Show all {count}', { count: products.length }) }}
				</NcButton>
			</section>
		</div>

		<section v-if="gone.length">
			<h3>{{ t('mahlzeit', 'Empty') }}</h3>
			<ul class="pantry__gone">
				<li v-for="product in gone.slice(0, limit)" :key="product.id">
					<button type="button" class="product" @click="emit('open', product.id)">
						<ItemPicture :name="product.name" :categoryId="product.categoryId" :chosen="pictures.get(product.name.toLowerCase())" />
						<span>{{ product.name }}<small v-if="open.has(product.name.toLowerCase())">{{ t('mahlzeit', 'Already on the list') }}</small></span>
					</button>
				</li>
			</ul>
			<NcButton
				v-if="gone.length > limit"
				variant="tertiary"
				wide
				@click="limit = Infinity">
				{{ t('mahlzeit', 'Show all {count}', { count: gone.length }) }}
			</NcButton>
		</section>
	</div>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Store } from './store.ts'

import { mdiBarcodeScan, mdiCogOutline, mdiPlus } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ItemPicture from './ItemPicture.vue'
import StockControl from './StockControl.vue'
import { chosenPictures } from './pictures.ts'
import { openKeys } from './suggestions.ts'

const props = defineProps<{ store: Store, pantry: Pantry }>()
/** Id of a product, "pantry", "stocktaking", "scan-empty" or "scan-buy" */
const emit = defineEmits<{ open: [id: string] }>()

/** Rows per place. A phone needs seconds for a thousand, and the search finds all of them. */
const limit = ref(100)
const text = ref('')
const chosen = ref('')
/** All of them when the chosen one is gone */
const shown = computed(() => props.pantry.places.value.some(({ id }) => id === chosen.value) ? chosen.value : '')
const pictures = computed(() => chosenPictures(props.store.allItems.value))
const open = computed(() => openKeys(props.store.items.value))

const found = computed(() => {
	const query = text.value.trim().toLowerCase()
	return props.pantry.products.value.filter(({ name }) => name.toLowerCase().includes(query))
})
const isNew = computed(() => text.value.trim() !== '' && !props.pantry.findProduct(text.value))
const groups = computed(() => props.pantry.places.value
	.filter(({ id }) => shown.value === '' || id === shown.value)
	.map((place) => ({ place, products: found.value.filter(({ id }) => props.pantry.amount(id, place.id) > 0) })))
const gone = computed(() => found.value.filter(({ id, placeId }) => props.pantry.total(id) === 0 && (shown.value === '' || placeId === shown.value)))

function add() {
	const place = shown.value || props.pantry.places.value[0]?.id
	if (isNew.value && place) {
		const { product, changes } = props.pantry.prepare(text.value)
		props.pantry.buy(product, place, changes)
		text.value = ''
	}
}
</script>

<style scoped>
.pantry__head,
.pantry__find,
.pantry__scan {
	display: flex;
	align-items: center;
	gap: 8px;
}

.pantry__head {
	justify-content: space-between;
}

.pantry__stocktaking {
	margin-inline-start: auto;
}

.pantry__find {
	align-items: end;
	margin: 12px 0 8px;
}

.pantry__scan,
.pantry__find {
	max-width: 560px;
}

h2 {
	margin: 0;
	font-size: 22px;
}

h3 {
	margin: 16px 0 4px;
	font-size: 16px;
	font-weight: bold;
}

.pantry__filter {
	display: flex;
	gap: 8px;
	margin: 0 -4px;
	padding: 4px;
	overflow-x: auto;
}

.pantry__filter > * {
	flex: none;
}

.pantry__places {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
	gap: 0 32px;
}

.pantry__none,
small {
	color: var(--color-text-maxcontrast);
}

small {
	display: block;
	font-weight: normal;
}

li {
	display: flex;
	align-items: center;
	gap: 4px;
}

/* Nextcloud styles every button, this one is the whole row */
.product {
	display: flex;
	flex: 1;
	align-items: center;
	gap: 8px;
	min-width: 0;
	min-height: 52px;
	margin: 0;
	padding: 4px;
	border: 0;
	background: transparent;
	box-shadow: none;
	color: inherit;
	font-weight: 600;
	text-align: start;
	white-space: normal;
	overflow-wrap: anywhere;
}

.product:hover {
	background: var(--color-background-hover);
}

.pantry__gone {
	opacity: .8;
}
</style>
