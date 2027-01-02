/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { MEASURE, NUMBER, RANGE, splitAmount, UNIT } from './amount.ts'

/** Also in lib/Service/SyncService.php */
export const MAX_SERVINGS = 99
/** Also in lib/Service/SyncService.php */
const MAX_SCALING = 12000

/** One line of the ingredients after scaling */
export interface ScaledLine {
	text: string
	/** The line and the servings it was written for, every further step starts from here */
	original: string
	from: number
	/** The calculated amount, if the kitchen amount in the text is clearly different */
	exact?: string
	/** Has a number that was not adjusted */
	unsure?: boolean
}

interface Quantity {
	value: number
	style: 'whole' | 'decimal' | 'glyph' | 'ascii'
	/** Decimal mark, or the slash of a fraction */
	mark?: string
	/** Mark between thousands */
	group?: string
	/** Between a number and its fraction */
	space?: string
}

/** What the text does when a line has no example itself */
interface Habits {
	mark: string
	ascii: boolean
}

type Kind = 'metric' | 'spoon' | 'cup' | 'pack' | 'piece' | 'whole' | 'pinch'

const GLYPHS: Record<string, number> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8 }
const FRACTIONS = [[1, 8], [1, 4], [1, 3], [3, 8], [1, 2], [5, 8], [2, 3], [3, 4], [7, 8]] as const
const DENOMINATORS = [2, 3, 4, 5, 6, 8]

/**
 * The kitchen rules. Below the limit an amount goes to the nearest of these parts of a whole, a tie goes up.
 * The smallest part is also the smallest amount, so nothing becomes zero.
 */
const PARTS: Record<Exclude<Kind, 'metric'>, [below: number, parts: number[]][]> = {
	spoon: [[1, [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1]], [10, [0, 1 / 2, 1]], [Infinity, [0, 1]]],
	cup: [[1, [1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]], [10, [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]], [Infinity, [0, 1 / 2, 1]]],
	// Packets of baking powder, sticks of butter, bunches
	pack: [[3, [0, 1 / 4, 1 / 2, 3 / 4, 1]], [Infinity, [0, 1 / 2, 1]]],
	// Onions
	piece: [[1, [1 / 4, 1 / 2, 1]], [3, [0, 1 / 2, 1]], [Infinity, [0, 1]]],
	// Eggs, cloves, tins
	whole: [[1, [1]], [Infinity, [0, 1]]],
	pinch: [[1, [1]], [Infinity, [0, 1]]],
}
/** Steps in g and ml */
const METRIC_STEPS: [below: number, step: number][] = [[1, 0.05], [5, 0.1], [10, 0.5], [50, 1], [1000, 5], [Infinity, 10]]

/** The first that fits. Other units are packs, things without a unit are pieces. */
const KINDS: [words: string, kind: Kind, inSmallUnit?: number][] = [
	['g|gramm|grams?|mg|ml|milliliter|millilit(?:er|re)s?', 'metric', 1],
	['kg|kilo|kilogramm|l|lit(?:er|res?|ers)', 'metric', 1000],
	['dl', 'metric', 100],
	['cl', 'metric', 10],
	['el|tl|esslöffel|teelöffel|tbsps?|tsps?|tablespoons?|teaspoons?|cm', 'spoon'],
	['cups?|tassen?|pints?|quarts?|oz|ounces?|lbs?|pounds?|pfund|inch(?:es)?|zoll', 'cup'],
	['prisen?|msp|messerspitzen?|schuss|spritzer|pinch(?:es)?|dash(?:es)?', 'pinch'],
	['dosen?|tins?|cans?|glas|gläser|jars?|flaschen?|bottles?|beutel|tüten?|bags?|netz|kasten|kästen|box(?:es)?|rollen?|rolls?'
		+ '|zehen?|cloves?|blatt|blätter|zweige?|stiele?|sprigs?|scheiben?|slices?|kugeln?|stk|stücke?|pieces?', 'whole'],
]
const KIND_PATTERNS = KINDS.map(([words, kind, size]) => ({ pattern: new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, 'iu'), kind, size }))
/** Things without a unit nobody cuts in half */
const WHOLE_THINGS = /(?<!\p{L})(?:ei(?:er)?|eigelbe?|eiweiße?|eidotter|eggs?|cloves?|lea(?:f|ves)|nelken?|garnelen?|prawns?|shrimps?)(?!\p{L})|(?:zehen?|blatt|blätter|beeren?|körner)(?!\p{L})/iu

