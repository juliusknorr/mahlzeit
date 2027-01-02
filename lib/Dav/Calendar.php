<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Dav;

use OCA\DAV\CalDAV\Integration\ExternalCalendar;
use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\IL10N;
use Sabre\CalDAV\CalendarQueryValidator;
use Sabre\CalDAV\Plugin;
use Sabre\CalDAV\Xml\Property\ScheduleCalendarTransp;
use Sabre\CalDAV\Xml\Property\SupportedCalendarComponentSet;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\PropPatch;
use Sabre\DAV\Sync\ISyncCollection;
use Sabre\DAVACL\ACLTrait;

/** The week plan as a calendar, read from the dishes on every request. Nothing can be written. */
class Calendar extends ExternalCalendar implements ISyncCollection {
	use ACLTrait;

	/** @var ?array<string, Event> by file name */
	private ?array $events = null;

	/** First day, and the first day after the last one. They change once a month, devices then fetch everything again. */
	private string $from;
	private string $to;

	public function __construct(
		private string $principal,
		string $uri,
		private HouseholdRepository $repository,
		private int $household,
		private int $revision,
		private IL10N $l,
		private string $link,
		\DateTimeImmutable $now,
		private string $version,
	) {
		parent::__construct(Application::APP_ID, $uri);
		$this->from = $now->modify('first day of -3 months')->format('Y-m-d');
		$this->to = $now->modify('first day of +13 months')->format('Y-m-d');
	}

	public function getOwner(): string {
		return $this->principal;
	}

	public function getACL(): array {
		return [
			['privilege' => '{DAV:}read', 'principal' => $this->principal, 'protected' => true],
			// To hide it or change its colour, the dav app keeps both per account
			['privilege' => '{DAV:}write-properties', 'principal' => $this->principal, 'protected' => true],
		];
	}

	/** @param array<array-key, string> $properties */
	public function getProperties($properties): array {
		return [
			'{DAV:}displayname' => 'Mahlzeit',
			'{http://apple.com/ns/ical/}calendar-color' => '#e9813b',
			'{' . Plugin::NS_CALENDARSERVER . '}getctag' => $this->getSyncToken(),
			'{' . Plugin::NS_CALDAV . '}supported-calendar-component-set' => new SupportedCalendarComponentSet(['VEVENT']),
			// Dinner does not make anybody busy
			'{' . Plugin::NS_CALDAV . '}schedule-calendar-transp' => new ScheduleCalendarTransp(ScheduleCalendarTransp::TRANSPARENT),
		];
	}

	public function propPatch(PropPatch $propPatch): void {
		// The dav app saves what is left over here
	}

	/** Starts with everything besides the dishes that the events depend on */
	public function getSyncToken(): string {
		return substr(md5(implode(' ', [$this->household, $this->from, $this->l->getLanguageCode(), $this->version])), 0, 8) . '-' . $this->revision;
	}

	/**
	 * @param ?string $syncToken
	 * @param int $syncLevel
	 * @param ?int $limit not used, there are not many dishes
	 */
	public function getChanges($syncToken, $syncLevel, $limit = null): ?array {
		$names = array_keys($this->getEvents());
		$changes = ['syncToken' => $this->getSyncToken(), 'added' => [], 'modified' => [], 'deleted' => []];
		if ($syncToken === null) {
			return ['added' => $names] + $changes;
		}
		$since = (int)substr($syncToken, 9);
		if ($since > $this->revision || $syncToken !== substr($this->getSyncToken(), 0, 9) . $since) {
			return null;
		}
		$changed = array_map(Event::fileName(...), $this->repository->findChangedDishes($this->household, $since));
		return [
			'modified' => array_values(array_intersect($changed, $names)),
			'deleted' => array_values(array_diff($changed, $names)),
		] + $changes;
	}

	public function getChildren(): array {
		return array_values($this->getEvents());
	}

	/** @param string $name */
	public function getChild($name): Event {
		return $this->getEvents()[$name] ?? throw new NotFound('Node not found');
	}

	/** @param string $name */
	public function childExists($name): bool {
		return isset($this->getEvents()[$name]);
	}

	/** @return list<string> */
	public function calendarQuery(array $filters): array {
		// Reading every event takes long, so skip most of them by their day. One more on both sides because of time zones.
		$from = $to = null;
		/** @var array{name: string, is-not-defined: bool, time-range: array{start?: ?\DateTimeInterface, end?: ?\DateTimeInterface}|false|null} $filter */
		foreach ($filters['comp-filters'] ?? [] as $filter) {
			if ($filter['name'] === 'VEVENT' && !$filter['is-not-defined'] && $filter['time-range']) {
				$from = ($filter['time-range']['start'] ?? null)?->modify('-2 days')->format('Y-m-d');
				$to = ($filter['time-range']['end'] ?? null)?->modify('+1 day')->format('Y-m-d');
			}
		}
		$validator = new CalendarQueryValidator();
		$names = [];
		foreach ($this->getEvents() as $name => $event) {
			if (($from === null || $event->day >= $from) && ($to === null || $event->day <= $to)
				&& $validator->validate($event->toCalendar(), $filters)) {
				$names[] = $name;
			}
		}
		return $names;
	}

	/**
	 * @param string $name
	 * @param resource|string|null $data
	 */
	public function createFile($name, $data = null): never {
		throw new Forbidden('The week plan can only be changed in Mahlzeit');
	}

	public function delete(): never {
		throw new Forbidden('The week plan can be hidden, but not deleted');
	}

	public function getLastModified(): ?int {
		return null;
	}

	/** @return array<string, Event> */
	private function getEvents(): array {
		if ($this->events === null) {
			$this->events = [];
			foreach ($this->repository->findPlannedDishes($this->household, $this->from, $this->to) as $dish) {
				$event = new Event($this->principal, $dish, $this->l, $this->link);
				$this->events[$event->getName()] = $event;
			}
		}
		return $this->events;
	}
}
