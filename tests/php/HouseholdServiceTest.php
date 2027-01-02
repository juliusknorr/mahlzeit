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
use OCP\IConfig;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Notification\IManager;
use OCP\Server;
use PHPUnit\Framework\TestCase;

class HouseholdServiceTest extends TestCase {
	private HouseholdService $service;
	private SyncService $sync;
	/** @var array<string, IUser> */
	private array $users = [];

	protected function setUp(): void {
		$this->service = Server::get(HouseholdService::class);
		$this->sync = Server::get(SyncService::class);
		foreach (['anna', 'ben', 'cleo'] as $name) {
			$user = Server::get(IUserManager::class)->createUser(uniqid("mahlzeit-$name-"), uniqid('Aa1!', true));
			$this->assertInstanceOf(IUser::class, $user);
			$this->users[$name] = $user;
		}
	}

	protected function tearDown(): void {
		Server::get(IUserSession::class)->setUser(null);
		Server::get(IConfig::class)->deleteAppValue('core', 'shareapi_restrict_user_enumeration_full_match');
		Server::get(IConfig::class)->deleteAppValue('core', 'shareapi_allow_share_dialog_user_enumeration');
		foreach ($this->users as $user) {
			$user->delete();
		}
	}

	private function id(string $name): string {
		return $this->users[$name]->getUID();
	}

	private function invite(string $from, string $to): bool {
		Server::get(IUserSession::class)->setUser($this->users[$from]);
		return $this->service->invite($this->id($from), $this->id($to));
	}

	private function join(string $from, string $to): void {
		$this->assertTrue($this->invite($from, $to));
		$this->assertTrue($this->service->accept($this->id($to), $this->service->get($this->id($to))['invitations'][0]['id']));
	}

	private function send(string $name, array ...$changes): array {
		return $this->sync->sync($this->id($name), null, 0, $changes);
	}

	private static function item(string $id, array $fields): array {
		return ['type' => 'item', 'id' => $id, 'fields' => $fields];
	}

	/** @return list<string> */
	private function open(string $name): array {
		return array_column(array_filter($this->send($name)['items'], static fn (array $item): bool => !$item['deleted']), 'name');
	}

	private function countNotifications(string $name): int {
		$manager = Server::get(IManager::class);
		return $manager->getCount($manager->createNotification()->setApp('mahlzeit')->setUser($this->id($name)));
	}

	public function testNothingIsSharedBeforeAccepting(): void {
		$this->send('anna', self::item('a', ['name' => 'Milch']));
		$this->assertTrue($this->invite('anna', 'ben'));

		$this->assertSame([$this->id('ben')], array_column($this->service->get($this->id('anna'))['invited'], 'id'));
		$this->assertSame($this->id('anna'), $this->service->get($this->id('ben'))['invitations'][0]['from']['id']);
		$this->assertSame(1, $this->countNotifications('ben'));
		$this->assertSame([], $this->open('ben'));
	}

	public function testBothSeeTheSameAfterAccepting(): void {
		$this->send('anna', self::item('a', ['name' => 'Milch']));
		$this->join('anna', 'ben');
		$this->send('ben', self::item('b', ['name' => 'Brot']));

		$this->assertEqualsCanonicalizing(['Milch', 'Brot'], $this->open('anna'));
		$this->assertEqualsCanonicalizing(['Milch', 'Brot'], $this->open('ben'));
		$household = $this->service->get($this->id('anna'));
		$this->assertEqualsCanonicalizing([$this->id('anna'), $this->id('ben')], array_column($household['members'], 'id'));
		$this->assertSame([], $household['invited']);
		$this->assertSame(0, $this->countNotifications('ben'));
	}