const LINE = new RegExp(`^(\\s*(?:(?:ca\\.?|circa|etwa|about)\\s+)?)(${RANGE})(.*)$`, 'iu')
const SPAN = new RegExp(`^(${NUMBER})(\\s*(?:[-–]|bis\\s|to\\s)\\s*)(${NUMBER})$`, 'iu')
/** "2 x 400 g", "2 x 400g cans" */
const TIMES = new RegExp(`^\\s?x(?:\\s+${MEASURE})?(?:\\s+${UNIT})?\\s$`, 'iu')
/** What follows the number: unit, the same once more, and what it is packed in */
const PARTS_OF_REST = new RegExp(`^[\\s-]*(${UNIT})?(?:\\s*([(/])\\s*(à\\s+|ca\\.\\s+)?${MEASURE}\\)?)?(?:\\s+(${UNIT}))?\\s$`, 'iu')
const SECOND = new RegExp(`^([\\s-]*${UNIT}\\s*[(/]\\s*(?:ca\\.\\s+)?)(${RANGE})[\\s-]*(${UNIT})`, 'iu')
/** Numbers that are no amount, or the size of one piece */
const NO_AMOUNT = /(?<!\p{L})(?:type|typ|tipo|nr)\.?\s*\d+|\d+(?:[.,]\d+)?\s*%|(?<!\p{L})(?:à|je|each)\s+(?:ca\.\s+)?\d+(?:[.,/-]\d+)*/giu
const NUMBER_WORD = /^\s*(?:eine?[nr]?(?!\s(?:paar|wenig|bisschen)\s)|(?:an|one|two|three|four|half|halbe[rs]?|zwei|drei|vier)|a(?!\s(?:few|little|bit)\s))\s/iu

/**
 * For how many servings a recipe is, 0 if it does not say so. Of "4-6 servings" the smaller number,
 * then nobody stays hungry. "1 Blech" and "12 muffins" are no servings.
 *
 * @param text as written on the page
 */
export function readServings(text: string): number {
	const match = /^\s*(\d+)\s*$/.exec(text)
		?? /(?<![\d.,/⁄½¼¾⅓⅔⅛-])(\d+)(?:\s*(?:[-–]|bis|to|or|oder)\s*\d+)?\s*(?:portion|person|servings?\b|people\b|pers\b)/i.exec(text)
		?? /(?:\bserves|\bservings|\bportionen|\bpersonen)\s*:?\s*(\d+)(?![.,/⁄]?\d|\s*[½¼¾⅓⅔⅛])/i.exec(text)
	const servings = Number(match?.[1] ?? 0)
	return servings <= MAX_SERVINGS ? servings : 0
}

/**
 * Empty if it is not certain what the number means
 *
 * @param text one number
 * @param small in g, ml or mg: only there "1.000" can be nothing but a thousand
 */
