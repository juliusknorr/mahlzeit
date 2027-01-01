<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Edit item')" @close="emit('close')">
		<form class="form" @submit.prevent="emit('close')" @change="save">
			<NcTextField v-model="name" :label="t('mahlzeit', 'Item')" maxlength="255" />
			<NcTextField
				v-model="amount"
				:label="t('mahlzeit', 'Amount (optional)')"
				:placeholder="t('mahlzeit', 'For example 500 g')"
				maxlength="64" />
			<div>
				<label for="mahlzeit-category">{{ t('mahlzeit', 'Category') }}</label>
				<!-- The browser's own select opens the large picker on phones -->
				<select id="mahlzeit-category" v-model="categoryId">
					<option v-for="category in store.categories.value" :key="category.id" :value="category.id">
						{{ category.name }}
					</option>
					<option value="">
						{{ t('mahlzeit', 'Other') }}
					</option>
				</select>
				<p class="hint">
					{{ t('mahlzeit', 'Remembered for the next time') }}
				</p>
			</div>
			<PicturePicker
				:name="name"
				:categoryId="categoryId"
				:chosen="chosen"
				@choose="choosePicture" />
			<NcButton type="submit" variant="primary" wide>
				{{ t('mahlzeit', 'Done') }}
			</NcButton>
			<NcButton variant="error" wide @click="remove">
				{{ t('mahlzeit', 'Remove item') }}
			</NcButton>
		</form>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Item } from './types.ts'

import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import PicturePicker from './PicturePicker.vue'
import { chosenPictures } from './pictures.ts'

const props = defineProps<{ store: Store, item: Item }>()
const emit = defineEmits<{ close: [] }>()

const name = ref(props.item.name)
const amount = ref(props.item.amount)
const categoryId = ref(props.store.categories.value.some(({ id }) => id === props.item.categoryId) ? props.item.categoryId : '')

/** Sends only what was changed, so the other fields keep what somebody else has entered */
let saved = { name: name.value, amount: amount.value, categoryId: categoryId.value }
function save() {
	const next = { name: name.value.trim() || saved.name, amount: amount.value.trim(), categoryId: categoryId.value }
	const fields = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== saved[key as keyof typeof saved]))
	if (Object.keys(fields).length > 0) {
		props.store.change({ type: 'item', id: props.item.id, fields })
		saved = next
	}
}

const chosen = computed(() => chosenPictures(props.store.allItems.value).get(name.value.trim().toLowerCase()))

/** Counts for the name, so items with the same name that have a choice already follow */
function choosePicture(picture: string) {
	const key = name.value.trim().toLowerCase()
	const same = props.store.allItems.value.filter((item) => item.id !== props.item.id && item.picture && item.name.toLowerCase() === key)
	props.store.change(...[props.item, ...same].map(({ id }) => ({ type: 'item' as const, id, fields: { picture } })))
}

function remove() {
	props.store.change({ type: 'item', id: props.item.id, fields: { deleted: true } })
	emit('close')
}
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

.hint {
	color: var(--color-text-maxcontrast);
}
</style>