	public function testOpenItemsComeAlong(): void {
		$this->send('ben',
			['type' => 'category', 'id' => 'pets-ben', 'fields' => ['name' => 'Haustier', 'position' => 9]],
			['type' => 'category', 'id' => 'car', 'fields' => ['name' => 'Auto', 'position' => 10]],
			self::item('open', ['name' => 'Brot', 'amount' => '2', 'categoryId' => 'bread']),
			self::item('pets', ['name' => 'Futter', 'categoryId' => 'pets-ben']),
			self::item('car', ['name' => 'Wischwasser', 'categoryId' => 'car']),
			self::item('done', ['name' => 'Butter', 'done' => true]),
			self::item('gone', ['name' => 'Salz', 'deleted' => true]),
		);
		$since = $this->send('anna', ['type' => 'category', 'id' => 'pets-anna', 'fields' => ['name' => 'haustier', 'position' => 9]]);
		$old = (int)$this->send('ben')['household'];
		$this->join('anna', 'ben');

		// Anna's phone gets them like any other change
		$items = array_column($this->sync->sync($this->id('anna'), $since['household'], $since['revision'], [])['items'], null, 'id');
		$this->assertEqualsCanonicalizing(['open', 'pets', 'car'], array_keys($items));
		$this->assertSame(['2', 'bread'], [$items['open']['amount'], $items['open']['categoryId']]);
		$this->assertSame('pets-anna', $items['pets']['categoryId'], 'same name, other id');
		$this->assertSame('', $items['car']['categoryId'], 'unknown category');
		$this->assertSame([], Server::get(HouseholdRepository::class)->findMembers($old));
		$this->assertSame(0, Server::get(HouseholdRepository::class)->getRevision($old), 'old household is gone');
	}

	public function testChangesWaitingOnAPhoneStillArriveAfterJoining(): void {
		$before = $this->send('ben', self::item('b', ['name' => 'Brot']));
		$this->join('anna', 'ben');
		// Ben's second phone was offline all the time
		$result = $this->sync->sync($this->id('ben'), $before['household'], $before['revision'], [
			self::item('b', ['amount' => '3']),
			self::item('c', ['name' => 'Käse']),
		]);
		$items = array_column($result['items'], 'amount', 'name');
		$this->assertSame('3', $items['Brot']);
		$this->assertArrayHasKey('Käse', $items);
	}

	public function testCollectionsAreJoinedWithoutDoubles(): void {
		$collected = static fn (string $id, string $title, array $fields = []): array => ['type' => 'dish', 'id' => $id, 'fields' => ['day' => '', 'title' => $title] + $fields];
		$this->send('anna', $collected('a', 'Lasagne', ['ingredients' => 'Anna']), $collected('p', 'Pizza', ['deleted' => true]));
		$this->send('ben', $collected('b', 'lasagne', ['ingredients' => 'Ben']), $collected('q', 'Pizza'), $collected('s', 'Suppe'));
		$this->join('anna', 'ben');
		$dishes = array_filter($this->send('anna')['dishes'], static fn (array $dish): bool => !$dish['deleted']);
		$this->assertEqualsCanonicalizing(['a' => 'Lasagne', 'q' => 'Pizza', 's' => 'Suppe'], array_column($dishes, 'title', 'id'));
	}

	public function testWeekPlanComesAlong(): void {
		$dish = static fn (string $id, array $fields): array => ['type' => 'dish', 'id' => $id, 'fields' => $fields];
		$before = $this->send('ben',
			$dish('d', ['day' => '2027-01-01', 'position' => 2, 'title' => 'Lasagne', 'ingredients' => 'Hack', 'servings' => 4, 'scaling' => '[["Hack","Hack",2]]', 'url' => 'https://example.com/']),
			$dish('l', ['day' => '2027-01-02', 'leftoversOf' => 'd']),
			$dish('gone', ['day' => '2027-01-02', 'title' => 'Suppe', 'deleted' => true]),
			self::item('i', ['name' => 'Hack', 'dishId' => 'd']),
		);
		$this->join('anna', 'ben');
		$result = $this->send('anna');
		$dishes = array_column($result['dishes'], null, 'id');
		$this->assertEqualsCanonicalizing(['d', 'l'], array_keys($dishes));
		$this->assertSame(['Lasagne', 'Hack', 4, '[["Hack","Hack",2]]', 'https://example.com/', 2.0], [$dishes['d']['title'], $dishes['d']['ingredients'], $dishes['d']['servings'], $dishes['d']['scaling'], $dishes['d']['url'], $dishes['d']['position']]);
		$this->assertSame('d', $dishes['l']['leftoversOf']);
		$this->assertSame('d', $result['items'][0]['dishId']);

		// Ben's second phone was offline all the time
		$late = $this->sync->sync($this->id('ben'), $before['household'], $before['revision'], [$dish('d', ['day' => '2027-01-05'])]);
		$this->assertSame('2027-01-05', array_column($late['dishes'], 'day', 'id')['d']);
	}

