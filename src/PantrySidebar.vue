<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Set up the pantry')" @close="emit('close')">
		<div class="setup">
			<p>{{ t('mahlzeit', 'This counts for everybody in the household.') }}</p>
			<fieldset>
				<legend>{{ t('mahlzeit', 'Stock') }}</legend>
				<NcCheckboxRadioSwitch
					v-for="{ value, label } in [{ value: 'count', label: t('mahlzeit', 'Count packs') }, { value: 'level', label: t('mahlzeit', 'Only in stock, low or empty') }]"
					:key="value"
					type="radio"
					name="mahlzeit-stock"
					:value="value"
					:modelValue="pantry.counting.value ? 'count' : 'level'"
					@update:modelValue="pantry.setCounting($event === 'count')">
					{{ label }}
				</NcCheckboxRadioSwitch>
			</fieldset>
			<fieldset>
				<legend>{{ t('mahlzeit', 'When something runs out') }}</legend>
				<NcCheckboxRadioSwitch
					v-for="{ value, label } in rules"
					:key="value"
					type="radio"
					name="mahlzeit-empty"
					:value="value"
					:modelValue="pantry.emptyRule.value"
					@update:modelValue="pantry.setEmptyRule(value)">
					{{ label }}
				</NcCheckboxRadioSwitch>
				<p v-if="pantry.emptyRule.value === 'minimum' && pantry.counting.value" class="hint">
					{{ t('mahlzeit', 'Each product has its own minimum, tap it in the pantry to change it.') }}
				</p>
			</fieldset>
			<div>
				<h3>{{ t('mahlzeit', 'Places') }}</h3>
				<ul>
					<li v-for="(place, index) in pantry.places.value" :key="place.id">
						<input
							type="text"
							maxlength="64"
							:value="place.name"
							:aria-label="t('mahlzeit', 'Name of place {position}', { position: index + 1 })"
							@change="rename(place, $event)">
						<NcButton
							variant="tertiary"
							:disabled="pantry.places.value.length === 1 || pantry.isUsed(place.id)"
							:aria-label="t('mahlzeit', 'Remove {name}', { name: place.name }, { escape: false })"
							@click="store.change({ type: 'place', id: place.id, fields: { deleted: true } })">
							<template #icon>
								<NcIconSvgWrapper :path="mdiTrashCanOutline" />
							</template>
						</NcButton>
					</li>
				</ul>
				<p class="hint">
					{{ t('mahlzeit', 'Only an empty place can be removed.') }}
				</p>
				<form @submit.prevent="add">
					<NcTextField v-model="newPlace" :label="t('mahlzeit', 'New place')" maxlength="64" />
					<NcButton type="submit" :disabled="newPlace.trim() === ''">
						{{ t('mahlzeit', 'Add place') }}
					</NcButton>
				</form>
			</div>
			<div>
				<h3>{{ t('mahlzeit', 'New barcodes') }}</h3>
				<NcCheckboxRadioSwitch type="switch" :modelValue="pantry.suggesting.value" @update:modelValue="pantry.setSuggesting($event === true)">
					{{ t('mahlzeit', 'Suggest names from Open Food Facts') }}
				</NcCheckboxRadioSwitch>
				<p class="hint">
					{{ t('mahlzeit', 'Your server asks there for the number of a new barcode, in your language. Nothing else is sent.') }}
				</p>
			</div>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { EmptyRule, Pantry } from './pantry.ts'
import type { Store } from './store.ts'
import type { Place } from './types.ts'

import { mdiTrashCanOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import { createId } from './id.ts'

const props = defineProps<{ store: Store, pantry: Pantry }>()
const emit = defineEmits<{ close: [] }>()

const newPlace = ref('')
const rules = computed<{ value: EmptyRule, label: string }[]>(() => [
	{ value: 'list', label: t('mahlzeit', 'Put it on the shopping list') },
	{ value: 'ask', label: t('mahlzeit', 'Ask every time') },
	{ value: 'minimum', label: props.pantry.counting.value ? t('mahlzeit', 'Put it on the list below a minimum') : t('mahlzeit', 'Put it on the list when it is low') },
])

function rename(place: Place, event: Event) {
	const input = event.target as HTMLInputElement
	const name = input.value.trim()
	if (name === '') {
		input.value = place.name
	} else {
		props.store.change({ type: 'place', id: place.id, fields: { name } })
	}
}

function add() {
	const name = newPlace.value.trim()
	if (name !== '') {
		const position = (props.pantry.places.value.at(-1)?.position ?? 0) + 1
		props.store.change({ type: 'place', id: createId(), fields: { name, position } })
		newPlace.value = ''
	}
}
</script>

<style scoped>
.setup {
	display: grid;
	gap: 20px;
	padding: 4px 16px 16px;
}

legend,
h3 {
	margin: 0;
	font-size: 16px;
	font-weight: bold;
}

li,
form {
	display: flex;
	align-items: center;
	gap: 8px;
}

form {
	flex-wrap: wrap;
	margin-top: 12px;
}

form > :first-child {
	flex: 1 1 160px;
}

input {
	flex: 1;
	min-width: 0;
}

.hint {
	color: var(--color-text-maxcontrast);
}
</style>
