<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Shops and categories')" @close="emit('close')">
		<div class="order">
			<template v-if="shops.current.value">
				<ShopSelect ref="shopSelect" :shops="shops" />
				<div class="shop-name">
					<NcTextField
						:key="shops.current.value.id"
						:modelValue="shops.current.value.name"
						:label="t('mahlzeit', 'Name of the shop')"
						maxlength="64"
						@change="renameShop(shops.current.value, $event)" />
					<NcButton
						variant="tertiary"
						:aria-label="t('mahlzeit', 'Remove shop')"
						:title="t('mahlzeit', 'Remove shop')"
						@click="removing = shops.current.value.id">
						<template #icon>
							<NcIconSvgWrapper :path="mdiTrashCanOutline" />
						</template>
					</NcButton>
				</div>
				<NcNoteCard v-if="removing === shops.current.value.id" type="warning" role="alert">
					{{ t('mahlzeit', 'Remove {name} and its order for everybody?', { name: shops.current.value.name }, { escape: false }) }}
					<div class="remove__buttons">
						<NcButton variant="error" @click="removeShop(shops.current.value)">
							{{ t('mahlzeit', 'Remove') }}
						</NcButton>
						<NcButton @click="keepShop">
							{{ t('mahlzeit', 'Keep') }}
						</NcButton>
					</div>
				</NcNoteCard>
			</template>
			<p>{{ t('mahlzeit', 'Put the categories in the order you walk past them.') }}</p>
			<ol>
				<li v-for="(category, index) in categories" :key="category.id" :class="{ off: shops.off.value.has(category.id) }">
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
						@click="move($event, index, index - 1)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiArrowUp" />
						</template>
					</NcButton>
					<NcButton
						variant="tertiary"
						:disabled="index === categories.length - 1"
						:aria-label="t('mahlzeit', 'Move {name} down', { name: category.name }, { escape: false })"
						@click="move($event, index, index + 1)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiArrowDown" />
						</template>
					</NcButton>
					<NcButton
						v-if="shops.current.value"
						variant="tertiary"
						:aria-label="toggleText(category)"
						:title="toggleText(category)"
						@click="shops.toggle(shops.current.value, category)">
						<template #icon>
							<NcIconSvgWrapper :path="shops.off.value.has(category.id) ? mdiEyeOffOutline : mdiEyeOutline" />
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
				<template v-if="shops.current.value">
					{{ t('mahlzeit', 'Names, new and removed categories count for all shops.') }}
				</template>
			</p>
			<form @submit.prevent="add">
				<NcTextField v-model="newCategory" :label="t('mahlzeit', 'New category')" maxlength="64" />
				<NcButton type="submit" :disabled="newCategory.trim() === ''">
					{{ t('mahlzeit', 'Add category') }}
				</NcButton>
			</form>
			<form @submit.prevent="addShop">
				<NcTextField
					ref="shopField"
					v-model="newShop"
					:label="t('mahlzeit', 'New shop')"
					:helperText="t('mahlzeit', 'Every shop has its own order, the shopping list stays the same.')"
					maxlength="64" />
				<NcButton type="submit" :disabled="newShop.trim() === ''">
					{{ t('mahlzeit', 'Add shop') }}
				</NcButton>
			</form>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { Shops } from './shops.ts'
import type { Store } from './store.ts'
import type { Category, Shop } from './types.ts'

import { mdiArrowDown, mdiArrowUp, mdiEyeOffOutline, mdiEyeOutline, mdiTrashCanOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ShopSelect from './ShopSelect.vue'
import { createId } from './id.ts'

const props = defineProps<{ store: Store, shops: Shops }>()
const emit = defineEmits<{ close: [] }>()

const categories = computed(() => props.shops.categories.value)
const newCategory = ref('')
const newShop = ref('')
/** Id of the shop that waits for an answer */
const removing = ref('')
const shopSelect = useTemplateRef('shopSelect')
const shopField = useTemplateRef('shopField')

/**
 * The browser drops the focus when a row moves. At the end of the list the button for the other direction gets it.
 *
 * @param event click on the button
 * @param from index of the category
 * @param to new index
 */
async function move(event: MouseEvent, from: number, to: number) {
	const button = event.currentTarget as HTMLButtonElement
	props.shops.move(from, to)
	await nextTick()
	const target = button.disabled ? button.closest('li')?.querySelector<HTMLButtonElement>('button:enabled') : button
	target?.focus()
}

function toggleText(category: Category) {
	return props.shops.off.value.has(category.id)
		? t('mahlzeit', 'Switch on {name} for this shop', { name: category.name }, { escape: false })
		: t('mahlzeit', 'Switch off {name} for this shop', { name: category.name }, { escape: false })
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

/** What was used is gone or far away: continue where the shop is shown */
async function focusShop() {
	await nextTick()
	;(shopSelect.value ?? shopField.value)?.focus()
}

function addShop() {
	const name = newShop.value.trim()
	if (name !== '') {
		props.shops.add(name, t('mahlzeit', 'Supermarket'))
		newShop.value = ''
		focusShop()
	}
}

function renameShop(shop: Shop, event: Event) {
	const input = event.target as HTMLInputElement
	const name = input.value.trim()
	if (name === '') {
		input.value = shop.name
	} else {
		props.shops.rename(shop, name)
	}
}

function keepShop() {
	removing.value = ''
	focusShop()
}

function removeShop(shop: Shop) {
	removing.value = ''
	props.shops.remove(shop)
	focusShop()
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

.off input {
	color: var(--color-text-maxcontrast);
	text-decoration: line-through;
}

.shop-name {
	display: flex;
	align-items: end;
}

.remove__buttons {
	display: flex;
	gap: 8px;
	margin-top: 8px;
}

.hint {
	color: var(--color-text-maxcontrast);
}

form {
	display: grid;
	gap: 8px;
}
</style>