	public function testShopsOfTheJoinedHouseholdCount(): void {
		$shop = static fn (string $id, string $name): array => ['type' => 'shop', 'id' => $id, 'fields' => ['name' => $name, 'order' => ['household']]];
		$this->send('anna', $shop('a', 'Drogerie'));
		$before = $this->send('ben', $shop('b', 'Markt'));
		$this->join('anna', 'ben');
		// Ben's second phone was offline all the time
		$result = $this->sync->sync($this->id('ben'), $before['household'], $before['revision'], [$shop('b', 'Wochenmarkt')]);
		$this->assertSame(['Drogerie'], array_column($result['shops'], 'name'));
	}

	public function testPantriesBecomeOne(): void {
		$change = static fn (string $type, string $id, array $fields): array => ['type' => $type, 'id' => $id, 'fields' => $fields];
		$stock = static fn (string $id, string $product, string $place, int $count): array => $change('stock', $id, ['productId' => $product, 'placeId' => $place, 'count' => $count, 'level' => 2]);
		$this->send(
			'anna',
			$change('place', 'kitchen', ['name' => 'Küche']),
			$change('place', 'shelf', ['name' => 'Regal']),
			$change('product', 'rice', ['name' => 'Reis']),
			$stock('s1', 'rice', 'shelf', 2),
		);
		$this->send(
			'ben',
			$change('setting', 'pantry', ['value' => 'on']),
			$change('place', 'kitchen', ['name' => 'Kitchen']),
			$change('place', 'other', ['name' => 'regal']),
			$change('place', 'third', ['name' => 'REGAL']),
			$change('place', 'garage', ['name' => 'Garage']),
			$change('place', 'garage', ['deleted' => true]),
			$change('place', 'attic', ['name' => 'Dachboden']),
			$change('place', 'attic', ['deleted' => true]),
			$change('setting', 'stock', ['value' => 'level']),
			$change('product', 'reis', ['name' => 'REIS']),
			$change('product', 'milk', ['name' => 'Milch', 'categoryId' => 'dairy', 'placeId' => 'other']),
			$change('product', 'gone', ['name' => 'Alt']),
			$change('product', 'gone', ['deleted' => true]),
			$change('barcode', '40099996', ['productId' => 'reis']),
			$change('barcode', '4062139009954', ['productId' => 'gone']),
			$change('product', 'removed', ['name' => 'Reis']),
			$change('product', 'removed', ['deleted' => true]),
			$stock('s2', 'reis', 'other', 3),
			$stock('s6', 'reis', 'third', 4),
			$stock('s7', 'removed', 'other', 9),
			$stock('s3', 'milk', 'kitchen', 1),
			$stock('s4', 'milk', 'garage', 4),
			$stock('s5', 'gone', 'garage', 4),
		);
		$this->join('anna', 'ben');

		$result = $this->send('anna');
		$this->assertSame([false, false, false], array_column($result['places'], 'deleted'));
		$names = array_column($result['places'], 'name', 'id');
		ksort($names);
		$this->assertSame(['garage' => 'Garage', 'kitchen' => 'Küche', 'shelf' => 'Regal'], $names);
		$products = array_column($result['products'], null, 'id');
		$this->assertEqualsCanonicalizing(['rice', 'milk'], array_keys($products));
		$this->assertSame(['dairy', 'shelf'], [$products['milk']['categoryId'], $products['milk']['placeId']]);
		$this->assertSame([['id' => '40099996', 'productId' => 'rice', 'deleted' => false]], $result['barcodes']);
		$counts = [];
		foreach ($result['stock'] as $row) {
			$counts[$row['productId'] . ' ' . $row['placeId']] = $row['count'];
		}
		ksort($counts);
		$this->assertSame(['milk garage' => 4, 'milk kitchen' => 1, 'rice shelf' => 9], $counts);
		$this->assertSame(['pantry' => 'on', 'stock' => 'level'], array_column($result['settings'], 'value', 'id'));
	}

