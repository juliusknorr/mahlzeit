<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcContent appName="mahlzeit">
		<NcAppContent>
			<div class="app">
				<p class="status" role="status">
					{{ statusText }}
				</p>
				<InvitationCard
					v-for="invitation in household.state.value.invitations"
					:key="invitation.id"
					class="invitation"
					:household="household"
					:invitation="invitation" />
				<div class="panes" :class="`panes--${tab}`">
					<WeekPlan
						v-model:days="days"
						class="pane pane--week"
						:store="store"
						:today="today"
						@open="selected = $event"
						@create="create"
						@dishes="tab = 'dishes'" />
					<DishList
						v-if="tab === 'dishes'"
						class="pane pane--dishes"
						:store="store"
						:today="today"
						@open="selected = $event"
						@create="create('')"
						@plan="plan($event)"
						@week="tab = 'week'" />
					<ShoppingList
						class="pane pane--list"
						:store="store"
						:shops="shops"
						:pantry="pantry"
						:shared="household.state.value.members.length > 1"
						@open="selected = $event" />
					<PantryView
						v-if="tab === 'pantry'"
						class="pane pane--pantry"
						:store="store"
						:pantry="pantry"
						@open="selected = $event" />
				</div>
				<PantryMessage v-if="selected === ''" class="message" :pantry="pantry" />
				<nav class="tabs" :class="{ 'tabs--pantry': pantry.on.value }" :aria-label="t('mahlzeit', 'Views')">
					<!-- Wide screens show these two next to each other -->
					<button
						type="button"
						class="tabs__both"
						:aria-current="tab === 'week' || tab === 'list' ? 'page' : undefined"
						@click="tab = 'list'">
						{{ t('mahlzeit', 'Week and list') }}
					</button>
					<button
						type="button"
						class="tabs__one"
						:aria-current="tab === 'week' ? 'page' : undefined"
						@click="tab = 'week'">
						{{ t('mahlzeit', 'Week') }}
					</button>
					<button
						type="button"
						class="tabs__one"
						:aria-current="tab === 'list' ? 'page' : undefined"
						@click="tab = 'list'">
						{{ t('mahlzeit', 'List') }}
					</button>
					<button type="button" :aria-current="tab === 'dishes' ? 'page' : undefined" @click="tab = 'dishes'">
						{{ t('mahlzeit', 'Dishes') }}
					</button>
					<button
						v-if="pantry.on.value"
						type="button"
						:aria-current="tab === 'pantry' ? 'page' : undefined"
						@click="tab = 'pantry'">
						{{ t('mahlzeit', 'Pantry') }}
					</button>
				</nav>
			</div>
		</NcAppContent>

		<DishSidebar
			v-if="selectedDish"
			:key="selectedDish.id"
			:store="store"
			:dish="selectedDish"
			:today="today"
			:shared="isShared"
			@open="selected = $event"
			@plan="plan"
			@listed="selected = ''; tab = 'list'"
			@close="selected = ''" />
		<ItemSidebar
			v-else-if="selectedItem"
			:key="selectedItem.id"
			:store="store"
			:item="selectedItem"
			@close="selected = ''" />
		<ShareSidebar
			v-else-if="selected === 'share'"
			:household="household"
			:pantry="pantry"
			@close="selected = ''" />
		<ProductSidebar
			v-else-if="selectedProduct"
			:key="selectedProduct.id"
			:store="store"
			:pantry="pantry"
			:product="selectedProduct"
			@close="selected = ''" />
		<PantrySidebar
			v-else-if="selected === 'pantry'"
			:store="store"
			:pantry="pantry"
			@close="selected = ''" />
		<UnpackSidebar
			v-else-if="selected === 'unpack'"
			:store="store"
			:pantry="pantry"
			@scan="selected = 'scan-buy'"
			@close="selected = ''" />
		<ScanSidebar
			v-else-if="selected === 'scan-empty' || selected === 'scan-buy'"
			:key="selected"
			:store="store"
			:pantry="pantry"
			:start="selected === 'scan-buy' ? 'buy' : 'empty'"
			@close="selected = ''" />
		<StocktakingSidebar
			v-else-if="selected === 'stocktaking'"
			v-model:place="stocktakingPlace"
			:pantry="pantry"
			@scan="selected = 'scan-count'"
			@close="selected = ''" />
		<ScanSidebar
			v-else-if="selected === 'scan-count'"
			:key="selected"
			:store="store"
			:pantry="pantry"
			start="count"
			:countIn="stocktakingPlace"
			@close="selected = 'stocktaking'" />
		<OrderSidebar
			v-else-if="selected === 'order'"
			:store="store"
			:shops="shops"
			@close="selected = ''" />
	</NcContent>