function readNumber(text: string, small: boolean): Quantity | undefined {
	const glyph = /^(?:(\d+)(\s*))?([½¼¾⅓⅔⅛])$/.exec(text)
	if (glyph) {
		return { value: Number(glyph[1] ?? 0) + GLYPHS[glyph[3]!]!, style: 'glyph', space: glyph[2] }
	}
	const fraction = /^(?:(\d+)\s+)?(\d+)([/⁄])(\d+)$/.exec(text)
	if (fraction) {
		const [over, under] = [Number(fraction[2]), Number(fraction[4])]
		return over > 0 && over < under && DENOMINATORS.includes(under)
			? { value: Number(fraction[1] ?? 0) + over / under, style: 'ascii', mark: fraction[3] }
			: undefined
	}
	if (/^[1-9]\d*$/.test(text)) {
		return { value: Number(text), style: 'whole' }
	}
	const group = /^([1-9]\d{0,2})([.,])(\d{3})$/.exec(text)
	if (group) {
		return small ? { value: Number(group[1]! + group[3]!), style: 'whole', group: group[2] } : undefined
	}
	const decimal = /^(0|[1-9]\d*)([.,])(\d+)$/.exec(text)
	const value = decimal ? Number(`${decimal[1]}.${decimal[3]}`) : 0
	return value > 0 ? { value, style: 'decimal', mark: decimal![2] } : undefined
}

function toFraction(value: number): { whole: number, fraction?: typeof FRACTIONS[number] } | undefined {
	const whole = Math.floor(value + 1e-6)
	const rest = value - whole
	const fraction = FRACTIONS.find(([over, under]) => Math.abs(rest - over / under) < 1e-6)
	return fraction || Math.abs(rest) < 1e-6 ? { whole, fraction } : undefined
}

/**
 * @param value rounded amount
 * @param like the amount that was there, its style stays
 * @param metric "0,5 l", but "½ EL"
 * @param habits of the whole text
 */
function write(value: number, like: Quantity, metric: boolean, habits: Habits): string {
	const parts = toFraction(value)
	if (parts?.fraction && like.style !== 'decimal' && !(metric && like.style === 'whole')) {
		const [over, under] = parts.fraction
		const glyph = Object.keys(GLYPHS).find((key) => Math.abs(GLYPHS[key]! - over / under) < 1e-6)
		const ascii = !glyph || like.style === 'ascii' || (like.style === 'whole' && habits.ascii)
		const text = ascii ? `${over}${like.style === 'ascii' ? like.mark : '/'}${under}` : glyph
		return parts.whole === 0 ? text : parts.whole + (ascii ? ' ' : like.space ?? ' ') + text
	}
	const mark = like.style === 'decimal' ? like.mark! : like.group ? { '.': ',', ',': '.' }[like.group]! : habits.mark
	const [whole, decimals] = String(Number(value.toFixed(3))).split('.')
	return (like.group ? whole!.replace(/\B(?=(\d{3})+$)/g, like.group) : whole) + (decimals ? mark + decimals : '')
}

function round(value: number, kind: Kind, size: number, style: Quantity['style']): number {
	if (kind === 'metric') {
		const parts = [0, ...FRACTIONS.map(([over, under]) => over / under), 1].map((part) => Math.floor(value) + part)
		// "¼ l" stays a fraction if there is one that fits
		const fraction = style === 'glyph' || style === 'ascii' ? parts.find((part) => part > 0 && Math.abs(part - value) / value < 0.03) : undefined
		const step = METRIC_STEPS.find(([below]) => value * size < below)![1]
		return fraction ?? Math.max(1, Math.round(value * size / step + 1e-6)) * step / size
	}
	// 0.33 cups is no number anybody writes
	const parts = PARTS[kind].find(([below]) => value < below)![1].filter((part) => style !== 'decimal' || Number.isInteger(part * 8))
	return parts.map((part) => Math.floor(value) * (value < 1 ? 0 : 1) + part)
		.filter((part) => part > 0)
		.reduce((best, part) => Math.abs(part - value) <= Math.abs(best - value) + 1e-6 ? part : best)
}

const findKind = (words: string) => KIND_PATTERNS.find(({ pattern }) => pattern.test(words))

/**
 * Number or range, scaled. Empty if it is not certain.
 *
 * @param text "2", "1 ½", "2-3"
 * @param unit its unit, or the thing itself if it has none
 * @param hasUnit if it is a unit
 * @param factor what to multiply with
 * @param habits of the whole text
 */
