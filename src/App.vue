<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcContent appName="mahlzeit">
		<NcAppContent>
			<div class="list">
				<div class="list__head">
					<h2>{{ t('mahlzeit', 'Shopping list') }}</h2>
					<div class="list__actions">
						<NcButton
							variant="tertiary"
							:aria-label="t('mahlzeit', 'Change store order')"
							:title="t('mahlzeit', 'Change store order')"
							@click="open('order')">
							<template #icon>
								<NcIconSvgWrapper :path="mdiSort" />
							</template>
						</NcButton>
						<NcButton
							variant="tertiary"
							:aria-label="t('mahlzeit', 'Share')"
							:title="t('mahlzeit', 'Share')"
							@click="open('share')">
							<template #icon>
								<NcIconSvgWrapper :path="shared ? mdiAccountMultiple : mdiAccountPlusOutline" />
							</template>
						</NcButton>
					</div>
				</div>

				<p class="list__status" role="status">
					{{ statusText }}
				</p>

				<InvitationCard
					v-for="invitation in household.state.value.invitations"
					:key="invitation.id"
					:household="household"
					:invitation="invitation" />

				<form class="list__add" @submit.prevent="add">
					<NcTextField
						v-model="newItem"
						:label="t('mahlzeit', 'Add an item')"
						:placeholder="t('mahlzeit', 'For example 2 kg potatoes')"
						maxlength="255"
						autocomplete="off"
						enterkeyhint="done" />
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

				<section v-for="group in groups" :key="group.id">
					<h3>
						<NcIconSvgWrapper :path="categoryIcon(group.id)" />
						{{ group.name }}
					</h3>
					<ul>
						<li v-for="item in group.items" :key="item.id" class="list__item">
							<NcCheckboxRadioSwitch class="list__check" :modelValue="false" @update:modelValue="tick(item, true)">
								<span class="list__emoji" aria-hidden="true">{{ itemEmoji(item.name) }}</span><span>{{ item.name }}</span> <span v-if="item.amount" class="list__amount">{{ item.amount }}</span>
							</NcCheckboxRadioSwitch>
							<NcButton variant="tertiary" :aria-label="t('mahlzeit', 'Edit {name}', { name: item.name }, { escape: false })" @click="open(item.id)">
								<template #icon>
									<NcIconSvgWrapper :path="mdiPencilOutline" />
								</template>
							</NcButton>
						</li>
					</ul>
				</section>

				<NcEmptyContent
					v-if="store.ready.value && store.items.value.length === 0"
					:name="t('mahlzeit', 'Nothing to buy')"
					:description="t('mahlzeit', 'Add what you need, it is sorted by category.')">
					<template #icon>
						<NcIconSvgWrapper :path="mdiCartOutline" />
					</template>
				</NcEmptyContent>

				<section v-if="done.length">
					<div class="list__head">
						<h3>{{ t('mahlzeit', 'In the trolley ({count})', { count: done.length }) }}</h3>
						<NcButton variant="tertiary" @click="clear">
							{{ t('mahlzeit', 'Clear') }}
						</NcButton>
					</div>
					<ul>
						<li v-for="item in done" :key="item.id" class="list__item">
							<NcCheckboxRadioSwitch class="list__check list__check--done" :modelValue="true" @update:modelValue="tick(item, false)">
								<span class="list__emoji" aria-hidden="true">{{ itemEmoji(item.name) }}</span><span>{{ item.name }}</span> <span v-if="item.amount" class="list__amount">{{ item.amount }}</span>
							</NcCheckboxRadioSwitch>
						</li>
					</ul>
				</section>
			</div>
		</NcAppContent>

		<ItemSidebar
			v-if="selectedItem"
			:key="selectedItem.id"
			:store="store"
			:item="selectedItem"
			@close="selected = ''" />
		<ShareSidebar v-else-if="selected === 'share'" :household="household" @close="selected = ''" />
		<OrderSidebar v-else-if="selected === 'order'" :store="store" @close="selected = ''" />
	</NcContent>
</template>