</template>

<script setup lang="ts">
import type { HouseholdStore } from './household.ts'
import type { View } from './router.ts'
import type { Share } from './share.ts'
import type { Store } from './store.ts'
import type { Dish } from './types.ts'

import { n, t } from '@nextcloud/l10n'
import { computed, onUnmounted, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcContent from '@nextcloud/vue/components/NcContent'
import DishList from './DishList.vue'
import DishSidebar from './DishSidebar.vue'
import InvitationCard from './InvitationCard.vue'
import ItemSidebar from './ItemSidebar.vue'
import OrderSidebar from './OrderSidebar.vue'
import PantryMessage from './PantryMessage.vue'
import PantrySidebar from './PantrySidebar.vue'
import PantryView from './PantryView.vue'
import ProductSidebar from './ProductSidebar.vue'
import ScanSidebar from './ScanSidebar.vue'
import ShareSidebar from './ShareSidebar.vue'
import ShoppingList from './ShoppingList.vue'
import StocktakingSidebar from './StocktakingSidebar.vue'
import UnpackSidebar from './UnpackSidebar.vue'
import WeekPlan from './WeekPlan.vue'
import { createId } from './id.ts'
import { usePantry } from './pantry.ts'
import { setSearch } from './share.ts'
import { useShops } from './shops.ts'
import { toRecipe } from './suggestions.ts'
import { useRemembered } from './view.ts'
import { addDays, lastPosition, nextFreeDay, toDay } from './week.ts'

const props = defineProps<{ store: Store, household: HouseholdStore, share?: Share }>()

const route = useRoute()
const router = useRouter()
const pantry = usePantry(props.store)
/** Wide screens always show the list next to the week or the dishes, only the pantry is alone */
const tab = computed({
	get: () => route.params.view === 'pantry' && !pantry.on.value ? 'list' : route.params.view as View,
	set: (view) => router.push(`/${view}`),
})
// It is about what was done there
watch(tab, pantry.forgetMessage)
/** The scanner counts in the same place */
const stocktakingPlace = useRemembered('stocktaking-place')
/** The list and the sidebar for the order show the same shop */
const shops = useShops(props.store)
/** Number of days to show */
const days = ref(7)
/** Id of the open dish, item or product, or the name of another sidebar */
const selected = ref('')
/** A new dish is saved once it has a title */
const draft = ref<Dish>()

const today = ref(toDay(new Date()))
const updateToday = () => (today.value = toDay(new Date()))
// Timers stop while a phone sleeps, so look again when it wakes up
const timer = setInterval(updateToday, 30_000)
document.addEventListener('visibilitychange', updateToday)
onUnmounted(() => {
	clearInterval(timer)
	document.removeEventListener('visibilitychange', updateToday)
})

/** Both close by themselves when somebody else removes the dish or item */
const selectedItem = computed(() => props.store.items.value.find(({ id }) => id === selected.value))
const selectedProduct = computed(() => pantry.products.value.find(({ id }) => id === selected.value))
const selectedDish = computed(() => {
	const dish = props.store.allDishes.value[selected.value]
	if (dish?.day === '') {
		return dish.deleted ? undefined : dish
	}
	return dish
		? props.store.dishes.value.find(({ id }) => id === selected.value)
		: draft.value?.id === selected.value ? draft.value : undefined
})
watchEffect(() => {
	if (selectedDish.value && selectedDish.value.day >= addDays(today.value, 7)) {
		days.value = 14
	}
})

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

function create(day: string, { title, url }: Share = { title: '', url: '' }) {
	draft.value = { id: createId(), day, position: 0, title, ingredients: '', servings: 0, url, leftoversOf: '', deleted: false }
	selected.value = draft.value.id
}

/** Puts a dish of the collection into the plan and opens it there, to change the day or to take it back */
function plan(id: string, day = nextFreeDay(props.store.dishes.value, today.value)) {
	const planned = createId()
	const position = lastPosition(props.store.dishes.value, day)
	props.store.change({ type: 'dish', id: planned, fields: { ...toRecipe(props.store.allDishes.value[id]!), day, position } })
	selected.value = planned
}

/** Id of the dish another app has shared */
let sharedId = ''
/** It is open and not in the plan yet */
const isShared = computed(() => selected.value !== '' && selected.value === sharedId && !(sharedId in props.store.allDishes.value))
if (props.share) {
	create(nextFreeDay(props.store.dishes.value, today.value), props.share)
	sharedId = selected.value
	router.replace('/week')
}
// The plan can be outdated, or empty on a new device, until the first sync
watch(() => nextFreeDay(props.store.dishes.value, today.value), (day) => {
	if (isShared.value) {
		draft.value!.day = day
	}
})
// Nextcloud opens the login page then, which leads back to this address
watch(() => isShared.value && props.store.status.value === 'signedOut', (keep) => {
	setSearch(keep ? `?${new URLSearchParams({ ...props.share })}` : '')
})
</script>

<style>
/* Room to scroll the end above the keyboard. Padding would not count here, the content is taller than this box */
.app-sidebar-tabs__content::after {
	content: '';
	display: block;
	height: var(--mahlzeit-keyboard, 0);
}

/* Installed, the app has the screen for itself: the views have their own headings */
@media (display-mode: standalone) {
	#header {
		display: none !important;
	}

	#content {
		--body-height: calc(100% - env(safe-area-inset-bottom) - 2 * var(--body-container-margin));
		margin-top: var(--body-container-margin) !important;
	}
}
</style>

