<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\DAV\AppInfo\PluginManager;
use OCA\Mahlzeit\Dav\Calendar;
use OCA\Mahlzeit\Dav\CalendarPlugin;
use OCA\Mahlzeit\Db\HouseholdRepository;
use OCA\Mahlzeit\Service\HouseholdService;
use OCA\Mahlzeit\Service\SyncService;
use OCP\App\IAppManager;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IConfig;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserManager;
use OCP\L10N\IFactory;
use OCP\Server;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\Exception\MethodNotAllowed;
use Sabre\VObject\Reader;

class CalendarTest extends TestCase {
	private HouseholdRepository $repository;
	private SyncService $service;
	private IUser $anna;
	private IUser $ben;

	protected function setUp(): void {
		$this->repository = Server::get(HouseholdRepository::class);
		$this->service = Server::get(SyncService::class);
		$this->anna = $this->createAccount('anna');
		$this->ben = $this->createAccount('ben');
		Server::get(IConfig::class)->setUserValue($this->anna->getUID(), 'core', 'lang', 'de');
	}

	protected function tearDown(): void {
		foreach ([$this->anna, $this->ben] as $user) {
			Server::get(HouseholdService::class)->removeUser($user->getUID());
			Server::get(IConfig::class)->deleteAllUserValues($user->getUID());
		}
	}

	private function createAccount(string $name): IUser {
		$user = $this->createStub(IUser::class);
		$user->method('getUID')->willReturn(uniqid("mahlzeit-$name-"));
		return $user;
	}

	private function plugin(string $now = '2027-01-15T12:00:00Z', ?HouseholdRepository $repository = null, ?LoggerInterface $logger = null, ?IAppManager $apps = null): CalendarPlugin {
		$time = $this->createStub(ITimeFactory::class);
		$time->method('now')->willReturn(new \DateTimeImmutable($now));
		$users = $this->createStub(IUserManager::class);
		$users->method('get')->willReturnMap([[$this->anna->getUID(), $this->anna], [$this->ben->getUID(), $this->ben]]);
		return new CalendarPlugin(
			$repository ?? $this->repository,
			$users,
			$apps ?? Server::get(IAppManager::class),
			Server::get(IFactory::class),
			Server::get(IURLGenerator::class),
			$time,
			$logger ?? Server::get(LoggerInterface::class),
		);
	}

	private function calendar(IUser $user, string $now = '2027-01-15T12:00:00Z'): ?Calendar {
		$calendars = $this->plugin($now)->fetchAllForCalendarHome('principals/users/' . $user->getUID());
		$this->assertLessThanOrEqual(1, count($calendars));
		return $calendars[0] ?? null;
	}

	/** @param array<string, array<string, mixed>> $dishes id => fields */
	private function plan(IUser $user, array $dishes): void {
		$changes = [];
		foreach ($dishes as $id => $fields) {
			$changes[] = ['type' => 'dish', 'id' => $id, 'fields' => $fields];
		}
		$this->service->sync($user->getUID(), null, 0, $changes);
	}

	/** @return array<string, string> file name => title */
	private static function titles(?Calendar $calendar): array {
		$titles = [];
		foreach ($calendar?->getChildren() ?? [] as $event) {
			$titles[$event->getName()] = (string)Reader::read($event->get())->VEVENT->SUMMARY;
		}
		ksort($titles);
		return $titles;
	}

	public function testTheDavAppFindsIt(): void {
		$plugins = (new PluginManager(\OC::$server, Server::get(IAppManager::class)))->getCalendarPlugins();
		$this->assertCount(1, array_filter($plugins, static fn (object $plugin): bool => $plugin instanceof CalendarPlugin));
	}

	public function testNoCalendarWithoutAPlan(): void {
		$this->assertNull($this->calendar($this->anna));
		$this->assertNull($this->repository->findHousehold($this->anna->getUID()));

		// Only uses the shopping list
		$this->service->sync($this->anna->getUID(), null, 0, [['type' => 'item', 'id' => 'a', 'fields' => ['name' => 'Milch']]]);
		$this->assertNull($this->calendar($this->anna));

		foreach (['principals/calendar-rooms/a', 'principals/users/mahlzeit-nobody'] as $principal) {
			$this->assertSame([], $this->plugin()->fetchAllForCalendarHome($principal));
		}
	}

