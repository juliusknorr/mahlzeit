<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Store order')" @close="emit('close')">
		<div class="order">
			<p>{{ t('mahlzeit', 'Put the categories in the order you walk past them.') }}</p>
			<ol>
				<li v-for="(category, index) in categories" :key="category.id">
					<input
						type="text"
						maxlength="64"
						:value="category.name"
						:aria-label="t('mahlzeit', 'Name of category {position}', { position: index + 1 })"
						@change="rename(category, $event)">
					<NcButton
						variant="tertiary"
						:disabled="index === 0"
						:aria-label="t('mahlzeit', 'Move {name} up', { name: category.name }, { escape: false })"
						@click="swap(index, index - 1)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiArrowUp" />
						</template>
					</NcButton>
					<NcButton
						variant="tertiary"
						:disabled="index === categories.length - 1"
						:aria-label="t('mahlzeit', 'Move {name} down', { name: category.name }, { escape: false })"
						@click="swap(index, index + 1)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiArrowDown" />
						</template>
					</NcButton>
					<NcButton variant="tertiary" :aria-label="t('mahlzeit', 'Remove {name}', { name: category.name }, { escape: false })" @click="remove(category)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiTrashCanOutline" />
						</template>
					</NcButton>
				</li>
			</ol>
			<p class="hint">
				{{ t('mahlzeit', 'Items of a removed category move to "Other".') }}
			</p>
			<form @submit.prevent="add">
				<NcTextField v-model="newCategory" :label="t('mahlzeit', 'New category')" maxlength="64" />
				<NcButton type="submit" :disabled="newCategory.trim() === ''">
					{{ t('mahlzeit', 'Add category') }}
				</NcButton>
			</form>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Category } from './types.ts'

import { mdiArrowDown, mdiArrowUp, mdiTrashCanOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import { createId } from './id.ts'

const props = defineProps<{ store: Store }>()
const emit = defineEmits<{ close: [] }>()

const categories = computed(() => props.store.categories.value)
const newCategory = ref('')

/**
 * Numbers all again: two phones may have given two categories the same position
 *
 * @param from
 * @param to
 */
function swap(from: number, to: number) {
	const order = [...categories.value]
	order.splice(to, 0, ...order.splice(from, 1))
	props.store.change(...order
		.map((category, index) => ({ category, position: index + 1 }))
		.filter(({ category, position }) => category.position !== position)
		.map(({ category, position }) => ({ type: 'category' as const, id: category.id, fields: { position } })))
}

function rename(category: Category, event: Event) {
	const input = event.target as HTMLInputElement
	const name = input.value.trim()
	if (name === '') {
		input.value = category.name
	} else {
		props.store.change({ type: 'category', id: category.id, fields: { name } })
	}
}

function add() {
	const name = newCategory.value.trim()
	if (name === '') {
		return
	}
	const position = Math.max(0, ...categories.value.map((category) => category.position)) + 1
	props.store.change({ type: 'category', id: createId(), fields: { name, position } })
	newCategory.value = ''
}

function remove(category: Category) {
	props.store.change({ type: 'category', id: category.id, fields: { deleted: true } })
}
</script>

<style scoped>
.order {
	display: grid;
	gap: 12px;
	padding: 4px 16px 16px;
}

li {
	display: flex;
	align-items: center;
	min-height: 48px;
}

li input {
	flex: 1;
	min-width: 0;
}

.hint {
	color: var(--color-text-maxcontrast);
}

form {
	display: grid;
	gap: 8px;
}
</style>
