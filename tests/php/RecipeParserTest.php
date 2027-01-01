<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Service\RecipeParser;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class RecipeParserTest extends TestCase {
	private const array SOUP = ['@type' => 'Recipe', 'name' => 'Soup', 'recipeIngredient' => ['1 leek', '2 potatoes'], 'recipeYield' => '4 servings'];

	private static function page(mixed $data): string {
		return '<html><script>var a = "</p>";</script><script type="application/ld+json">' . json_encode($data) . '</script></html>';
	}

	public static function shapes(): array {
		return [
			'object' => [self::SOUP],
			'list' => [[['@type' => 'WebSite', 'name' => 'Kitchen'], self::SOUP]],
			'graph' => [['@context' => 'https://schema.org', '@graph' => [['@type' => 'Person', 'name' => 'Cook'], self::SOUP]]],
			'list of types' => [['@type' => ['Recipe', 'NewsArticle']] + self::SOUP],
			'type as address' => [['@type' => 'https://schema.org/Recipe'] + self::SOUP],
			'main part of a page' => [['@type' => 'WebPage', 'mainEntity' => self::SOUP]],
			'old name of the ingredients' => [['@type' => 'Recipe', 'name' => 'Soup', 'ingredients' => ['1 leek', '2 potatoes'], 'recipeYield' => '4 servings']],
			'ingredients as one text' => [['recipeIngredient' => "1 leek\n2 potatoes\n"] + self::SOUP],
			'ingredients as html' => [['recipeIngredient' => '<ul><li>1 leek</li><li>2 <b>potatoes</b></li></ul>'] + self::SOUP],
			'several servings' => [['recipeYield' => ['4', '4 servings']] + self::SOUP],
		];
	}

	#[DataProvider('shapes')]
	public function testShapes(array $data): void {
		$this->assertSame(
			['title' => 'Soup', 'ingredients' => ['1 leek', '2 potatoes'], 'servings' => '4 servings'],
			(new RecipeParser())->parse(self::page($data)),
		);
	}

	public function testPlainText(): void {
		$recipe = (new RecipeParser())->parse(self::page([
			'@type' => 'Recipe',
			'name' => ' Mac &amp; Cheese<script>alert(1)',
			'recipeIngredient' => ['&frac12;&nbsp;TL  Salz', '1 Prise &amp;#8211; Zucker', "Voll\u{AD}korn\u{200B}mehl", 'Milch < 2 %', 'Lauch (, in Ringen)', ['no text'], null, '  '],
			'recipeYield' => 4,
		]));
		$this->assertSame('Mac & Cheesealert(1)', $recipe['title'] ?? null);
		$this->assertSame(['½ TL Salz', '1 Prise – Zucker', 'Vollkornmehl', 'Milch < 2 %', 'Lauch (in Ringen)'], $recipe['ingredients'] ?? null);
		$this->assertSame('4', $recipe['servings'] ?? null);
	}

	public function testUncleanPages(): void {
		$parser = new RecipeParser();
		$broken = '<script type="application/ld+json">{"@type": "Recipe", </script>';
		$this->assertSame('Soup', $parser->parse($broken . self::page(self::SOUP))['title'] ?? null, 'a broken block before');
		$this->assertSame('Two lines', $parser->parse("<SCRIPT id=x type=application/ld&#43;json>{\"@type\":\"Recipe\",\"name\":\"Two\nlines\",\"recipeIngredient\":\"Egg\"}</SCRIPT>")['title'] ?? null);
		$this->assertSame('Brühe', $parser->parse("<script type='application/ld+json'>{\"@type\":\"Recipe\",\"name\":\"Br\xFChe\",\"recipeIngredient\":\"Ei\"}</script>")['title'] ?? null, 'not UTF-8');
	}

	public function testNoRecipe(): void {
		$parser = new RecipeParser();
		$this->assertNull($parser->parse(''));
		$this->assertNull($parser->parse('<h1>Soup</h1><ul><li>1 leek</li></ul>'));
		$this->assertNull($parser->parse(self::page(['@type' => 'NewsArticle', 'name' => 'Soup'])));
		$this->assertNull($parser->parse(self::page(['@type' => 'Recipe', 'name' => 'Only for subscribers'])));
		$this->assertNull($parser->parse(self::page('Recipe')));
		$this->assertNull($parser->parse(self::page(['@type' => 'ItemList', 'itemListElement' => [self::SOUP]])), 'a collection does not say which one');
	}

	public function testLimits(): void {
		$parser = new RecipeParser();
		$recipe = $parser->parse(self::page(['@type' => 'Recipe', 'name' => str_repeat('ü', 300), 'recipeIngredient' => array_fill(0, 200, 'Ei'), 'recipeYield' => str_repeat('4', 100)]));
		$this->assertSame(255, mb_strlen($recipe['title'] ?? ''));
		$this->assertCount(100, $recipe['ingredients'] ?? []);
		$this->assertSame(64, mb_strlen($recipe['servings'] ?? ''));

		$recipe = $parser->parse(self::page(['recipeIngredient' => array_fill(0, 50, str_repeat('ü', 300))] + self::SOUP));
		$this->assertSame(255, mb_strlen($recipe['ingredients'][0] ?? ''));
		$this->assertLessThanOrEqual(4000, mb_strlen(implode("\n", $recipe['ingredients'] ?? [])));
	}

	public function testHostilePagesAreReadQuickly(): void {
		$parser = new RecipeParser();
		$start = microtime(true);
		foreach (['<script', '<script type="application/ld+json">', '<script type="application/ld+json">[[', '</script', '[[0],'] as $text) {
			$this->assertNull($parser->parse(str_repeat($text, intdiv(5 * 1024 * 1024, strlen($text)))));
		}
		$this->assertNull($parser->parse('<script type="application/ld+json">[' . str_repeat('[0],', 250_000) . '0]</script>'));
		$parser->parse(self::page(['recipeIngredient' => str_repeat('<a', 400_000)] + self::SOUP));
		$this->assertLessThan(5, microtime(true) - $start);
	}
}