	public function testADishIsAnEventForTheWholeDay(): void {
		$this->plan($this->anna, ['a' => ['day' => '2027-01-31', 'title' => "Lasa\x0Bgne", 'ingredients' => "500 g Nudeln, breit\n1 Ei", 'url' => 'https://example.org/lasagne']]);
		$event = $this->calendar($this->anna)?->getChild('a.ics');
		$this->assertNotNull($event);
		$vevent = Reader::read($event->get())->VEVENT;
		$link = Server::get(IURLGenerator::class)->linkToRouteAbsolute('mahlzeit.page.index');
		$this->assertSame('Lasagne', (string)$vevent->SUMMARY);
		$this->assertSame("500 g Nudeln, breit\n1 Ei\n\nhttps://example.org/lasagne\n\n$link", (string)$vevent->DESCRIPTION);
		$this->assertSame($link, (string)$vevent->URL);
		$this->assertSame('TRANSPARENT', (string)$vevent->TRANSP);
		$this->assertSame([], $vevent->parent->validate());
		$this->assertSame($event->getETag(), $this->calendar($this->anna)?->getChild('a.ics')->getETag());
	}

	#[DataProvider('days')]
	public function testDaysDoNotMove(string $day, string $next): void {
		$this->plan($this->anna, ['a' => ['day' => $day, 'title' => 'Pizza']]);
		$zone = date_default_timezone_get();
		try {
			foreach (['Europe/Berlin', 'America/New_York', 'Pacific/Auckland'] as $server) {
				date_default_timezone_set($server);
				$ics = $this->calendar($this->anna)?->getChild('a.ics')->get() ?? '';
				$this->assertStringContainsString("DTSTART;VALUE=DATE:$day", preg_replace('/(DATE:\d{4})(\d\d)/', '$1-$2-', $ics) ?? '');
				$this->assertStringContainsString("DTEND;VALUE=DATE:$next", preg_replace('/(DATE:\d{4})(\d\d)/', '$1-$2-', $ics) ?? '');
			}
		} finally {
			date_default_timezone_set($zone);
		}
	}

	public static function days(): array {
		return [
			'summer time starts' => ['2027-03-28', '2027-03-29'],
			'summer time ends' => ['2027-10-31', '2027-11-01'],
			'end of the year' => ['2026-12-31', '2027-01-01'],
		];
	}

	public function testLeftoversInTheLanguageOfTheAccount(): void {
		$this->plan($this->anna, [
			'a' => ['day' => '2027-01-31', 'title' => 'Lasagne'],
			'b' => ['day' => '2027-02-01', 'leftoversOf' => 'a'],
		]);
		$this->repository->addMember($this->ben->getUID(), $this->service->getHousehold($this->anna->getUID()));
		$this->assertSame(['a.ics' => 'Lasagne', 'b.ics' => 'Reste: Lasagne'], self::titles($this->calendar($this->anna)));
		$this->assertSame(['a.ics' => 'Lasagne', 'b.ics' => 'Leftovers: Lasagne'], self::titles($this->calendar($this->ben)));

		$this->plan($this->ben, ['a' => ['deleted' => true]]);
		$this->assertSame([], self::titles($this->calendar($this->anna)));
	}

	public function testOnlyTheOwnHousehold(): void {
		$this->plan($this->anna, ['a' => ['day' => '2027-01-31', 'title' => 'Lasagne']]);
		$this->plan($this->ben, ['b' => ['day' => '2027-01-31', 'title' => 'Pizza']]);
		$this->assertSame(['a.ics' => 'Lasagne'], self::titles($this->calendar($this->anna)));
		$this->assertSame(['b.ics' => 'Pizza'], self::titles($this->calendar($this->ben)));
		$this->assertFalse($this->calendar($this->ben)?->childExists('a.ics'));
		foreach ([$this->calendar($this->anna), $this->calendar($this->anna)?->getChild('a.ics')] as $node) {
			$this->assertSame(['principals/users/' . $this->anna->getUID()], array_values(array_unique(array_column($node?->getACL() ?? [], 'principal'))));
		}

		Server::get(HouseholdService::class)->removeUser($this->anna->getUID());
		$this->assertNull($this->calendar($this->anna));
	}

