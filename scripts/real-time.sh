#!/bin/bash
# SPDX-FileCopyrightText: 2027 Julius Knorr
# SPDX-License-Identifier: AGPL-3.0-or-later

# Runs playwright/real-time.spec.ts against a throwaway Nextcloud with redis and the real notify_push.
# Needs docker, ports 8121 and 8122, and the built app. KEEP=1 leaves the containers running.
set -euo pipefail
cd "$(dirname "$0")/.."

clean() { docker rm -fv mzr-push mzr-nc mzr-redis >/dev/null 2>&1 || true; docker network rm mzr >/dev/null 2>&1 || true; }
occ() { docker exec -u www-data -e OC_PASS=Test-Pass-123 mzr-nc php occ "$@"; }

clean
[ -n "${KEEP:-}" ] || trap clean EXIT
docker network create mzr >/dev/null
docker run -d --name mzr-redis --network mzr --memory 128m redis:alpine >/dev/null
docker run -d --name mzr-nc --network mzr --memory 1g -p 127.0.0.1:8121:80 -e REDIS_HOST=mzr-redis \
	-v "$PWD:/var/www/html/custom_apps/mahlzeit:ro" nextcloud:35-apache >/dev/null
until docker exec mzr-nc curl -so /dev/null localhost; do sleep 1; done
docker exec mzr-nc chown www-data:www-data /var/www/html/custom_apps

occ maintenance:install --admin-user=admin --admin-pass=admin --database=sqlite
occ config:system:set trusted_domains 1 --value=localhost:8121
occ config:system:set trusted_domains 2 --value=mzr-nc
occ app:enable mahlzeit
occ app:disable firstrunwizard
occ app:install notify_push
occ config:app:set notify_push base_endpoint --value=http://localhost:8122
for user in anna ben; do occ user:add --password-from-env "$user"; done
occ user:setting anna core lang de

# The binary that comes with the app, in its own container so that the test can stop it
docker run -d --name mzr-push --network mzr --memory 256m -p 127.0.0.1:8122:7867 --volumes-from mzr-nc --user www-data \
	-e NEXTCLOUD_URL=http://mzr-nc --entrypoint /var/www/html/custom_apps/notify_push/bin/x86_64/notify_push \
	nextcloud:35-apache --port 7867 --redis-url redis://mzr-redis /var/www/html/config/config.php >/dev/null

NOTIFY_PUSH=mzr-push PRETTY_URLS=1 NEXTCLOUD_URL=http://localhost:8121 npx playwright test real-time.spec "$@"