<script setup lang="ts">
import type { HouseholdStore } from './household.ts'
import type { Store } from './store.ts'
import type { Item } from './types.ts'

import { mdiAccountMultiple, mdiAccountPlusOutline, mdiCartOutline, mdiPencilOutline, mdiPlus, mdiSort } from '@mdi/js'
import { n, t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcContent from '@nextcloud/vue/components/NcContent'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import InvitationCard from './InvitationCard.vue'
import ItemSidebar from './ItemSidebar.vue'
import OrderSidebar from './OrderSidebar.vue'
import ShareSidebar from './ShareSidebar.vue'
import { splitAmount } from './amount.ts'
import { findCategory } from './categories.ts'
import { categoryIcon, itemEmoji } from './icons.ts'
import { createId } from './id.ts'

const props = defineProps<{ store: Store, household: HouseholdStore }>()

const newItem = ref('')
/** Id of the open item, "order" or "share" */
const selected = ref('')

const shared = computed(() => props.household.state.value.members.length > 1)
const done = computed(() => props.store.items.value.filter((item) => item.done))
const groups = computed(() => {
	const open = props.store.items.value.filter((item) => !item.done)
	const categories = props.store.categories.value
	const ids = new Set(categories.map(({ id }) => id))
	return [
		...categories.map(({ id, name }) => ({ id, name, items: open.filter((item) => item.categoryId === id) })),
		{ id: '', name: t('mahlzeit', 'Other'), items: open.filter((item) => !ids.has(item.categoryId)) },
	].filter(({ items }) => items.length > 0)
})
/** Closes by itself when somebody else removes the item */
const selectedItem = computed(() => props.store.items.value.find(({ id }) => id === selected.value))

const statusText = computed(() => {
	const count = props.store.pending.value
	switch (props.store.status.value) {
		case 'offline':
			return count > 0 ? n('mahlzeit', 'Offline, %n change to send', 'Offline, %n changes to send', count) : t('mahlzeit', 'Offline')
		case 'signedOut':
			return t('mahlzeit', 'Signed out. Changes stay on this device until the next sign-in.')
		case 'error':
			return t('mahlzeit', 'The server has a problem. Changes stay on this device, trying again.')
		default:
			return ''
	}
})

function open(id: string) {
	selected.value = id
}

function add() {
	const text = newItem.value.trim()
	if (text === '') {
		return
	}
	const { name, amount } = splitAmount(text)
	const categoryId = findCategory({ name, amount }, props.store.allItems.value, props.store.categories.value)
	props.store.change({ type: 'item', id: createId(), fields: { name, amount, categoryId, done: false, createdAt: Date.now() } })
	newItem.value = ''
}

function tick(item: Item, value: boolean) {
	props.store.change({ type: 'item', id: item.id, fields: { done: value } })
}

function clear() {
	props.store.change(...done.value.map(({ id }) => ({ type: 'item' as const, id, fields: { deleted: true } })))
}
</script>

<style scoped>
.list {
	max-width: 640px;
	margin: 0 auto;
	padding: 12px 16px 48px;
}

.list__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.list__actions {
	display: flex;
}

.list__head h2 {
	/* Room for the navigation toggle on small screens */
	margin: 0;
	font-size: 22px;
}

.list__status {
	color: var(--color-text-maxcontrast);
}

.list__add {
	display: flex;
	align-items: end;
	gap: 8px;
	margin: 8px 0 16px;
}

h3 {
	display: flex;
	align-items: center;
	gap: 4px;
	margin: 16px 0 4px;
	font-size: 16px;
	font-weight: bold;
}

.list__item {
	display: flex;
	align-items: center;
	min-height: 44px;
}

.list__check {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.list__check :deep(.checkbox-content) {
	max-width: none;
	width: 100%;
}

.list__check--done {
	text-decoration: line-through;
	color: var(--color-text-maxcontrast);
}

.list__emoji {
	display: inline-block;
	width: 1.8em;
	font-size: 1.1em;
}

.list__amount {
	margin-inline-start: 6px;
	color: var(--color-text-maxcontrast);
}
</style>