	public function testNoCalendarIfTheAppIsNotForThisAccount(): void {
		$this->plan($this->anna, ['a' => ['day' => '2027-01-31', 'title' => 'Lasagne']]);
		$apps = $this->createStub(IAppManager::class);
		$apps->method('isEnabledForUser')->willReturn(false);
		$this->assertSame([], $this->plugin(apps: $apps)->fetchAllForCalendarHome('principals/users/' . $this->anna->getUID()));
	}

	public function testSendsOnlyTheDaysAroundNow(): void {
		$this->plan($this->anna, [
			'a' => ['day' => '2026-09-30', 'title' => 'Zu alt'],
			'b' => ['day' => '2026-10-01', 'title' => 'Erster Tag'],
			'c' => ['day' => '2028-01-31', 'title' => 'Letzter Tag'],
			'd' => ['day' => '2028-02-01', 'title' => 'Zu weit'],
		]);
		$this->assertSame(['b.ics' => 'Erster Tag', 'c.ics' => 'Letzter Tag'], self::titles($this->calendar($this->anna)));
		// 31 March minus one month is not in February
		$this->assertSame(['c.ics', 'd.ics'], array_keys(self::titles($this->calendar($this->anna, '2027-03-31T12:00:00Z'))));
	}

	public function testTellsWhatHasChanged(): void {
		$changes = fn (?string $token): ?array => $this->calendar($this->anna)?->getChanges($token, 1);
		$this->plan($this->anna, [
			'a' => ['day' => '2027-01-31', 'title' => 'Lasagne'],
			'b' => ['day' => '2027-02-01', 'leftoversOf' => 'a'],
			'c' => ['day' => '2027-02-02', 'title' => 'Pizza'],
		]);
		$first = $changes(null);
		$this->assertEqualsCanonicalizing(['a.ics', 'b.ics', 'c.ics'], $first['added'] ?? null);
		$token = $first['syncToken'];
		$ctag = $this->calendar($this->anna)?->getProperties([])['{http://calendarserver.org/ns/}getctag'];
		$this->assertSame($token, $ctag);

		// The shopping list does not matter
		$this->service->sync($this->anna->getUID(), null, 0, [['type' => 'item', 'id' => 'a', 'fields' => ['name' => 'Milch']]]);
		$this->assertEquals(['added' => [], 'modified' => [], 'deleted' => []], array_diff_key($changes($token) ?? [], ['syncToken' => '']));
		$this->assertSame($token, $changes($token)['syncToken'] ?? null);

		// A new title also changes the leftovers
		$this->plan($this->anna, ['a' => ['title' => 'Gemüselasagne'], 'c' => ['deleted' => true], 'd' => ['day' => '2027-02-03', 'title' => 'Suppe']]);
		$second = $changes($token);
		$this->assertEqualsCanonicalizing(['a.ics', 'b.ics', 'd.ics'], $second['modified'] ?? null);
		$this->assertSame(['c.ics'], $second['deleted']);
		$this->assertNotSame($token, $second['syncToken']);

		// Moved out of the days we send
		$this->plan($this->anna, ['d' => ['day' => '2030-01-01']]);
		$this->assertSame(['d.ics'], $changes($second['syncToken'])['deleted'] ?? null);
	}

	public function testAnUnknownTokenStartsAgain(): void {
		$this->plan($this->anna, ['a' => ['day' => '2027-01-31', 'title' => 'Lasagne']]);
		$calendar = $this->calendar($this->anna);
		$this->assertNotNull($calendar);
		$token = $calendar->getSyncToken();
		foreach (['', '1', 'aaaaaaaa-1', substr($token, 0, 9), $token . 'x', $token . '0'] as $unknown) {
			$this->assertNull($calendar->getChanges($unknown, 1), $unknown);
		}
		$this->assertNotNull($this->calendar($this->anna, '2027-01-31T23:59:59Z')?->getChanges($token, 1));
		$this->assertNull($this->calendar($this->anna, '2027-02-01T00:00:00Z')?->getChanges($token, 1), 'other days');
		Server::get(IConfig::class)->setUserValue($this->anna->getUID(), 'core', 'lang', 'en');
		$this->assertNull($this->calendar($this->anna)?->getChanges($token, 1), 'other language');
	}

