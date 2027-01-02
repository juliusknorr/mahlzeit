<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="list">
		<div class="list__head">
			<h2>{{ t('mahlzeit', 'Shopping list') }}</h2>
			<div class="list__actions">
				<NcButton
					variant="tertiary"
					:aria-label="view === 'tiles' ? t('mahlzeit', 'Show as list') : t('mahlzeit', 'Show as tiles')"
					:title="view === 'tiles' ? t('mahlzeit', 'Show as list') : t('mahlzeit', 'Show as tiles')"
					@click="view = view === 'tiles' ? 'list' : 'tiles'">
					<template #icon>
						<NcIconSvgWrapper :path="view === 'tiles' ? mdiFormatListBulleted : mdiViewGridOutline" />
					</template>
				</NcButton>
				<NcButton
					variant="tertiary"
					:aria-label="t('mahlzeit', 'Shops and categories')"
					:title="t('mahlzeit', 'Shops and categories')"
					@click="emit('open', 'order')">
					<template #icon>
						<NcIconSvgWrapper :path="mdiSort" />
					</template>
				</NcButton>
				<NcButton
					variant="tertiary"
					:aria-label="t('mahlzeit', 'Household')"
					:title="t('mahlzeit', 'Household')"
					@click="emit('open', 'share')">
					<template #icon>
						<NcIconSvgWrapper :path="shared ? mdiAccountMultiple : mdiAccountPlusOutline" />
					</template>
				</NcButton>
			</div>
		</div>

		<ShopSelect v-if="shops.current.value" class="list__shop" :shops="shops" />

		<QuickAdd :store="store" />

		<section v-for="group in groups" :key="group.id">
			<h3>
				<NcIconSvgWrapper :path="categoryIcon(group.id)" />
				{{ group.name }}
			</h3>
			<ul :class="{ list__tiles: view === 'tiles' }">
				<ListItem
					v-for="item in group.items"
					:key="item.id"
					:item="item"
					:chosen="pictures.get(item.name.toLowerCase())"
					:dish="dishTitle(item)"
					:stock="pantry.describeStock(item.name)"
					:tile="view === 'tiles'"
					@tick="tick(item, true)"
					@edit="emit('open', item.id)" />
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
				<div class="list__actions">
					<NcButton v-if="pantry.on.value" @click="emit('open', 'unpack')">
						{{ t('mahlzeit', 'Put away') }}
					</NcButton>
					<NcButton variant="tertiary" @click="clear">
						{{ t('mahlzeit', 'Clear') }}
					</NcButton>
				</div>
			</div>
			<ul>
				<ListItem
					v-for="item in done"
					:key="item.id"
					:item="item"
					:chosen="pictures.get(item.name.toLowerCase())"
					:tile="false"
					@tick="tick(item, false)" />
			</ul>
		</section>
	</div>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Shops } from './shops.ts'
import type { Store } from './store.ts'
import type { Item } from './types.ts'

import { mdiAccountMultiple, mdiAccountPlusOutline, mdiCartOutline, mdiFormatListBulleted, mdiSort, mdiViewGridOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ListItem from './ListItem.vue'
import QuickAdd from './QuickAdd.vue'
import ShopSelect from './ShopSelect.vue'
import { categoryIcon } from './icons.ts'
import { chosenPictures } from './pictures.ts'
import { useChoice } from './view.ts'

const props = defineProps<{ store: Store, shops: Shops, pantry: Pantry, shared: boolean }>()
/** Id of an item, "order", "share" or "unpack" */
const emit = defineEmits<{ open: [id: string] }>()

const view = useChoice('view', ['list', 'tiles'])

const pictures = computed(() => chosenPictures(props.store.allItems.value))

const done = computed(() => props.store.items.value.filter((item) => item.done))
const groups = computed(() => {
	const open = props.store.items.value.filter((item) => !item.done)
	const categories = props.shops.categories.value
	const off = props.shops.off.value
	const ids = new Set(categories.map(({ id }) => id))
	const inCategory = (category: string) => open.filter((item) => item.categoryId === category)
	return [
		...categories.filter(({ id }) => !off.has(id)).map(({ id, name }) => ({ id, name, items: inCategory(id) })),
		{ id: '', name: t('mahlzeit', 'Other'), items: open.filter((item) => !ids.has(item.categoryId)) },
		// No category can have this id
		{ id: '!off', name: t('mahlzeit', 'Not in this shop'), items: categories.filter(({ id }) => off.has(id)).flatMap(({ id }) => inCategory(id)) },
	].filter(({ items }) => items.length > 0)
})
/** Also of a removed dish, so it stays clear why the item is there */
function dishTitle(item: Item): string | undefined {
	return props.store.allDishes.value[item.dishId]?.title
}

function tick(item: Item, value: boolean) {
	props.store.change({ type: 'item', id: item.id, fields: { done: value } })
}

function clear() {
	props.store.change(...done.value.map(({ id }) => ({ type: 'item' as const, id, fields: { deleted: true } })))
}
</script>

<style scoped>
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
	margin: 0;
	font-size: 22px;
}

.list__shop {
	max-width: 320px;
	margin-block: 4px 12px;
}

h3 {
	display: flex;
	align-items: center;
	gap: 4px;
	margin: 16px 0 4px;
	font-size: 16px;
	font-weight: bold;
}

.list__tiles {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
	gap: 8px;
}
</style>
