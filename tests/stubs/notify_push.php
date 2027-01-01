<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NotifyPush\Queue;

/** What we use of the optional app notify_push, for Psalm and for tests on a server without it */
interface IQueue {
	/** @param mixed $message */
	public function push(string $channel, $message): void;

	/** @param mixed $value */
	public function set(string $key, $value): void;

	/** @return mixed */
	public function get(string $key);
}