	public function testQuery(): void {
		$this->plan($this->anna, [
			'a' => ['day' => '2027-01-30', 'title' => 'Lasagne'],
			'b' => ['day' => '2027-01-31', 'title' => 'Pizza'],
			'c' => ['day' => '2027-02-01', 'title' => 'Suppe'],
		]);
		$query = function (?string $start, ?string $end, string $component = 'VEVENT', bool $notDefined = false): array {
			$range = array_map(static fn (string $time): \DateTimeImmutable => new \DateTimeImmutable($time), array_filter(['start' => $start, 'end' => $end]));
			$filter = ['name' => $component, 'is-not-defined' => $notDefined, 'comp-filters' => [], 'prop-filters' => [], 'time-range' => $range ?: false];
			$names = $this->calendar($this->anna)?->calendarQuery(['name' => 'VCALENDAR', 'is-not-defined' => false, 'comp-filters' => [$filter], 'prop-filters' => [], 'time-range' => false]) ?? [];
			sort($names);
			return $names;
		};
		$this->assertSame(['b.ics'], $query('2027-01-31T00:00:00Z', '2027-02-01T00:00:00Z'));
		$this->assertSame(['a.ics', 'b.ics'], $query('2027-01-30T23:00:00Z', '2027-01-31T23:00:00Z'));
		$this->assertSame(['b.ics', 'c.ics'], $query('2027-01-31T12:00:00Z', null));
		$this->assertSame(['a.ics', 'b.ics', 'c.ics'], $query(null, null));
		$this->assertSame([], $query(null, null, 'VTODO'));
		$this->assertSame(['a.ics', 'b.ics', 'c.ics'], $query(null, null, 'VTODO', true));
	}

	public function testNothingCanBeWritten(): void {
		$this->plan($this->anna, ['a' => ['day' => '2027-01-31', 'title' => 'Lasagne']]);
		$calendar = $this->calendar($this->anna);
		$event = $calendar?->getChild('a.ics');
		$this->assertNotNull($calendar);
		$this->assertNotNull($event);
		foreach ([
			fn () => $calendar->createFile('b.ics', ''),
			fn () => $calendar->createDirectory('b'),
			fn () => $calendar->setName('b'),
			fn () => $calendar->delete(),
			fn () => $calendar->setACL([]),
			fn () => $event->put(''),
			fn () => $event->setName('b.ics'),
			fn () => $event->delete(),
			fn () => $event->setACL([]),
		] as $index => $write) {
			try {
				$write();
				$this->fail("Write $index was not refused");
			} catch (Forbidden|MethodNotAllowed) {
			}
		}
		$this->assertSame(['a.ics' => 'Lasagne'], self::titles($this->calendar($this->anna)));
	}

	public function testAnErrorDoesNotBreakTheOtherCalendars(): void {
		$repository = $this->createStub(HouseholdRepository::class);
		$repository->method('findHousehold')->willThrowException(new \RuntimeException('Database is gone'));
		$logger = $this->createMock(LoggerInterface::class);
		$logger->expects($this->once())->method('error')
			->with($this->anything(), $this->callback(fn (array $context): bool => !str_contains(json_encode($context) ?: '', $this->anna->getUID())));
		$plugin = $this->plugin(repository: $repository, logger: $logger);
		$principal = 'principals/users/' . $this->anna->getUID();
		$this->assertSame([], $plugin->fetchAllForCalendarHome($principal));

		// "Not found" would make devices remove the calendar
		$this->expectException(\RuntimeException::class);
		$plugin->hasCalendarInCalendarHome($principal, 'week-plan');
	}
}
