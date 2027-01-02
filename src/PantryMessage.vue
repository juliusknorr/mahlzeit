<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="message">
		<div role="status">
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
		<!-- Outside of the status, or screen readers would read it with every message -->
		<div
			v-if="message?.packs && isCurrent"
			class="packs"
			role="group"
			:aria-label="t('mahlzeit', 'How many packs?')">
			<span>{{ t('mahlzeit', 'How many packs?') }}</span>
			<NcButton
				variant="tertiary"
				:disabled="message.packs.count === 1"
				:aria-label="t('mahlzeit', 'One less')"
				@click="step(-1)">
				<template #icon>
					<NcIconSvgWrapper :path="mdiMinus" />
				</template>
			</NcButton>
			<input
				ref="input"
				type="number"
				inputmode="numeric"
				min="1"
				:max="message.packs.max"
				:value="message.packs.count"
				:aria-label="t('mahlzeit', 'How many packs?')"
				@focus="($event.target as HTMLInputElement).select()"
				@keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
				@change="type">
			<NcButton
				variant="tertiary"
				:disabled="message.packs.count >= message.packs.max"
				:aria-label="t('mahlzeit', 'One more')"
				@click="step(1)">
				<template #icon>
					<NcIconSvgWrapper :path="mdiPlus" />
				</template>
			</NcButton>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'

import { mdiMinus, mdiPlus } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed, useTemplateRef } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'

const props = defineProps<{ pantry: Pantry }>()

const message = computed(() => props.pantry.message.value)
// On its own, so a sync does not draw the field again while somebody types
const isCurrent = computed(() => message.value?.packs?.isCurrent())

const input = useTemplateRef('input')
function step(by: number) {
	// Safari leaves the focus in the field, so what was typed is not saved yet
	input.value?.blur()
	const packs = message.value?.packs
	packs?.change(packs.count + by)
}

function type(event: Event) {
	const field = event.target as HTMLInputElement
	const packs = message.value?.packs
	// Going away with the focus in it also counts as a change
	if (!packs) {
		return
	}
	packs.change(Number(field.value))
	// Nonsense goes back to what it was
	field.value = String(message.value?.packs?.count ?? packs.count)
}
</script>

<style scoped>
.packs {
	display: flex;
	align-items: center;
	gap: 4px;
}

.packs span:first-child {
	flex: 1;
}

.packs input {
	width: 64px;
	min-height: 44px;
	margin: 0;
	font-weight: bold;
	text-align: center;
}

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