function scaleRange(text: string, unit: string, hasUnit: boolean, factor: number, habits: Habits): { text: string, exact?: string } | undefined {
	const known = findKind(hasUnit ? unit : /^\S*/.exec(unit)![0])
	let kind = known?.kind ?? (hasUnit ? 'pack' : WHOLE_THINGS.test(unit) ? 'whole' : 'piece')
	const span = SPAN.exec(text)
	const texts = span ? [span[1]!, span[3]!] : [text]
	const numbers = texts.map((number) => readNumber(number, known?.size === 1))
	if (!numbers.every((number) => number !== undefined)) {
		return undefined
	}
	const [low, high] = [numbers[0]!.value, numbers.at(-1)!.value]
	const counted = ['pack', 'piece', 'whole'].includes(kind)
	// "1-1/2 cups" is one and a half
	if (span && low >= high) {
		return undefined
	}
	// "3/4 Möhren" are three or four, "4711 Seife" is a name
	if (counted && (texts.some((number) => /^[23][/⁄][34]$/.test(number)) || (!hasUnit && high >= 100))) {
		return undefined
	}
	// Who writes "½ Dose" does halve tins
	if (kind === 'whole' && numbers.some(({ value }) => !Number.isInteger(value))) {
		kind = 'pack'
	}
	const size = known?.size ?? 1
	const exact = numbers.map(({ value }) => value * factor)
	const rounded = exact.map((value, index) => round(value, kind, size, numbers[index]!.style))
	const written = rounded.map((value, index) => write(value, numbers[index]!, kind === 'metric', habits))
	const shown = exact.map((value, index) => toFraction(value) && numbers[index]!.style !== 'decimal'
		? write(value, { value, style: 'glyph' }, false, habits)
		: write(Number(value.toFixed(2)) || value, { value, style: 'decimal', mark: habits.mark }, false, habits))
	// Pieces are never rounded without saying so, a pinch is a pinch
	const limit = counted ? 1e-6 : 0.1
	const differs = kind !== 'pinch' && rounded.some((value, index) => Math.abs(value / exact[index]! - 1) > limit)
	return {
		text: span && written[0] !== written[1] ? written[0] + span[2]! + written[1] : written[0]!,
		...(differs ? { exact: [...new Set(shown)].join('-') } : {}),
	}
}

function scaleLine(line: string, factor: number, habits: Habits): Pick<ScaledLine, 'text' | 'exact' | 'unsure'> {
	const { name, amount } = splitAmount(line)
	const hasNumber = (text: string) => /[\d½¼¾⅓⅔⅛]/.test(text.replace(NO_AMOUNT, ''))
	const match = LINE.exec(line)
	// A tin is an amount, a pinch stays one
	const kept = { text: line, unsure: hasNumber(line) || (NUMBER_WORD.test(line) && findKind(amount)?.kind !== 'pinch') }
	const inAmount = LINE.exec(amount + ' ')
	// "1 28-ounce can", "2 % Fett"
	if (!match || !inAmount || inAmount[2] !== match[2]!.replace(/\s+/g, ' ') || /^[\d%½¼¾⅓⅔⅛]/.test(name)) {
		return kept
	}
	const [, before, number, after] = match as unknown as string[]
	const rest = inAmount[3]!
	const unsure = hasNumber(name)
	const result = (scaled: { text: string, exact?: string } | undefined, tail = after!) => scaled
		? { text: before + scaled.text + tail, exact: scaled.exact, unsure }
		: kept

	if (TIMES.test(rest)) {
		return result(scaleRange(number!, 'Dosen', true, factor, habits))
	}
	const parts = PARTS_OF_REST.exec(rest)
	if (!parts) {
		return kept
	}
	const [, unit, sign, each, packed] = parts
	const scaled = scaleRange(number!, unit ?? packed ?? name, (unit ?? packed) !== undefined, factor, habits)
	if (!sign) {
		// "400g can" is the size of a tin
		return packed ? kept : result(scaled)
	}
	const kind = unit && findKind(unit)?.kind
	if (!kind || kind === 'whole') {
		// The size of one: "2 (14 oz) cans", "1 Dose (400 g)". With "2 Dosen (400 g)" nobody knows.
		return sign === '(' && (packed || number === '1' || each?.startsWith('à')) ? result(scaled) : kept
	}
	// The same amount in another unit: "1/2 cup (125 ml)"
	const second = SECOND.exec(after!)
	const other = second && !packed && !each?.startsWith('à') && scaleRange(second[2]!, second[3]!, true, factor, habits)
	return other ? result(scaled, second[1] + other.text + after!.slice(second[1]!.length + second[2]!.length)) : kept
}

