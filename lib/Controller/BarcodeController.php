<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Controller;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Service\ProductNames;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCS\OCSBadRequestException;
use OCP\AppFramework\OCS\OCSNotFoundException;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

class BarcodeController extends OCSController {
	public function __construct(
		IRequest $request,
		private ProductNames $names,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	/**
	 * Suggest a name for a barcode
	 *
	 * @param string $code Number below the bars, 8 or 13 digits
	 * @return DataResponse<200, array{name: string}, array{}>
	 * @throws OCSBadRequestException Not a barcode
	 * @throws OCSNotFoundException Not known
	 */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 15, period: 60)]
	#[ApiRoute(verb: 'GET', url: '/api/v1/barcodes/{code}')]
	public function find(string $code): DataResponse {
		if (preg_match('/^(?:\d{8}|\d{13})$/D', $code) !== 1) {
			throw new OCSBadRequestException('Not a barcode');
		}
		return new DataResponse(['name' => $this->names->find($code) ?? throw new OCSNotFoundException('Not known')]);
	}
}
