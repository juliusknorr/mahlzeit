<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCA\Mahlzeit\Migration\Version001000Date20270102220000;
use OCA\Mahlzeit\Service\HouseholdService;
use OCA\Mahlzeit\Service\SyncService;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\Migration\IOutput;
use OCP\Server;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class SyncServiceTest extends TestCase {
	private SyncService $service;
	private string $anna;
	private string $ben;

	protected function setUp(): void {
		$this->service = Server::get(SyncService::class);
		$this->anna = uniqid('mahlzeit-anna-');
		$this->ben = uniqid('mahlzeit-ben-');
	}

	protected function tearDown(): void {
		Server::get(HouseholdService::class)->removeUser($this->anna);
		Server::get(HouseholdService::class)->removeUser($this->ben);
	}

	private static function item(string $id, array $fields): array {
		return ['type' => 'item', 'id' => $id, 'fields' => $fields];
	}

	private static function dish(string $id, array $fields): array {
		return ['type' => 'dish', 'id' => $id, 'fields' => $fields];
	}

	/** @return array<string, array> */
	private function dishes(array $response): array {
		return array_column($response['dishes'], null, 'id');
	}

	private function send(string $user, array ...$changes): array {
		return $this->service->sync($user, null, 0, $changes);
	}

	private function countRows(string $table, string $household): int {
		$qb = Server::get(IDBConnection::class)->getQueryBuilder();
		return (int)$qb->select($qb->func()->count('*'))
			->from($table)
			->where($qb->expr()->eq($table === 'mahlzeit_households' ? 'id' : 'household_id', $qb->createNamedParameter((int)$household)))
			->executeQuery()
			->fetchOne();
	}

	public function testStartsWithCategories(): void {
		$first = $this->send($this->anna);
		$this->assertTrue($first['reset']);
		$this->assertSame([], $first['items']);
		$this->assertCount(10, $first['categories']);
		$this->assertContains('produce', array_column($first['categories'], 'id'));
		$this->assertSame($first['household'], $this->send($this->anna)['household']);
	}

	public function testSavesAnItem(): void {
		$result = $this->send($this->anna, self::item('a', ['name' => ' Milch ', 'amount' => '2 l', 'categoryId' => 'dairy', 'done' => false, 'createdAt' => 1798836665203]));
		$this->assertSame([[
			'id' => 'a', 'name' => 'Milch', 'amount' => '2 l', 'categoryId' => 'dairy', 'dishId' => '', 'picture' => '', 'done' => false, 'createdAt' => 1798836665203, 'deleted' => false,
		]], $result['items']);
	}

	public function testReturnsOnlyWhatIsNew(): void {
		$first = $this->send($this->anna, self::item('a', ['name' => 'Milch']), self::item('b', ['name' => 'Brot']));
		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [self::item('b', ['done' => true])]);
		$this->assertFalse($second['reset']);
		$this->assertSame(['b'], array_column($second['items'], 'id'));
		$this->assertTrue($second['items'][0]['done']);
		$this->assertSame([], $second['categories']);

		$third = $this->service->sync($this->anna, $first['household'], $second['revision'], []);
		$this->assertSame([], $third['items']);
		$this->assertSame($second['revision'], $third['revision']);
	}

	public function testSendingTwiceDoesNoHarm(): void {
		$change = self::item('a', ['name' => 'Milch', 'amount' => '1 l']);
		$this->send($this->anna, $change);
		$result = $this->send($this->anna, $change);
		$this->assertCount(1, $result['items']);
		$this->assertSame('1 l', $result['items'][0]['amount']);
	}

	public function testKeepsFieldsThatAreNotSent(): void {
		$this->send($this->anna, self::item('a', ['name' => 'Milch', 'amount' => '1 l']));
		$item = $this->send($this->anna, self::item('a', ['done' => true]))['items'][0];
		$this->assertSame(['Milch', '1 l', true], [$item['name'], $item['amount'], $item['done']]);
	}

	public function testRemovedItemsAreReported(): void {
		$first = $this->send($this->anna, self::item('a', ['name' => 'Milch']));
		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [self::item('a', ['deleted' => true])]);
		$this->assertTrue($second['items'][0]['deleted']);
		// Somebody ticks it offline: it stays removed
		$this->assertTrue($this->send($this->anna, self::item('a', ['done' => true]))['items'][0]['deleted']);
	}

	public function testAccountsDoNotSeeEachOther(): void {
		$this->send($this->anna, self::item('a', ['name' => 'Milch']));
		$ben = $this->send($this->ben, self::item('a', ['name' => 'Brot']));
		$this->assertSame(['Brot'], array_column($ben['items'], 'name'));
		$this->assertSame(['Milch'], array_column($this->send($this->anna)['items'], 'name'));
	}

	public function testKeepsItemsButNotCategoriesOfAnotherHousehold(): void {
		$anna = $this->send($this->anna);
		$this->send($this->ben, self::item('b', ['name' => 'Brot']));
		$result = $this->service->sync($this->ben, $anna['household'], 1, [
			self::item('a', ['name' => 'Milch']),
			['type' => 'category', 'id' => 'own', 'fields' => ['name' => 'Haustier']],
		]);
		$this->assertNotSame($anna['household'], $result['household']);
		$this->assertTrue($result['reset']);
		$this->assertEqualsCanonicalizing(['Brot', 'Milch'], array_column($result['items'], 'name'));
		$this->assertNotContains('own', array_column($result['categories'], 'id'));
		$this->assertSame([], $this->send($this->anna)['items']);
	}

	public function testSendsEverythingAfterARestoredBackup(): void {
		$first = $this->send($this->anna, self::item('a', ['name' => 'Milch']));
		$result = $this->service->sync($this->anna, $first['household'], $first['revision'] + 50, []);
		$this->assertTrue($result['reset']);
		$this->assertCount(1, $result['items']);
	}

	public static function nonsense(): array {
		return [
			'no array' => ['text'],
			'unknown type' => [['type' => 'household', 'id' => 'a', 'fields' => ['name' => 'x']]],
			'no id' => [['type' => 'item', 'fields' => ['name' => 'x']]],
			'bad id' => [self::item("a'b", ['name' => 'x'])],
			'long id' => [self::item(str_repeat('a', 37), ['name' => 'x'])],
			'no fields' => [['type' => 'item', 'id' => 'a']],
			'no name' => [self::item('a', ['done' => true])],
			'empty name' => [self::item('a', ['name' => '  '])],
			'dish without a day' => [self::dish('a', ['title' => 'x'])],
			'dish without a title' => [self::dish('a', ['day' => '2027-01-01', 'title' => ' '])],
			'day that does not exist' => [self::dish('a', ['day' => '2027-02-30', 'title' => 'x'])],
			'day with a time' => [self::dish('a', ['day' => '2027-01-01T10:00', 'title' => 'x'])],
			'day with a line break' => [self::dish('a', ['day' => "2027-01-01\n", 'title' => 'x'])],
			'day as a number' => [self::dish('a', ['day' => 20270101, 'title' => 'x'])],
			'leftovers of nothing' => [self::dish('a', ['day' => '2027-01-01', 'leftoversOf' => 'gone'])],
			'shop without a name' => [['type' => 'shop', 'id' => 'a', 'fields' => ['order' => ['produce']]]],
			'name is an array' => [self::item('a', ['name' => ['x']])],
		];
	}

	#[DataProvider('nonsense')]
	public function testSkipsNonsenseAndSavesTheRest(mixed $change): void {
		$result = $this->service->sync($this->anna, null, 0, [$change, self::item('good', ['name' => 'Milch'])]);
		$this->assertSame(['good'], array_column($result['items'], 'id'));
		$this->assertSame([], $result['dishes']);
		$this->assertSame([], $result['shops']);
	}

	public function testPicture(): void {
		$item = $this->send($this->anna, self::item('a', ['name' => 'Lauch', 'picture' => 'leafy-green']))['items'][0];
		$this->assertSame('leafy-green', $item['picture']);
		// Nothing but a name ends up in the style of the page
		$this->assertSame('leafy-green', $this->send($this->anna, self::item('a', ['picture' => 'x") url(']))['items'][0]['picture']);
		$this->assertSame('', $this->send($this->anna, self::item('a', ['picture' => '']))['items'][0]['picture']);
	}

	public function testShortensLongTexts(): void {
		$item = $this->send($this->anna, self::item('a', ['name' => str_repeat('ä', 300), 'amount' => str_repeat('ö', 100)]))['items'][0];
		$this->assertSame(255, mb_strlen($item['name']));
		$this->assertSame(64, mb_strlen($item['amount']));
	}

	public function testCategories(): void {
		$this->send($this->anna,
			['type' => 'category', 'id' => 'pets', 'fields' => ['name' => 'Haustier', 'position' => 1.5]],
			['type' => 'category', 'id' => 'frozen', 'fields' => ['deleted' => true]],
		);
		$categories = array_column($this->send($this->anna)['categories'], null, 'id');
		$this->assertSame(['id' => 'pets', 'name' => 'Haustier', 'position' => 1.5, 'deleted' => false], $categories['pets']);
		$this->assertTrue($categories['frozen']['deleted']);
	}

	public function testSavesAndMovesADish(): void {
		$first = $this->send($this->anna, self::dish('d', ['day' => '2027-01-01', 'position' => 1, 'title' => ' Lasagne ', 'ingredients' => "500 g Hack\nKäse\n", 'url' => 'https://example.com/lasagne']));
		$this->assertSame([[
			'id' => 'd', 'day' => '2027-01-01', 'position' => 1.0, 'title' => 'Lasagne', 'ingredients' => "500 g Hack\nKäse", 'servings' => 0, 'scaling' => '', 'url' => 'https://example.com/lasagne', 'leftoversOf' => '', 'deleted' => false,
		]], $first['dishes']);

		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [self::dish('d', ['day' => '2028-02-29', 'position' => 1.5])]);
		$this->assertSame(['2028-02-29', 1.5, 'Lasagne'], [$second['dishes'][0]['day'], $second['dishes'][0]['position'], $second['dishes'][0]['title']]);
		$this->assertSame([], $this->service->sync($this->anna, $first['household'], $second['revision'], [])['dishes']);

		// Nonsense in one field leaves it as it was
		$third = $this->send($this->anna, self::dish('d', ['day' => '2027-13-01', 'position' => INF, 'title' => '', 'url' => 'javascript:alert(1)']));
		$this->assertSame($second['dishes'], $third['dishes']);
		$this->assertSame('', $this->send($this->anna, self::dish('d', ['url' => '']))['dishes'][0]['url']);
	}

	public function testKeepsWhatTheIngredientsAreFor(): void {
		$servings = fn (array $fields): int => $this->send($this->anna, self::dish('d', $fields))['dishes'][0]['servings'];
		$this->assertSame(4, $servings(['day' => '2027-01-01', 'title' => 'Lasagne', 'ingredients' => '500 g Hack', 'servings' => 4]));
		$this->assertSame(4, $servings(['title' => 'Lasagne al forno']));
		foreach ([-1, 100, 2.5, '2', null, true, [2]] as $nonsense) {
			$this->assertSame(4, $servings(['servings' => $nonsense]));
		}
		$this->assertSame(99, $servings(['servings' => 99]));
		$this->assertSame(0, $servings(['servings' => 0]));

		$this->assertSame(2, $servings(['ingredients' => '250 g Hack', 'servings' => 2]));
		// From a version that does not know servings
		$this->assertSame(0, $servings(['ingredients' => '1 kg Hack']));
	}

	public function testKeepsTheOriginalLinesOnlyWithTheirIngredients(): void {
		$scaling = fn (array $fields): string => $this->send($this->anna, self::dish('d', $fields))['dishes'][0]['scaling'];
		$saved = '[["2 Eier","3 Eier",4]]';
		$this->assertSame($saved, $scaling(['day' => '2027-01-01', 'title' => 'Lasagne', 'ingredients' => '2 Eier', 'servings' => 2, 'scaling' => $saved]));
		$this->assertSame($saved, $scaling(['title' => 'Lasagne al forno']));
		$this->assertSame($saved, $scaling(['scaling' => ['nonsense']]));
		// From a version that does not know them
		$this->assertSame('', $scaling(['ingredients' => '5 Eier', 'servings' => 2]));
		$this->assertSame('', $scaling(['scaling' => str_repeat('x', 12001)]));
	}

	public function testADishWithoutADayIsInTheCollection(): void {
		$result = $this->send($this->anna, self::dish('c', ['day' => '', 'title' => 'Lasagne', 'ingredients' => '500 g Hack', 'servings' => 4]));
		$this->assertSame(['', 'Lasagne', 4], [$result['dishes'][0]['day'], $result['dishes'][0]['title'], $result['dishes'][0]['servings']]);
		$planned = $this->send($this->anna, self::dish('d', ['day' => '2027-01-01', 'title' => 'Lasagne']), self::dish('d', ['day' => '']));
		$this->assertSame('2027-01-01', array_column($planned['dishes'], 'day', 'id')['d'], 'a planned one keeps its day');
		$this->assertCount(2, $this->send($this->anna, self::dish('x', ['title' => 'Without']), self::dish('y', ['day' => '', 'leftoversOf' => 'd']))['dishes']);
	}

	public function testMigrationStartsTheCollection(): void {
		$before = $this->send($this->anna,
			self::dish('1', ['day' => '2026-12-01', 'title' => 'lasagne', 'ingredients' => 'old']),
			self::dish('2', ['day' => '2026-12-20', 'title' => 'Lasagne', 'ingredients' => 'new', 'servings' => 4, 'url' => 'https://example.com/']),
			self::dish('3', ['day' => '2026-12-20', 'title' => 'LASAGNE', 'ingredients' => 'removed', 'deleted' => true]),
			self::dish('4', ['day' => '2026-12-21', 'leftoversOf' => '2']),
			self::dish('5', ['day' => '2026-12-22', 'title' => 'Käsespätzle', 'deleted' => true]),
		);
		$this->send($this->ben);
		$migration = Server::get(Version001000Date20270102220000::class);
		foreach ([1, 2] as $_) {
			$migration->postSchemaChange($this->createMock(IOutput::class), static fn () => null, []);
			// Devices that know everything so far have to hear about it
			$new = $this->service->sync($this->anna, $before['household'], $before['revision'], [])['dishes'];
			$this->assertEqualsCanonicalizing([['', 'Lasagne', 'new', 4, 'https://example.com/'], ['', 'Käsespätzle', '', 0, '']],
				array_map(static fn (array $dish): array => [$dish['day'], $dish['title'], $dish['ingredients'], $dish['servings'], $dish['url']], $new));
		}
		$this->assertSame([], $this->send($this->ben)['dishes']);
	}

	public function testAccountsDoNotSeeEachOthersDishes(): void {
		$this->send($this->anna, self::dish('d', ['day' => '2027-01-01', 'title' => 'Lasagne']));
		$this->assertSame([], $this->send($this->ben, self::dish('d', ['deleted' => true]), self::dish('l', ['day' => '2027-01-02', 'leftoversOf' => 'd']))['dishes']);
		$this->assertFalse($this->send($this->anna)['dishes'][0]['deleted']);
	}

	public function testItemsKnowTheirDish(): void {
		$this->send($this->anna, self::item('a', ['name' => 'Hack', 'dishId' => 'd']));
		// A device with the previous version does not send the field
		$this->assertSame('d', $this->send($this->anna, self::item('a', ['name' => 'Tofu', 'done' => true]))['items'][0]['dishId']);
	}

	public function testRemovingADishRemovesItsLeftovers(): void {
		$first = $this->send($this->anna,
			self::dish('d', ['day' => '2027-01-01', 'title' => 'Lasagne']),
			self::dish('other', ['day' => '2027-01-01', 'title' => 'Curry']),
			self::dish('l1', ['day' => '2027-01-02', 'leftoversOf' => 'd']),
			self::dish('l2', ['day' => '2027-01-03', 'leftoversOf' => 'd']),
			self::dish('l3', ['day' => '2027-01-03', 'leftoversOf' => 'other']),
			self::dish('chain', ['day' => '2027-01-04', 'leftoversOf' => 'l1']),
		);
		$this->assertSame('d', $this->dishes($first)['l1']['leftoversOf']);
		$this->assertArrayNotHasKey('chain', $this->dishes($first));

		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [self::dish('d', ['deleted' => true])]);
		$this->assertEqualsCanonicalizing(['d', 'l1', 'l2'], array_column($second['dishes'], 'id'));
		$this->assertSame([true], array_values(array_unique(array_column($second['dishes'], 'deleted'))));
	}

	public function testLeftoversPlannedAfterTheDishWasRemoved(): void {
		$this->send($this->anna, self::dish('d', ['day' => '2027-01-01', 'title' => 'Lasagne']), self::dish('d', ['deleted' => true]));
		$dishes = $this->dishes($this->send($this->anna, self::dish('l', ['day' => '2027-01-02', 'leftoversOf' => 'd'])));
		$this->assertTrue($dishes['l']['deleted']);
	}

	private static function shop(string $id, array $fields): array {
		return ['type' => 'shop', 'id' => $id, 'fields' => $fields];
	}

	public function testShops(): void {
		$first = $this->send($this->anna, self::shop('s', ['name' => ' Drogerie ', 'order' => ['household', 'drinks'], 'off' => ['produce']]), self::shop('t', ['name' => 'Markt']));
		$shops = array_column($first['shops'], null, 'id');
		$this->assertSame(['id' => 's', 'name' => 'Drogerie', 'order' => ['household', 'drinks'], 'off' => ['produce'], 'deleted' => false], $shops['s']);
		$this->assertSame([[], []], [$shops['t']['order'], $shops['t']['off']]);

		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [self::shop('s', ['off' => []])]);
		$this->assertSame([['id' => 's', 'name' => 'Drogerie', 'order' => ['household', 'drinks'], 'off' => [], 'deleted' => false]], $second['shops']);
		$third = $this->service->sync($this->anna, $first['household'], $second['revision'], [self::shop('s', ['deleted' => true])]);
		$this->assertTrue($third['shops'][0]['deleted']);
		$this->assertSame([], $this->service->sync($this->anna, $first['household'], $third['revision'], [])['shops']);
		$this->assertSame([], $this->send($this->ben, self::shop('s', ['deleted' => true]))['shops']);
	}

	public function testShopsKeepOnlyValidCategories(): void {
		$shop = $this->send($this->anna, self::shop('s', ['name' => str_repeat('ä', 100), 'order' => ['a', 'a', 'b,c', '', 5, ['d'], null, str_repeat('e', 37), 'f']]))['shops'][0];
		$this->assertSame(64, mb_strlen($shop['name']));
		$this->assertSame(['a', 'f'], $shop['order']);
		// Nonsense in one field leaves it as it was
		$this->assertSame(['a', 'f'], $this->send($this->anna, self::shop('s', ['order' => 'x']))['shops'][0]['order']);

		$long = array_map(static fn (int $i): string => str_pad((string)$i, 36, 'x'), range(1, 300));
		$this->assertSame(array_slice($long, 0, 200), $this->send($this->anna, self::shop('s', ['order' => $long]))['shops'][0]['order']);
	}

	private static function change(string $type, string $id, array $fields): array {
		return ['type' => $type, 'id' => $id, 'fields' => $fields];
	}

	public function testPantry(): void {
		$first = $this->send(
			$this->anna,
			self::change('setting', 'pantry', ['value' => 'on']),
			self::change('place', 'cellar', ['name' => ' Keller ', 'position' => 2]),
			self::change('product', 'p', ['name' => 'Reis', 'categoryId' => 'pantry', 'placeId' => 'cellar']),
			self::change('barcode', '4062139009954', ['productId' => 'p']),
			self::change('stock', 's', ['productId' => 'p', 'placeId' => 'cellar', 'count' => 3, 'level' => 2]),
		);
		$this->assertSame([['id' => 'pantry', 'value' => 'on', 'deleted' => false]], $first['settings']);
		$this->assertSame([['id' => 'cellar', 'name' => 'Keller', 'position' => 2.0, 'deleted' => false]], $first['places']);
		$this->assertSame([['id' => 'p', 'name' => 'Reis', 'categoryId' => 'pantry', 'placeId' => 'cellar', 'minimum' => 1, 'deleted' => false]], $first['products']);
		$this->assertSame([['id' => '4062139009954', 'productId' => 'p', 'deleted' => false]], $first['barcodes']);
		$this->assertSame([['id' => 's', 'productId' => 'p', 'placeId' => 'cellar', 'count' => 3, 'level' => 2, 'deleted' => false]], $first['stock']);

		// The same request again does no harm, and only what has changed comes back
		$take = self::change('stock', 's', ['count' => 2]);
		$this->service->sync($this->anna, $first['household'], $first['revision'], [$take]);
		$second = $this->service->sync($this->anna, $first['household'], $first['revision'], [$take]);
		$this->assertSame(2, $second['stock'][0]['count']);
		$this->assertSame([], $second['products']);
		$this->assertSame([], $this->send($this->ben)['stock']);
	}

	public function testPantrySkipsNonsense(): void {
		$result = $this->send(
			$this->anna,
			self::change('stock', 'a', ['productId' => 'p', 'count' => 3]),
			self::change('barcode', 'b', []),
			self::change('setting', 'c', ['value' => 5]),
			self::change('product', 'd', ['minimum' => 2]),
			self::change('stock', 's', ['productId' => 'p', 'placeId' => 'k', 'count' => -1, 'level' => 3]),
			self::change('product', 'p', ['name' => 'Reis', 'minimum' => 0, 'placeId' => str_repeat('x', 37)]),
		);
		$this->assertSame([[], []], [$result['barcodes'], $result['settings']]);
		$this->assertSame([['id' => 's', 'productId' => 'p', 'placeId' => 'k', 'count' => 0, 'level' => 0, 'deleted' => false]], $result['stock']);
		$this->assertSame([['id' => 'p', 'name' => 'Reis', 'categoryId' => '', 'placeId' => '', 'minimum' => 1, 'deleted' => false]], $result['products']);
	}

	public function testDeletedAccountLeavesNothingBehind(): void {
		$user = Server::get(IUserManager::class)->createUser($this->anna, uniqid('Aa1!', true));
		$household = $this->send($this->anna, self::item('a', ['name' => 'Milch']), self::dish('d', ['day' => '2027-01-01', 'title' => 'Lasagne']), self::shop('s', ['name' => 'Drogerie']), self::change('product', 'p', ['name' => 'Reis']), self::change('stock', 's', ['productId' => 'p', 'placeId' => 'k']))['household'];
		$this->assertSame(1, $this->countRows('mahlzeit_stock', $household));
		$this->assertSame(1, $this->countRows('mahlzeit_dishes', $household));
		$this->assertSame(1, $this->countRows('mahlzeit_shops', $household));
		$user->delete();
		$this->assertNull(Server::get(HouseholdRepository::class)->findHousehold($this->anna));
		foreach (['mahlzeit_households', 'mahlzeit_members', 'mahlzeit_items', 'mahlzeit_categories', 'mahlzeit_dishes', 'mahlzeit_shops', 'mahlzeit_places', 'mahlzeit_products', 'mahlzeit_barcodes', 'mahlzeit_stock', 'mahlzeit_settings'] as $table) {
			$this->assertSame(0, $this->countRows($table, $household), $table);
		}
	}
}
