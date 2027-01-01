<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Controller;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Service\HouseholdService;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCS\OCSNotFoundException;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

/**
 * Every answer is the new state, so the client never has to ask again
 *
 * @psalm-import-type MahlzeitHousehold from HouseholdService
 */
class HouseholdController extends OCSController {
	public function __construct(
		IRequest $request,
		private HouseholdService $service,
		private ?string $userId,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	/**
	 * Members of the household and open invitations
	 *
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 */
	#[NoAdminRequired]
	#[ApiRoute(verb: 'GET', url: '/api/v1/household')]
	public function show(): DataResponse {
		return new DataResponse($this->service->get((string)$this->userId));
	}

	/**
	 * Invite an account to the household
	 *
	 * @param string $userId Account to invite
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 * @throws OCSNotFoundException The account does not exist or may not be found
	 */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 30, period: 3600)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/household/invited')]
	public function invite(string $userId): DataResponse {
		if (!$this->service->invite((string)$this->userId, $userId)) {
			throw new OCSNotFoundException();
		}
		return $this->show();
	}

	/**
	 * Take back an invitation
	 *
	 * @param string $userId Invited account
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 */
	#[NoAdminRequired]
	#[ApiRoute(verb: 'DELETE', url: '/api/v1/household/invited/{userId}')]
	public function revoke(string $userId): DataResponse {
		$this->service->revoke((string)$this->userId, $userId);
		return $this->show();
	}

	/**
	 * Leave the household and start with an empty one
	 *
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 */
	#[NoAdminRequired]
	#[ApiRoute(verb: 'DELETE', url: '/api/v1/household')]
	public function leave(): DataResponse {
		$this->service->leave((string)$this->userId);
		return $this->show();
	}

	/**
	 * Join the household of an invitation
	 *
	 * @param int $id Received invitation
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 * @throws OCSNotFoundException The invitation was taken back
	 */
	#[NoAdminRequired]
	#[ApiRoute(verb: 'POST', url: '/api/v1/invitations/{id}')]
	public function accept(int $id): DataResponse {
		if (!$this->service->accept((string)$this->userId, $id)) {
			throw new OCSNotFoundException();
		}
		return $this->show();
	}

	/**
	 * Decline an invitation
	 *
	 * @param int $id Received invitation
	 * @return DataResponse<200, MahlzeitHousehold, array{}>
	 */
	#[NoAdminRequired]
	#[ApiRoute(verb: 'DELETE', url: '/api/v1/invitations/{id}')]
	public function decline(int $id): DataResponse {
		$this->service->decline((string)$this->userId, $id);
		return $this->show();
	}
}