	public function testThoseWhoHadAPantryKeepTheirSettings(): void {
		$setting = static fn (string $id, string $value): array => ['type' => 'setting', 'id' => $id, 'fields' => ['value' => $value]];
		$this->send('anna', $setting('pantry', 'on'));
		$this->send('ben', $setting('pantry', 'on'), $setting('stock', 'level'));
		$this->join('anna', 'ben');
		$this->assertSame(['pantry' => 'on'], array_column($this->send('anna')['settings'], 'value', 'id'));
	}

	public function testOnlyTheInvitedAccountCanAccept(): void {
		$this->invite('anna', 'ben');
		$id = $this->service->get($this->id('ben'))['invitations'][0]['id'];
		$this->assertFalse($this->service->accept($this->id('cleo'), $id));
		$this->service->decline($this->id('cleo'), $id);
		$this->assertTrue($this->service->accept($this->id('ben'), $id));
		$this->assertFalse($this->service->accept($this->id('ben'), $id), 'works only once');
	}

	public function testRevokeAndDecline(): void {
		$this->invite('anna', 'ben');
		$id = $this->service->get($this->id('ben'))['invitations'][0]['id'];
		$this->service->revoke($this->id('cleo'), $this->id('ben'));
		$this->assertCount(1, $this->service->get($this->id('ben'))['invitations'], 'others cannot take it back');
		$this->service->revoke($this->id('anna'), $this->id('ben'));
		$this->assertSame([], $this->service->get($this->id('ben'))['invitations']);
		$this->assertFalse($this->service->accept($this->id('ben'), $id));
		$this->assertSame(0, $this->countNotifications('ben'));

		$this->invite('anna', 'ben');
		$this->service->decline($this->id('ben'), $this->service->get($this->id('ben'))['invitations'][0]['id']);
		$this->assertSame([], $this->service->get($this->id('anna'))['invited']);
		$this->assertSame(0, $this->countNotifications('ben'));
	}

	public function testInvitingTwiceSendsOneNotification(): void {
		$this->assertTrue($this->invite('anna', 'ben'));
		$this->assertTrue($this->invite('anna', 'ben'));
		$this->assertSame(1, $this->countNotifications('ben'));
		$this->assertCount(1, $this->service->get($this->id('anna'))['invited']);
	}

	public function testFollowsTheSharingSettings(): void {
		Server::get(IUserSession::class)->setUser($this->users['anna']);
		$this->assertFalse($this->service->invite($this->id('anna'), 'nobody-' . uniqid()));
		$this->assertFalse($this->service->invite($this->id('anna'), $this->id('anna')));

		Server::get(IConfig::class)->setAppValue('core', 'shareapi_allow_share_dialog_user_enumeration', 'no');
		Server::get(IConfig::class)->setAppValue('core', 'shareapi_restrict_user_enumeration_full_match', 'no');
		$this->assertFalse($this->invite('anna', 'ben'));
	}

	public function testLeaving(): void {
		$this->send('anna', self::item('a', ['name' => 'Milch']));
		$this->join('anna', 'ben');
		$this->service->leave($this->id('ben'));

		$this->assertSame([], $this->open('ben'));
		$this->assertSame(['Milch'], $this->open('anna'));
		$this->assertCount(1, $this->service->get($this->id('anna'))['members']);

		$household = $this->send('anna')['household'];
		$this->service->leave($this->id('anna'));
		$this->assertSame($household, $this->send('anna')['household'], 'alone there is nothing to leave');
	}

	public function testItemsStayWithThoseWhoStay(): void {
		$this->send('anna', self::item('a', ['name' => 'Milch']));
		$this->join('anna', 'ben');
		$this->join('cleo', 'ben');
		$this->assertSame([], $this->open('cleo'));
		$this->assertSame(['Milch'], $this->open('anna'));
	}

	public function testDeletedAccountLeavesTheHousehold(): void {
		$this->send('anna', self::item('a', ['name' => 'Milch']));
		$this->join('anna', 'ben');
		$this->invite('anna', 'cleo');
		$this->users['anna']->delete();
		$this->assertSame(['Milch'], $this->open('ben'));
		$this->assertSame([], $this->service->get($this->id('cleo'))['invitations']);
	}
}
