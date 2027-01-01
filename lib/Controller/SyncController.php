<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Controller;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Service\SyncService;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCS\OCSBadRequestException;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

/** @psalm-import-type MahlzeitSync from SyncService */
class SyncController extends OCSController {
	/** Also in src/store.ts */
	private const int MAX_CHANGES = 200;

	public function __construct(
		IRequest $request,
		private SyncService $service,
		private ?string $userId,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	/**
	 * Save the changes of a device and return everything it does not know yet
	 *
	 * @param int $since Last revision the device has seen, 0 for everything
	 * @param list<array{type: string, id: string, fields: array<string, mixed>}> $changes Changes in the order they were made, at most 200
	 * @param ?string $household Household the device knows
	 * @return DataResponse<200, MahlzeitSync, array{}>
	 * @throws OCSBadRequestException Too many changes
	 */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 300, period: 60)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/sync')]
	public function sync(int $since = 0, array $changes = [], ?string $household = null): DataResponse {
		if (count($changes) > self::MAX_CHANGES) {
			throw new OCSBadRequestException('At most ' . self::MAX_CHANGES . ' changes per request');
		}
		return new DataResponse($this->service->sync((string)$this->userId, $household, $since, $changes));
	}
}
