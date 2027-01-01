<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

/**
 * Reads schema.org/Recipe from the JSON-LD of a page. Nearly every recipe site has it, search engines ask for it.
 * Everything returned is plain text.
 */
class RecipeParser {
	private const int MAX_BLOCK = 1024 * 1024;
	private const int MAX_LINES = 100;
	/** Also in SyncService and src/DishSidebar.vue */
	private const int MAX_INGREDIENTS = 4000;

	/** @return ?array{title: string, ingredients: list<string>, servings: string} */
	public function parse(string $html): ?array {
		if (!mb_check_encoding($html, 'UTF-8')) {
			$html = (string)mb_convert_encoding($html, 'UTF-8', 'Windows-1252');
		}
		// Bounded repeats: a hostile page must not keep the expression busy
		foreach (preg_split('~</script~i', $html) ?: [] as $part) {
			if (preg_match('~<script\b[^>]{0,500}?\bapplication/ld(?:\+|&#43;)json\b[^>]{0,500}>(.*)$~is', $part, $match) !== 1
				|| strlen($match[1]) > self::MAX_BLOCK) {
				continue;
			}
			// Line breaks inside of texts are not allowed in JSON, but common
			$recipe = $this->find(json_decode((string)preg_replace('/[\x00-\x1F]+/', ' ', $match[1]), true));
			if ($recipe !== null) {
				return $recipe;
			}
		}
		return null;
	}

	/** @return ?array{title: string, ingredients: list<string>, servings: string} */
	private function find(mixed $data, int $depth = 0): ?array {
		if (!is_array($data) || $depth > 5) {
			return null;
		}
		if ($this->isRecipe($data['@type'] ?? null)) {
			$ingredients = $this->lines($data['recipeIngredient'] ?? $data['ingredients'] ?? null);
			if ($ingredients !== []) {
				return [
					'title' => $this->line($data['name'] ?? null, 255),
					'ingredients' => $ingredients,
					'servings' => $this->servings($data['recipeYield'] ?? null),
				];
			}
		}
		$parts = array_is_list($data) ? $data : [$data['@graph'] ?? null, $data['mainEntity'] ?? null, $data['mainEntityOfPage'] ?? null];
		foreach ($parts as $part) {
			$recipe = $this->find($part, $depth + 1);
			if ($recipe !== null) {
				return $recipe;
			}
		}
		return null;
	}

	private function isRecipe(mixed $type): bool {
		foreach (is_array($type) ? $type : [$type] as $name) {
			if (is_string($name) && preg_match('~(?:^|[/:])Recipe$~D', $name) === 1) {
				return true;
			}
		}
		return false;
	}

	/** @return list<string> */
	private function lines(mixed $value): array {
		$lines = [];
		$left = self::MAX_INGREDIENTS;
		foreach (is_array($value) ? $value : [$value] as $text) {
			foreach (is_string($text) ? explode("\n", $this->plain($text)) : [] as $line) {
				$line = $this->line($line, 255);
				$left -= mb_strlen($line) + 1;
				if ($left < 0 || count($lines) === self::MAX_LINES) {
					return $lines;
				}
				if ($line !== '') {
					$lines[] = $line;
				}
			}
		}
		return $lines;
	}

	/** Often a list of "4" and "4 servings", the longest says most */
	private function servings(mixed $value): string {
		$longest = '';
		foreach (is_array($value) ? $value : [$value] as $text) {
			$text = $this->line(is_int($text) ? (string)$text : $text, 64);
			$longest = mb_strlen($text) > mb_strlen($longest) ? $text : $longest;
		}
		return $longest;
	}

	private function line(mixed $text, int $length): string {
		$text = is_string($text) ? $this->plain($text) : '';
		// A common recipe plugin writes "garlic (, chopped)"
		$text = str_replace('(, ', '(', (string)preg_replace('/[\s\p{Z}\p{Cc}]+/u', ' ', $text));
		return trim(mb_substr(trim($text), 0, $length));
	}

	/** Line breaks stay. Entities are often encoded twice. */
	private function plain(string $text): string {
		for ($i = 0; $i < 2; $i++) {
			$text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
		}
		$text = (string)preg_replace('~<(?:br|/p|/li|/div)\b[^<>]*>|\r~i', "\n", $text);
		// Tags, then invisible characters like soft hyphens
		return (string)preg_replace(['~</?[a-z][^<>]*>~i', '/\p{Cf}/u'], '', $text);
	}
}
