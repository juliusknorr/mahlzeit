<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCA\Mahlzeit\Service\HouseholdService;
use OCA\Mahlzeit\Service\PushService;
use OCA\Mahlzeit\Service\SyncService;
use OCA\NotifyPush\Queue\IQueue;
use OCP\AppFramework\QueryException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Collaboration\Collaborators\ISearch;
use OCP\IDBConnection;
use OCP\IL10N;
use OCP\IUserManager;
use OCP\Notification\IManager;
use OCP\Server;
use OCP\Share\IManager as IShareManager;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Container\ContainerInterface;
use Psr\Container\NotFoundExceptionInterface;
use Psr\Log\LoggerInterface;

interface_exists(IQueue::class) || require_once __DIR__ . '/../stubs/notify_push.php';

class PushServiceTest extends TestCase {
	private const array ITEM = ['type' => 'item', 'id' => 'a', 'fields' => ['name' => 'Milch']];

	private ContainerInterface&MockObject $container;
	private LoggerInterface&MockObject $logger;
	private HouseholdRepository $repository;
	private SyncService $service;
	private HouseholdService $households;
	private string $anna;
	private string $ben;
	/** @var list<array{string, mixed, bool}> channel, message, still inside the transaction */
	private array $sent = [];

	protected function setUp(): void {
		$this->container = $this->createMock(ContainerInterface::class);
		$this->logger = $this->createMock(LoggerInterface::class);
		$this->repository = Server::get(HouseholdRepository::class);
		$db = Server::get(IDBConnection::class);
		$time = Server::get(ITimeFactory::class);
		$push = new PushService($this->container, $this->repository, $this->logger);
		$this->service = new SyncService($this->repository, $db, $time, $this->createStub(IL10N::class), $push);
		$this->households = new HouseholdService(
			$this->repository,
			$this->service,
			$db,
			$this->createStub(ISearch::class),
			$this->createStub(IShareManager::class),
			$this->createStub(IUserManager::class),
			Server::get(IManager::class),
			$time,
			$push,
		);
		$this->anna = uniqid('mahlzeit-anna-');
		$this->ben = uniqid('mahlzeit-ben-');
	}

	protected function tearDown(): void {
		$this->households->removeUser($this->anna);
		$this->households->removeUser($this->ben);
	}

	private function useQueue(?\Throwable $failure = null): void {
		$queue = $this->createStub(IQueue::class);
		$queue->method('push')->willReturnCallback(function (string $channel, mixed $message) use ($failure): void {
			$this->sent[] = [$channel, $message, Server::get(IDBConnection::class)->inTransaction()];
			if ($failure !== null) {
				throw $failure;
			}
		});
		$this->container->method('get')->with(IQueue::class)->willReturn($queue);
	}

	/** Ben joins the household of Anna */
	private function share(): void {
		$this->repository->addMember($this->ben, $this->service->getHousehold($this->anna));
	}

	/** @return array{string, mixed, bool} */
	private static function signal(string $userId, string $event = 'mahlzeit_sync'): array {
		return ['notify_custom', ['user' => $userId, 'message' => $event], false];
	}

	public function testTellsEveryMemberAfterTheCommit(): void {
		$this->useQueue();
		$this->share();
		$this->assertSame([], $this->sent);

		$this->logger->expects($this->never())->method($this->anything());
		$this->service->sync($this->anna, null, 0, [self::ITEM, self::ITEM]);
		$this->assertEqualsCanonicalizing([self::signal($this->anna), self::signal($this->ben)], $this->sent);
	}

	public function testTellsBothWhenSomebodyJoinsOrLeaves(): void {
		$this->useQueue();
		$both = [
			self::signal($this->anna), self::signal($this->ben),
			self::signal($this->anna, 'mahlzeit_people'), self::signal($this->ben, 'mahlzeit_people'),
		];
		$id = $this->repository->addInvitation($this->service->getHousehold($this->anna), $this->ben, $this->anna);
		$this->assertTrue($this->households->accept($this->ben, $id));
		$this->assertEqualsCanonicalizing($both, $this->sent);

		// The other devices of Ben have to drop the list too
		$this->sent = [];
		$this->households->leave($this->ben);
		$this->assertEqualsCanonicalizing($both, $this->sent);

		$this->sent = [];
		$this->households->leave($this->anna);
		$this->assertFalse($this->households->accept($this->ben, $id));
		$this->assertSame([], $this->sent);
	}

	public function testTellsBothAboutAnInvitationThatIsGone(): void {
		$this->useQueue();
		$household = $this->service->getHousehold($this->anna);
		$both = [self::signal($this->anna, 'mahlzeit_people'), self::signal($this->ben, 'mahlzeit_people')];
		$this->households->decline($this->ben, $this->repository->addInvitation($household, $this->ben, $this->anna));
		$this->assertEqualsCanonicalizing($both, $this->sent);

		$this->sent = [];
		$this->repository->addInvitation($household, $this->ben, $this->anna);
		$this->households->revoke($this->anna, $this->ben);
		$this->assertEqualsCanonicalizing($both, $this->sent);
	}

	public function testSaysNothingWithoutChanges(): void {
		$this->useQueue();
		$this->service->sync($this->anna, null, 0, []);
		// Categories of a household the account has left are dropped
		$this->service->sync($this->anna, 'other', 0, [['type' => 'category', 'id' => 'a', 'fields' => ['name' => 'Milch']]]);
		$this->assertSame([], $this->sent);
	}

	public function testAFailingPushDoesNotBreakTheSave(): void {
		$this->useQueue(new \RuntimeException('Redis is gone, account ' . $this->anna));
		$this->share();
		$this->logger->expects($this->once())->method('warning')
			->with($this->anything(), $this->callback(fn (array $context): bool => !str_contains(json_encode($context), $this->anna)));
		$this->assertCount(1, $this->service->sync($this->anna, null, 0, [self::ITEM])['items']);
		$this->assertCount(1, $this->service->sync($this->anna, null, 0, [])['items']);
	}

	public function testWorksWithoutNotifyPush(): void {
		$this->container->method('get')->willThrowException(new class extends QueryException implements NotFoundExceptionInterface {
		});
		$this->logger->expects($this->never())->method($this->anything());
		$this->assertCount(1, $this->service->sync($this->anna, null, 0, [self::ITEM])['items']);
	}

	public function testAMissingAppIsReportedAsNotFound(): void {
		$this->expectException(NotFoundExceptionInterface::class);
		Server::get(ContainerInterface::class)->get('OCA\NotifyPush\Queue\Missing');
	}
}