/**
 * What is saved with a dish, so that scaling can go on from the original lines later and on other devices
 *
 * @param lines result of the last scaling
 * @param text ingredients, lines changed by hand since then are left out
 * @param servings the text is for now, lines written for this number are their own original
 */
export function writeScaling(lines: ScaledLine[], text: string, servings: number): string {
	const shown = text.split('\n')
	const scaled = lines.filter((line) => line.from !== servings && shown.includes(line.text))
	const saved = scaled.length > 0 ? JSON.stringify(scaled.map(({ text, original, from }) => [text, original, from])) : ''
	return saved.length <= MAX_SCALING ? saved : ''
}

/**
 * @param saved from writeScaling, maybe of another version
 */
export function readScaling(saved = ''): ScaledLine[] {
	try {
		const lines: unknown = JSON.parse(saved)
		return (Array.isArray(lines) ? lines : [])
			.filter((line) => Array.isArray(line) && typeof line[0] === 'string' && typeof line[1] === 'string'
				&& Number.isInteger(line[2]) && line[2] > 0 && line[2] <= MAX_SERVINGS)
			.map(([text, original, from]) => ({ text, original, from }))
	} catch {
		return []
	}
}

/** How the text writes numbers */
function findHabits(text: string, language: string): Habits {
	const decimal = /(?<![\d.,])\d+([.,])\d{1,2}(?![\d.,])/.exec(text)?.[1]
	const group = /(?<![\d.,])[1-9]\d{0,2}([.,])\d{3}(?![\d.,])/.exec(text)?.[1]
	return {
		mark: decimal ?? (group ? { '.': ',', ',': '.' }[group]! : (1.5).toLocaleString(language).charAt(1)),
		ascii: /\d\/\d/.test(text),
	}
}

/**
 * Ingredients for another number of servings. Only the amount at the start of a line changes, and only if
 * it is certain what it means. Lines that come from an earlier step are calculated from their original, so
 * the way back gives the old text and nothing is rounded twice. Lines typed in between start anew.
 *
 * @param text ingredients, one per line
 * @param from servings the text is for now
 * @param to servings wanted
 * @param past result of the step before
 * @param language of the account, decides between "0,5" and "0.5" if the text does not
 */
export function scaleIngredients(text: string, from: number, to: number, past: ScaledLine[], language: string): ScaledLine[] {
	const lines = text.split('\n')
	const origins = lines.map((line) => {
		const same = past.filter((entry) => entry.text === line)
		const before = lines.filter((other) => other === line)
		// Two lines look the same after rounding and one was removed: nobody knows which
		return same.length === before.length || new Set(same.map(({ original, from }) => `${from} ${original}`)).size === 1
			? same
			: []
	})
	const seen = new Map<string, number>()
	const sources = lines.map((line, index) => {
		const place = seen.get(line) ?? 0
		seen.set(line, place + 1)
		const source = origins[index]![place] ?? origins[index]![0]
		return source ? { original: source.original, from: source.from } : { original: line, from }
	})
	const habits = findHabits(sources.map(({ original }) => original).join('\n'), language)
	return sources.map((source) => ({
		...source,
		...(source.from === to ? { text: source.original } : scaleLine(source.original, to / source.from, habits)),
	}))
}
