<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="suggest">
		<NcTextField
			v-bind="$attrs"
			ref="field"
			:modelValue="text"
			role="combobox"
			autocomplete="off"
			aria-autocomplete="list"
			:aria-expanded="expanded"
			:aria-controls="expanded ? id : undefined"
			:aria-activedescendant="active === -1 ? undefined : `${id}-${active}`"
			@update:modelValue="type"
			@keydown="press"
			@blur="opened = false" />
		<!-- mousedown would take the focus away from the field and close the keyboard of a phone -->
		<ul
			v-if="expanded"
			:id="id"
			class="suggest__list"
			role="listbox"
			:aria-label="t('mahlzeit', 'Suggestions')"
			@mousedown.prevent>
			<li
				v-for="(suggestion, index) in suggestions"
				:id="`${id}-${index}`"
				:key="suggestion.key"
				class="suggest__option"
				:class="{ 'suggest__option--active': index === active, 'suggest__option--disabled': suggestion.disabled }"
				role="option"
				:aria-selected="index === active"
				:aria-disabled="suggestion.disabled"
				@click="choose(suggestion)">
				<ItemPicture
					v-if="suggestion.picture"
					class="suggest__picture"
					:name="suggestion.name"
					v-bind="suggestion.picture" />
				<span class="suggest__name">{{ suggestion.name }}</span>
				<span v-if="suggestion.hint" class="suggest__hint">{{ suggestion.hint }}</span>
			</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
import { t } from '@nextcloud/l10n'
import { computed, ref, useId } from 'vue'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ItemPicture from './ItemPicture.vue'

export interface Suggestion {
	key: string
	name: string
	/** For groceries: what ItemPicture needs besides the name */
	picture?: { categoryId: string, chosen?: string }
	hint?: string
	/** Is shown, but can't be chosen */
	disabled?: boolean
}

defineOptions({ inheritAttrs: false })
const text = defineModel<string>({ required: true })
const props = defineProps<{ suggestions: Suggestion[] }>()
const emit = defineEmits<{ choose: [suggestion: Suggestion] }>()

const id = useId()
const field = ref<InstanceType<typeof NcTextField>>()
const opened = ref(false)
/** Not the index: the order can change while somebody chooses */
const activeKey = ref('')
defineExpose({ focus: () => field.value?.focus(), select: () => field.value?.select() })

const expanded = computed(() => opened.value && props.suggestions.length > 0)
const active = computed(() => expanded.value ? props.suggestions.findIndex(({ key }) => key === activeKey.value) : -1)

function type(value: string | number) {
	text.value = String(value)
	opened.value = true
	activeKey.value = ''
}

function press(event: KeyboardEvent) {
	if (event.isComposing || props.suggestions.length === 0) {
		return
	}
	if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault()
		// One more place than suggestions: back in the field, with nothing selected
		const places = props.suggestions.length + 1
		const place = (active.value + 1 + (event.key === 'ArrowDown' ? 1 : places - 1)) % places
		opened.value = true
		activeKey.value = props.suggestions[place - 1]?.key ?? ''
	} else if (event.key === 'Enter' && active.value !== -1) {
		event.preventDefault()
		choose(props.suggestions[active.value]!)
	} else if (event.key === 'Escape' && expanded.value) {
		// Would also close a sidebar
		event.stopPropagation()
		opened.value = false
	}
}

function choose(suggestion: Suggestion) {
	if (!suggestion.disabled) {
		opened.value = false
		emit('choose', suggestion)
	}
}
</script>

<style scoped>
.suggest {
	position: relative;
	flex: 1;
	min-width: 0;
}

.suggest__list {
	position: absolute;
	z-index: 10;
	inset-inline: 0;
	top: 100%;
	margin-top: 4px;
	padding: 4px;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-element);
	background: var(--color-main-background);
	box-shadow: 0 2px 8px var(--color-box-shadow);
}

.suggest__option {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: 44px;
	padding: 0 8px;
	border-radius: var(--border-radius-small);
	cursor: pointer;
}

.suggest__option:hover,
.suggest__option--active {
	background: var(--color-background-hover);
}

.suggest__option--active {
	outline: 2px solid var(--color-main-text);
	outline-offset: -2px;
}

.suggest__option--disabled {
	color: var(--color-text-maxcontrast);
	cursor: default;
}

.suggest__option > * {
	cursor: inherit;
}

.suggest__picture {
	--picture-size: 32px;
}

.suggest__name {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.suggest__hint {
	color: var(--color-text-maxcontrast);
	font-size: 0.9em;
}
</style>
