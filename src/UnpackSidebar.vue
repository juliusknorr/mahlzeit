<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Put away')" @close="emit('close')">
		<form class="unpack" @submit.prevent="unpack">
			<p>{{ t('mahlzeit', 'Where does everything go? This empties the trolley.') }}</p>
			<ul>
				<li v-for="row in rows" :key="row.item.id">
					<div class="unpack__item">
						<ItemPicture :name="row.item.name" :categoryId="row.item.categoryId" :chosen="pictures.get(row.item.name.toLowerCase())" />
						<span class="unpack__name">{{ row.item.name }} <small>{{ row.item.amount }}</small></span>
						<input
							v-if="pantry.counting.value && row.placeId !== ''"
							v-model.number="row.packs"
							type="number"
							min="1"
							:max="MAX_PACKS"
							required
							:aria-label="t('mahlzeit', 'Packs of {name}', { name: row.item.name }, { escape: false })">
					</div>
					<select v-model="row.placeId" :aria-label="t('mahlzeit', 'Place for {name}', { name: row.item.name }, { escape: false })">
						<option value="">
							{{ t('mahlzeit', 'Not into the pantry') }}
						</option>
						<option v-for="place in pantry.places.value" :key="place.id" :value="place.id">
							{{ place.name }}
						</option>
					</select>
				</li>
			</ul>
			<NcButton type="submit" variant="primary" wide>
				{{ t('mahlzeit', 'Put away') }}
			</NcButton>
			<NcButton wide @click="emit('scan')">
				{{ t('mahlzeit', 'Scan instead') }}
			</NcButton>
		</form>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Store } from './store.ts'

import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import ItemPicture from './ItemPicture.vue'
import { MAX_PACKS } from './pantry.ts'
import { chosenPictures } from './pictures.ts'

const props = defineProps<{ store: Store, pantry: Pantry }>()
const emit = defineEmits<{ close: [], scan: [] }>()

const pictures = computed(() => chosenPictures(props.store.allItems.value))
/** What is in the trolley now. Something ticked later stays there. */
const rows = ref(props.store.items.value.filter(({ done }) => done).map((item) => {
	const placeId = props.pantry.findProduct(item.name)?.placeId ?? ''
	return {
		item,
		placeId: props.pantry.places.value.some(({ id }) => id === placeId) ? placeId : '',
		// "2" are two packs, "500 g" is one
		packs: /^[1-9]\d?$/.test(item.amount) ? Number(item.amount) : 1,
	}
}))

function unpack() {
	// Somebody else may have been faster, or has ticked it off again
	const left = new Set(props.store.items.value.filter(({ done }) => done).map(({ id }) => id))
	props.pantry.unpack(rows.value.filter(({ item }) => left.has(item.id)))
	emit('close')
}
</script>

<style scoped>
.unpack {
	display: grid;
	gap: 12px;
	padding: 4px 16px 16px;
}

li {
	padding: 8px 0;
	border-bottom: 1px solid var(--color-border);
}

.unpack__item {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: 48px;
}

.unpack__name {
	flex: 1;
	min-width: 0;
	font-weight: 600;
	overflow-wrap: anywhere;
}

small {
	color: var(--color-text-maxcontrast);
	font-weight: normal;
}

input {
	width: 72px;
	margin: 0;
}

select {
	width: 100%;
	margin: 0;
}
</style>
