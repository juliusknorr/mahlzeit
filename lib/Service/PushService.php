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
	private const string EVENT = 'mahlzeit_sync';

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
		try {
			$queue = $this->container->get(IQueue::class);
			foreach ([...$this->repository->findMembers($household), ...$left] as $userId) {
				$queue->push('notify_custom', ['user' => $userId, 'message' => self::EVENT]);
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