<style scoped>
.app {
	container-type: inline-size;
	display: flex;
	flex-direction: column;
	height: 100%;
}

.status:not(:empty) {
	padding: 8px 16px 0;
	color: var(--color-text-maxcontrast);
}

.invitation {
	flex: none;
	margin: 8px 16px 0;
}

.panes {
	flex: 1;
	display: grid;
	min-height: 0;
}

.pane {
	box-sizing: border-box;
	width: 100%;
	max-width: 640px;
	min-width: 0;
	margin: 0 auto;
	padding: 12px 16px calc(48px + var(--mahlzeit-keyboard, 0px));
	overflow-y: auto;
}

.panes--week .pane:not(.pane--week),
.panes--list .pane:not(.pane--list),
.panes--dishes .pane:not(.pane--dishes),
.panes--pantry .pane:not(.pane--pantry),
.tabs__both {
	display: none;
}

.message {
	width: 100%;
	max-width: 640px;
	margin: 0 auto;
	padding: 0 8px;
}

.tabs {
	display: grid;
	grid-auto-flow: column;
	grid-auto-columns: 1fr;
	border-top: 1px solid var(--color-border);
	padding-bottom: env(safe-area-inset-bottom);
}

.tabs button {
	min-height: 52px;
	margin: 0;
	border: 0;
	border-radius: 0;
	background: none;
	color: var(--color-text-maxcontrast);
	font-weight: normal;
}

.tabs button[aria-current] {
	box-shadow: inset 0 3px var(--color-primary-element);
	color: var(--color-main-text);
	font-weight: bold;
}

@container (min-width: 700px) {
	.panes:not(.panes--pantry) {
		grid-template-columns: 1fr 1fr;
		gap: 16px;
	}

	.panes:not(.panes--pantry) .pane--list,
	.panes.panes--list .pane--week {
		display: block;
	}

	.pane--pantry {
		max-width: none;
	}

	.tabs:not(.tabs--pantry),
	.tabs__one {
		display: none;
	}

	.tabs__both {
		display: block;
	}

	.tabs {
		order: -1;
		grid-auto-columns: max-content;
		padding: 0 8px;
		border-top: 0;
		border-bottom: 1px solid var(--color-border);
	}

	.tabs button {
		min-height: 44px;
		padding: 0 16px;
	}

	.tabs button[aria-current] {
		box-shadow: inset 0 -3px var(--color-primary-element);
	}
}
</style>
