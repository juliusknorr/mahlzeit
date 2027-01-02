<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="product.name" @close="emit('close')">
		<div class="product">
			<ul>
				<li v-for="place in pantry.places.value" :key="place.id">
					<span>{{ place.name }}</span>
					<StockControl :pantry="pantry" :product="product" :place="place" />
				</li>
			</ul>
			<PantryMessage :pantry="pantry" />
			<form class="product" @submit.prevent="emit('close')">
				<NcTextField
					:modelValue="product.name"
					:label="t('mahlzeit', 'Name')"
					maxlength="255"
					@change="rename" />
				<div>
					<label for="mahlzeit-product-category">{{ t('mahlzeit', 'Category') }}</label>
					<select id="mahlzeit-product-category" :value="categoryId" @change="save({ categoryId: ($event.target as HTMLSelectElement).value })">
						<option v-for="category in store.categories.value" :key="category.id" :value="category.id">
							{{ category.name }}
						</option>
						<option value="">
							{{ t('mahlzeit', 'Other') }}
						</option>
					</select>
				</div>
				<NcTextField
					v-if="pantry.emptyRule.value === 'minimum' && pantry.counting.value"
					:modelValue="String(product.minimum)"
					type="number"
					min="1"
					:max="MAX_PACKS"
					:label="t('mahlzeit', 'On the list with fewer than')"
					@change="saveMinimum" />
				<div v-if="codes.length">
					<h3>{{ t('mahlzeit', 'Barcodes') }}</h3>
					<ul>
						<li v-for="{ id } in codes" :key="id">
							<span>{{ id }}</span>
							<NcButton
								variant="tertiary"
								:aria-label="t('mahlzeit', 'Remove {name}', { name: id })"
								@click="store.change({ type: 'barcode', id, fields: { deleted: true } })">
								<template #icon>
									<NcIconSvgWrapper :path="mdiTrashCanOutline" />
								</template>
							</NcButton>
						</li>
					</ul>
				</div>
				<NcButton type="submit" variant="primary" wide>
					{{ t('mahlzeit', 'Done') }}
				</NcButton>
				<NcButton variant="error" wide @click="remove">
					{{ t('mahlzeit', 'Remove from the pantry') }}
				</NcButton>
			</form>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Store } from './store.ts'
import type { Product } from './types.ts'

import { mdiTrashCanOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import PantryMessage from './PantryMessage.vue'
import StockControl from './StockControl.vue'
import { MAX_PACKS } from './pantry.ts'

const props = defineProps<{ store: Store, pantry: Pantry, product: Product }>()
const emit = defineEmits<{ close: [] }>()

const codes = computed(() => props.pantry.codesOf(props.product.id))
const categoryId = computed(() => props.store.categories.value.some(({ id }) => id === props.product.categoryId) ? props.product.categoryId : '')

function save(fields: Partial<Omit<Product, 'id'>>) {
	props.store.change({ type: 'product', id: props.product.id, fields })
}

function rename(event: Event) {
	const input = event.target as HTMLInputElement
	const name = input.value.trim()
	const other = props.pantry.findProduct(name)
	// Two with the same name could not be told apart
	if (name === '' || (other && other.id !== props.product.id)) {
		input.value = props.product.name
	} else {
		save({ name })
	}
}

function saveMinimum(event: Event) {
	const input = event.target as HTMLInputElement
	const minimum = Number(input.value)
	if (Number.isInteger(minimum) && minimum >= 1 && minimum <= MAX_PACKS) {
		save({ minimum })
	} else {
		input.value = String(props.product.minimum)
	}
}

function remove() {
	props.pantry.remove(props.product)
	emit('close')
}
</script>

<style scoped>
.product {
	display: grid;
	gap: 16px;
}

div.product {
	padding: 4px 16px 16px;
}

li {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-height: 48px;
}

h3 {
	margin: 0;
	font-size: 16px;
	font-weight: bold;
}

select {
	width: 100%;
	margin: 4px 0 0;
}
</style>
