<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCA\Mahlzeit\Service\HouseholdService;
use OCA\Mahlzeit\Service\SyncService;
use OCP\IDBConnection;
use OCP\IUserManager;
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
		$this->assertCount(8, $first['categories']);
		$this->assertContains('produce', array_column($first['categories'], 'id'));
		$this->assertSame($first['household'], $this->send($this->anna)['household']);
	}

	public function testSavesAnItem(): void {
		$result = $this->send($this->anna, self::item('a', ['name' => ' Milch ', 'amount' => '2 l', 'categoryId' => 'dairy', 'done' => false, 'createdAt' => 1798836665203]));
		$this->assertSame([[
			'id' => 'a', 'name' => 'Milch', 'amount' => '2 l', 'categoryId' => 'dairy', 'done' => false, 'createdAt' => 1798836665203, 'deleted' => false,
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
			['type' => 'category', 'id' => 'pets', 'fields' => ['name' => 'Haustier']],
		]);
		$this->assertNotSame($anna['household'], $result['household']);
		$this->assertTrue($result['reset']);
		$this->assertEqualsCanonicalizing(['Brot', 'Milch'], array_column($result['items'], 'name'));
		$this->assertNotContains('pets', array_column($result['categories'], 'id'));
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
			'name is an array' => [self::item('a', ['name' => ['x']])],
		];
	}

	#[DataProvider('nonsense')]
	public function testSkipsNonsenseAndSavesTheRest(mixed $change): void {
		$result = $this->service->sync($this->anna, null, 0, [$change, self::item('good', ['name' => 'Milch'])]);
		$this->assertSame(['good'], array_column($result['items'], 'id'));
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

	public function testDeletedAccountLeavesNothingBehind(): void {
		$user = Server::get(IUserManager::class)->createUser($this->anna, uniqid('Aa1!', true));
		$household = $this->send($this->anna, self::item('a', ['name' => 'Milch']))['household'];
		$user->delete();
		$this->assertNull(Server::get(HouseholdRepository::class)->findHousehold($this->anna));
		foreach (['mahlzeit_households', 'mahlzeit_members', 'mahlzeit_items', 'mahlzeit_categories'] as $table) {
			$this->assertSame(0, $this->countRows($table, $household), $table);
		}
	}
}
