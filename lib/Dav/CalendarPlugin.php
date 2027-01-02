<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Dav;

use OCA\DAV\CalDAV\Integration\ExternalCalendar;
use OCA\DAV\CalDAV\Integration\ICalendarProvider;
use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\App\IAppManager;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\L10N\IFactory;
use Psr\Log\LoggerInterface;

/**
 * Adds the week plan to the calendars of an account, registered in info.xml.
 *
 * OCP\Calendar\ICalendarProvider would be public API, but calendars from there have no ETag and no sync
 * token, and phones need both.
 */
class CalendarPlugin implements ICalendarProvider {
	private const string URI = 'week-plan';
	private const string USERS = 'principals/users/';

	public function __construct(
		private HouseholdRepository $repository,
		private IUserManager $users,
		private IAppManager $apps,
		private IFactory $l10n,
		private IURLGenerator $url,
		private ITimeFactory $time,
		private LoggerInterface $logger,
	) {
	}

	public function getAppId(): string {
		return Application::APP_ID;
	}

	/** Part of every request for the calendars of an account, so an error here must not reach the others */
	public function fetchAllForCalendarHome(string $principalUri): array {
		try {
			$calendar = $this->getCalendarInCalendarHome($principalUri, self::URI);
			return $calendar === null ? [] : [$calendar];
		} catch (\Throwable $e) {
			// Without the exception itself: its trace contains account names
			$this->logger->error('Could not add the week plan to the calendars: {type} in {file}:{line}', [
				'type' => $e::class, 'file' => $e->getFile(), 'line' => $e->getLine(),
			]);
			return [];
		}
	}

	public function hasCalendarInCalendarHome(string $principalUri, string $calendarUri): bool {
		return $this->getCalendarInCalendarHome($principalUri, $calendarUri) !== null;
	}

	/** Only asked for our own address. An error is not caught: devices try again, "not found" would make them remove the calendar. */
	public function getCalendarInCalendarHome(string $principalUri, string $calendarUri): ?ExternalCalendar {
		if ($calendarUri !== self::URI || !str_starts_with($principalUri, self::USERS)) {
			return null;
		}
		$user = $this->users->get(substr($principalUri, strlen(self::USERS)));
		if ($user === null || !$this->apps->isEnabledForUser(Application::APP_ID, $user)) {
			return null;
		}
		$household = $this->repository->findHousehold($user->getUID());
		$revision = $household === null ? null : $this->repository->getDishRevision($household);
		if ($household === null || $revision === null) {
			// Who has never planned a dish does not need a calendar
			return null;
		}
		return new Calendar(
			$principalUri,
			self::URI,
			$this->repository,
			$household,
			$revision,
			$this->l10n->get(Application::APP_ID, $this->l10n->getUserLanguage($user)),
			$this->url->linkToRouteAbsolute('mahlzeit.page.index'),
			$this->time->now(),
			$this->apps->getAppVersion(Application::APP_ID),
		);
	}
}
