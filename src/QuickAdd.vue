<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div>
		<form class="add" @submit.prevent="newItem.trim() && add(splitAmount(newItem))">
			<SuggestField
				ref="field"
				v-model="newItem"
				:label="t('mahlzeit', 'Add an item')"
				:placeholder="t('mahlzeit', 'For example 2 kg potatoes')"
				maxlength="255"
				enterkeyhint="done"
				:suggestions="suggestions"
				@choose="add({ name: $event.name, amount: typed.amount })" />
			<NcButton
				type="submit"
				variant="primary"
				:aria-label="t('mahlzeit', 'Add')"
				:disabled="newItem.trim() === ''">
				<template #icon>
					<NcIconSvgWrapper :path="mdiPlus" />
				</template>
			</NcButton>
		</form>
		<!-- Keeps its place while typing, so the list does not jump -->
		<ul
			v-if="frequent.length"
			ref="buttons"
			class="frequent"
			:class="{ 'frequent--hidden': newItem.trim() !== '' }"
			:aria-label="t('mahlzeit', 'Often bought')">
			<li v-for="({ key, latest: { name, categoryId } }, index) in frequent" :key="key">
				<NcButton class="frequent__button" :aria-label="t('mahlzeit', 'Add {name}', { name }, { escape: false })" @click="addFrequent(name, index, $event)">
					<template #icon>
						<ItemPicture
							class="frequent__picture"
							:name="name"
							:categoryId="categoryId"
							:chosen="pictures.get(key)" />
					</template>
					{{ name }}
				</NcButton>
			</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
import type { Store } from './store.ts'
import type { Suggestion } from './SuggestField.vue'

import { mdiPlus } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, nextTick, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ItemPicture from './ItemPicture.vue'
import SuggestField from './SuggestField.vue'
import { splitAmount } from './amount.ts'
import { findCategory } from './categories.ts'
import { createId } from './id.ts'
import { chosenPictures } from './pictures.ts'
import { findFrequent, findMatches, itemHistory, openKeys } from './suggestions.ts'

const props = defineProps<{ store: Store }>()

const newItem = ref('')
const field = ref<InstanceType<typeof SuggestField>>()
const buttons = ref<HTMLUListElement>()

const typed = computed(() => splitAmount(newItem.value))
// On its own, so it is not counted again for every key
const history = computed(() => itemHistory(props.store.allItems.value))
const pictures = computed(() => chosenPictures(props.store.allItems.value))
const open = computed(() => openKeys(props.store.allItems.value))
const frequent = computed(() => findFrequent(history.value, open.value))
const suggestions = computed<Suggestion[]>(() => findMatches(history.value, typed.value.name).map(({ key, latest: { name, categoryId } }) => ({
	key,
	name,
	picture: { categoryId, chosen: pictures.value.get(key) },
	disabled: open.value.has(key),
	hint: open.value.has(key) ? t('mahlzeit', 'Already on the list') : undefined,
})))

function add({ name, amount }: { name: string, amount: string }) {
	const categoryId = findCategory({ name, amount }, props.store.allItems.value, props.store.categories.value)
	props.store.change({ type: 'item', id: createId(), fields: { name, amount, categoryId, done: false, createdAt: Date.now() } })
	newItem.value = ''
}

async function addFrequent(name: string, index: number, event: MouseEvent) {
	add({ name, amount: '' })
	// The button goes away. With a keyboard (no clicks counted) continue at the next one
	if (event.detail === 0) {
		await nextTick()
		const left = buttons.value?.querySelectorAll('button')
		if (left?.length) {
			left[Math.min(index, left.length - 1)]!.focus()
		} else {
			field.value?.focus()
		}
	}
}
</script>

<style scoped>
.add {
	display: flex;
	align-items: end;
	gap: 8px;
	margin: 8px 0;
}

.frequent {
	display: flex;
	gap: 8px;
	/* Room for the focus ring, which would be cut off */
	margin: 0 -4px 8px;
	padding: 4px;
	overflow-x: auto;
	scrollbar-width: none;
}

.frequent--hidden {
	visibility: hidden;
}

.frequent li {
	flex: none;
}

.frequent__picture {
	--picture-size: 30px;
}

.frequent .frequent__button {
	min-height: 44px;
	padding-inline: 10px;
	font-weight: normal;
}

/* A mouse can't swipe */
@media (hover: hover) {
	.frequent {
		flex-wrap: wrap;
	}
}
</style>
