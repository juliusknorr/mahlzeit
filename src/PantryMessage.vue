<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="message" role="status">
		<div v-if="message" class="message__box">
			<span class="message__text">{{ message.ask ? t('mahlzeit', '{name} is running out. Put it on the list?', { name: message.ask.name }, { escape: false }) : message.text }}</span>
			<template v-if="message.ask">
				<NcButton variant="primary" @click="pantry.answer(true)">
					{{ t('mahlzeit', 'Yes') }}
				</NcButton>
				<NcButton @click="pantry.answer(false)">
					{{ t('mahlzeit', 'No') }}
				</NcButton>
			</template>
			<NcButton v-if="message.undo" variant="tertiary" @click="pantry.undo()">
				{{ t('mahlzeit', 'Undo') }}
			</NcButton>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'

import { t } from '@nextcloud/l10n'
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'

const props = defineProps<{ pantry: Pantry }>()

const message = computed(() => props.pantry.message.value)
</script>

<style scoped>
.message__box {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px;
	min-height: 52px;
	padding: 4px 4px 4px 12px;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-element);
	background: var(--color-background-dark);
}

.message__text {
	flex: 1;
	min-width: 140px;
	overflow-wrap: anywhere;
}
</style>
