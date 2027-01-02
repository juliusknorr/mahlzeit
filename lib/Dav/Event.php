<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Dav;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\IL10N;
use Sabre\CalDAV\ICalendarObject;
use Sabre\DAV\File;
use Sabre\DAVACL\ACLTrait;
use Sabre\DAVACL\IACL;
use Sabre\VObject\Component\VCalendar;

/**
 * A dish as an event for the whole day. The parent class refuses to write, move and delete.
 *
 * @psalm-import-type PlannedDish from HouseholdRepository
 */
class Event extends File implements ICalendarObject, IACL {
	use ACLTrait;

	public readonly string $day;

	/** @param PlannedDish $dish */
	public function __construct(
		private string $principal,
		private array $dish,
		private IL10N $l,
		private string $link,
	) {
		$this->day = $dish['day'];
	}

	public static function fileName(string $dishId): string {
		return $dishId . '.ics';
	}

	public function getName(): string {
		return self::fileName($this->dish['id']);
	}

	public function getOwner(): string {
		return $this->principal;
	}

	public function getACL(): array {
		return [['privilege' => '{DAV:}read', 'principal' => $this->principal, 'protected' => true]];
	}

	public function toCalendar(): VCalendar {
		['title' => $title, 'ingredients' => $ingredients, 'url' => $url, 'original' => $original] = $this->dish;
		$day = str_replace('-', '', $this->day);
		$calendar = new VCalendar(['PRODID' => '-//Mahlzeit//Nextcloud//EN']);
		$event = $calendar->add('VEVENT', [
			'UID' => $this->dish['id'],
			// Has to stay the same as long as the dish does, devices would fetch it again every time
			'DTSTAMP' => $day . 'T000000Z',
			'SUMMARY' => $this->clean($original === null ? $title : $this->l->t('Leftovers: %s', [$original])),
			'DESCRIPTION' => $this->clean(implode("\n\n", array_filter([$ingredients, $url, $this->link]))),
			'URL' => $this->link,
			'TRANSP' => 'TRANSPARENT',
		]);
		// Days without a time, so no time zone can move them
		$event->add('DTSTART', $day, ['VALUE' => 'DATE']);
		$event->add('DTEND', (new \DateTimeImmutable($day, new \DateTimeZone('UTC')))->modify('+1 day')->format('Ymd'), ['VALUE' => 'DATE']);
		return $calendar;
	}

	public function get(): string {
		return $this->toCalendar()->serialize();
	}

	public function getETag(): string {
		return '"' . md5($this->get()) . '"';
	}

	public function getSize(): int {
		return strlen($this->get());
	}

	public function getContentType(): string {
		return 'text/calendar; charset=utf-8';
	}

	/** One control character would make the whole answer invalid XML */
	private function clean(string $text): string {
		return (string)preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $text);
	}
}
