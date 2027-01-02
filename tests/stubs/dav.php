<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// What we use of the dav app and of sabre/dav, both come with the server. Only for Psalm.

namespace Sabre\DAV {
	interface INode {
	}
	interface ICollection extends INode {
	}
	interface IProperties extends INode {
	}
	class PropPatch {
	}
	abstract class File implements INode {
	}
}

namespace Sabre\DAV\Exception {
	class Forbidden extends \Exception {
	}
	class NotFound extends \Exception {
	}
}

namespace Sabre\DAV\Sync {
	interface ISyncCollection extends \Sabre\DAV\ICollection {
	}
}

namespace Sabre\DAVACL {
	interface IACL extends \Sabre\DAV\INode {
	}
	trait ACLTrait {
	}
}

namespace Sabre\CalDAV {
	interface ICalendarObject extends \Sabre\DAV\INode {
	}
	interface ICalendar extends \Sabre\DAV\ICollection, \Sabre\DAVACL\IACL {
	}
	class Plugin {
		public const string NS_CALDAV = 'urn:ietf:params:xml:ns:caldav';
		public const string NS_CALENDARSERVER = 'http://calendarserver.org/ns/';
	}
	class CalendarQueryValidator {
		public function validate(\Sabre\VObject\Component\VCalendar $vObject, array $filters): bool {
		}
	}
}

namespace Sabre\CalDAV\Xml\Property {
	class SupportedCalendarComponentSet {
		/** @param list<string> $components */
		public function __construct(array $components) {
		}
	}
	class ScheduleCalendarTransp {
		public const string TRANSPARENT = 'transparent';
		public function __construct(string $value) {
		}
	}
}

namespace Sabre\VObject {
	class Component {
		/** @param array<string, string>|string $value */
		public function add(string $name, array|string $value = [], array $parameters = []): Component {
		}
		public function serialize(): string {
		}
	}
}

namespace Sabre\VObject\Component {
	class VCalendar extends \Sabre\VObject\Component {
		/** @param array<string, string> $children */
		public function __construct(array $children = []) {
		}
	}
}

namespace OCA\DAV\CalDAV\Integration {
	abstract class ExternalCalendar implements \Sabre\CalDAV\ICalendar, \Sabre\DAV\IProperties {
		public function __construct(string $appId, string $calendarUri) {
		}
	}
	interface ICalendarProvider {
		public function getAppId(): string;
		/** @return ExternalCalendar[] */
		public function fetchAllForCalendarHome(string $principalUri): array;
		public function hasCalendarInCalendarHome(string $principalUri, string $calendarUri): bool;
		public function getCalendarInCalendarHome(string $principalUri, string $calendarUri): ?ExternalCalendar;
	}
}
