<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCA\NotifyPush\Queue\IQueue;
use Psr\Container\ContainerInterface;
use Psr\Container\NotFoundExceptionInterface;
use Psr\Log\LoggerInterface;

/** Tells the devices of a household to sync. Needs the app notify_push, without it they ask by themselves. */
class PushService {
	/** Also in src/live.ts */
	private const string SYNC = 'mahlzeit_sync';
	private const string PEOPLE = 'mahlzeit_people';

	public function __construct(
		private ContainerInterface $container,
		private HouseholdRepository $repository,
		private LoggerInterface $logger,
	) {
	}

	/**
	 * Call it after the transaction, devices fetch right away. Never throws, the change is saved already.
	 *
	 * @param string ...$left accounts that have just left the household
	 */
	public function householdChanged(int $household, string ...$left): void {
		$this->send(self::SYNC, $household, $left);
	}

	/**
	 * Members or invitations are different now, which the sync does not tell
	 *
	 * @param string ...$others accounts that are not in the household but concerned
	 */
	public function peopleChanged(int $household, string ...$others): void {
		$this->send(self::PEOPLE, $household, $others);
	}

	/** @param array<array-key, string> $others */
	private function send(string $event, int $household, array $others): void {
		try {
			$queue = $this->container->get(IQueue::class);
			foreach ([...$this->repository->findMembers($household), ...array_values($others)] as $userId) {
				$queue->push('notify_custom', ['user' => $userId, 'message' => $event]);
			}
		} catch (NotFoundExceptionInterface) {
			// notify_push is not installed
		} catch (\Throwable $e) {
			// Without the exception itself: its trace contains account names
			$this->logger->warning('Could not send a push signal: {type} in {file}:{line}', [
				'type' => $e::class, 'file' => $e->getFile(), 'line' => $e->getLine(),
			]);
		}
	}
}
