<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\AppFramework\Db\TTransactional;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Collaboration\Collaborators\ISearch;
use OCP\DB\Exception;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\Notification\IManager;
use OCP\Notification\INotification;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;

/**
 * Who shares a household. All members have the same rights.
 *
 * @psalm-import-type Invitation from HouseholdRepository
 * @psalm-type MahlzeitAccount = array{id: string, displayName: string}
 * @psalm-type MahlzeitHousehold = array{members: list<MahlzeitAccount>, invited: list<MahlzeitAccount>, invitations: list<array{id: int, from: MahlzeitAccount}>}
 */
class HouseholdService {
	use TTransactional;

	public function __construct(
		private HouseholdRepository $repository,
		private SyncService $syncService,
		private IDBConnection $db,
		private ISearch $search,
		private IShareManager $shareManager,
		private IUserManager $userManager,
		private IManager $notificationManager,
		private ITimeFactory $time,
		private PushService $push,
	) {
	}

	/** @return MahlzeitHousehold */
	public function get(string $userId): array {
		$household = $this->syncService->getHousehold($userId);
		return [
			'members' => array_map($this->account(...), $this->repository->findMembers($household)),
			'invited' => array_map(
				fn (array $invitation): array => $this->account($invitation['userId']),
				$this->repository->findInvitations('household_id', $household),
			),
			'invitations' => array_map(
				fn (array $invitation): array => ['id' => $invitation['id'], 'from' => $this->account($invitation['invitedBy'])],
				$this->repository->findInvitations('user_id', $userId),
			),
		];
	}

	/** @return bool false if the account cannot be found by this user, whether it exists or not */
	public function invite(string $userId, string $invitee): bool {
		if (!$this->canFind($userId, $invitee)) {
			return false;
		}
		$household = $this->syncService->getHousehold($userId);
		if (in_array($invitee, $this->repository->findMembers($household), true)) {
			return true;
		}
		try {
			$id = $this->repository->addInvitation($household, $invitee, $userId);
		} catch (Exception $e) {
			if ($e->getReason() === Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
				return true; // Invited already
			}
			throw $e;
		}
		$this->notificationManager->notify($this->notification($id, $invitee)
			->setDateTime($this->time->getDateTime())
			->setSubject('invitation', ['from' => $userId]));
		$this->push->peopleChanged($household, $invitee);
		return true;
	}

	public function revoke(string $userId, string $invitee): void {
		foreach ($this->repository->findInvitations('household_id', $this->syncService->getHousehold($userId)) as $invitation) {
			if ($invitation['userId'] === $invitee) {
				$this->removeInvitation($invitation);
			}
		}
	}

	public function decline(string $userId, int $id): void {
		$invitation = $this->findReceived($userId, $id);
		if ($invitation !== null) {
			$this->removeInvitation($invitation);
		}
	}

	/** @return bool false if the invitation does not exist (any more) */
	public function accept(string $userId, int $id): bool {
		$invitation = $this->atomicRetry(function () use ($userId, $id): ?array {
			$invitation = $this->findReceived($userId, $id);
			if ($invitation === null) {
				return null;
			}
			$old = $this->repository->findHousehold($userId);
			$new = $invitation['household'];
			if ($old !== $new) {
				// Always in the same order, so two people who accept each other do not block
				$households = $old === null ? [$new] : [min($old, $new), max($old, $new)];
				$revisions = [];
				foreach ($households as $household) {
					$revisions[$household] = $this->repository->nextRevision($household);
				}
				if ($old !== null) {
					// Who lived alone brings the open items, the week plan and the pantry along. Otherwise they belong to those who stay.
					if ($this->repository->findMembers($old) === [$userId]) {
						$this->syncService->copyOpenItems($old, $new, $revisions[$new]);
						$this->syncService->copyDishes($old, $new, $revisions[$new]);
						$this->syncService->copyPantry($old, $new, $revisions[$new]);
					}
					$this->repository->removeMember($userId, $old);
				}
				$this->repository->addMember($userId, $new);
			}
			$this->repository->removeInvitation($id);
			return $invitation;
		}, $this->db);
		if ($invitation === null) {
			return false;
		}
		$this->push->householdChanged($invitation['household']);
		$this->push->peopleChanged($invitation['household']);
		$this->notificationManager->markProcessed($this->notification($id, $userId));
		return true;
	}

	/** The next sync starts a new household. Alone there is nothing to leave. */
	public function leave(string $userId): void {
		$left = $this->atomicRetry(function () use ($userId): ?int {
			$household = $this->repository->findHousehold($userId);
			if ($household === null || count($this->repository->findMembers($household)) < 2) {
				return null;
			}
			$this->repository->removeMember($userId, $household);
			return $household;
		}, $this->db);
		if ($left !== null) {
			$this->push->householdChanged($left, $userId);
			$this->push->peopleChanged($left, $userId);
		}
	}

	public function removeUser(string $userId): void {
		foreach ([...$this->repository->findInvitations('user_id', $userId), ...$this->repository->findInvitations('invited_by', $userId)] as $invitation) {
			$this->removeInvitation($invitation);
		}
		$this->atomicRetry(function () use ($userId): void {
			$household = $this->repository->findHousehold($userId);
			if ($household !== null) {
				$this->repository->removeMember($userId, $household);
			}
		}, $this->db);
	}

	/** The same search as for sharing files, so the limits set by the administration count here too */
	private function canFind(string $userId, string $invitee): bool {
		if ($invitee === '' || $invitee === $userId || !$this->shareManager->shareApiEnabled() || $this->shareManager->sharingDisabledForUser($userId)) {
			return false;
		}
		/** @var array{users?: list<array>, exact?: array{users?: list<array>}} $found */
		[$found] = $this->search->filteredSearch($invitee, [IShare::TYPE_USER], false, null, null, 50, 0);
		foreach (array_merge($found['exact']['users'] ?? [], $found['users'] ?? []) as $account) {
			if (($account['value']['shareWith'] ?? null) === $invitee) {
				return true;
			}
		}
		return false;
	}

	/** @return ?Invitation */
	private function findReceived(string $userId, int $id): ?array {
		$invitation = $this->repository->findInvitations('id', $id)[0] ?? null;
		return $invitation !== null && $invitation['userId'] === $userId ? $invitation : null;
	}

	/** @param Invitation $invitation */
	private function removeInvitation(array $invitation): void {
		$this->repository->removeInvitation($invitation['id']);
		$this->notificationManager->markProcessed($this->notification($invitation['id'], $invitation['userId']));
		$this->push->peopleChanged($invitation['household'], $invitation['userId']);
	}

	private function notification(int $invitation, string $userId): INotification {
		return $this->notificationManager->createNotification()
			->setApp(Application::APP_ID)
			->setUser($userId)
			->setObject('invitation', (string)$invitation);
	}

	/** @return MahlzeitAccount */
	private function account(string $id): array {
		return ['id' => $id, 'displayName' => $this->userManager->getDisplayName($id) ?? $id];
	}
}
