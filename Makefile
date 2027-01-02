# SPDX-FileCopyrightText: 2027 Julius Knorr
# SPDX-License-Identifier: AGPL-3.0-or-later

version := $(shell sed -n 's:.*<version>\(.*\)</version>.*:\1:p' appinfo/info.xml)
package := build/mahlzeit-$(version).tar.gz

.PHONY: package manifest

# Install package, only from committed files
package:
	test -z "$$(git status --porcelain)" || { echo "Commit first"; exit 1; }
	rm -rf build/src build/mahlzeit
	mkdir -p build/src build/mahlzeit
	git archive HEAD | tar -x -C build/src
	cd build/src && npm ci --ignore-scripts && npm run build
	cd build/src && cp -R appinfo css dist img js l10n lib resources templates CHANGELOG.md LICENSE README.md ../mahlzeit/
	rm -f build/mahlzeit/js/*.map
	COPYFILE_DISABLE=1 tar -czf $(package) -C build mahlzeit
	@echo $(package)

manifest:
	mkdir -p build
	curl -sSfo build/info.xsd https://apps.nextcloud.com/schema/apps/info.xsd
	xmllint --noout --schema build/info.xsd appinfo/info.xml
