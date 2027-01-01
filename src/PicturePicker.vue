<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="picker">
		<NcButton wide :aria-expanded="open" @click="open = !open">
			<template #icon>
				<ItemPicture
					class="picker__current"
					:name="name"
					:categoryId="categoryId"
					:chosen="chosen" />
			</template>
			{{ t('mahlzeit', 'Change picture') }}
		</NcButton>
		<div v-if="open" class="picker__open">
			<!-- Not part of the form around it: its change event would save the item -->
			<NcTextField
				v-model="search"
				:label="t('mahlzeit', 'Search pictures')"
				@change.stop
				@keydown.enter.prevent />
			<div class="picker__actions">
				<NcButton :pressed="chosen === undefined" @click="emit('choose', '')">
					{{ t('mahlzeit', 'Automatic') }}
				</NcButton>
				<NcButton :pressed="chosen === NO_PICTURE" @click="emit('choose', NO_PICTURE)">
					{{ t('mahlzeit', 'No picture') }}
				</NcButton>
			</div>
			<ul :aria-label="t('mahlzeit', 'Pictures')">
				<li v-for="{ picture, label } in found" :key="picture">
					<button
						type="button"
						:aria-label="label"
						:title="label"
						:aria-pressed="picture === chosen"
						@click="emit('choose', picture)">
						<span :style="pictureStyle(picture)" />
					</button>
				</li>
			</ul>
			<p v-if="found.length === 0">
				{{ t('mahlzeit', 'No picture found') }}
			</p>
		</div>
	</div>
</template>

<script setup lang="ts">
import { t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ItemPicture from './ItemPicture.vue'
import { allPictures, NO_PICTURE, pictureStyle } from './pictures.ts'

defineProps<{ name: string, categoryId: string, chosen?: string }>()
/** Name of a picture, empty for the automatic one */
const emit = defineEmits<{ choose: [picture: string] }>()

const pictures = allPictures()
const open = ref(false)
const search = ref('')
const found = computed(() => pictures.filter(({ words }) => words.includes(search.value.trim().toLowerCase())))
</script>

<style scoped>
.picker__current {
	--picture-size: 28px;
}

.picker__open {
	display: grid;
	gap: 8px;
	margin-top: 8px;
}

.picker__actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

ul {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
	gap: 4px;
	max-height: 260px;
	overflow-y: auto;
}

li button {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	height: 52px;
	margin: 0;
	padding: 0;
	border: 2px solid transparent;
	border-radius: var(--border-radius-element);
	background: transparent;
	box-shadow: none;
}

li button:hover,
li button:focus-visible {
	background: var(--color-background-hover);
}

li button:focus-visible,
li button[aria-pressed='true'] {
	border-color: var(--color-primary-element);
}

li span {
	width: 40px;
	height: 40px;
}
</style>
