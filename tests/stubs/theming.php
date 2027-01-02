<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Theming\Controller;

use OCP\AppFramework\Http\JSONResponse;

/** What we use of the theming app, for Psalm only */
class ThemingController {
	/** @return JSONResponse<200|404, array<string, mixed>, array<string, mixed>> */
	public function getManifest(string $app): JSONResponse {
	}
}
