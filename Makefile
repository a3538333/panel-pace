UUID = panel-pace@taoye
.PHONY: pack test install
pack:
	mkdir -p dist
	glib-compile-schemas --strict --dry-run schemas
	gnome-extensions pack --force --extra-source=icons --extra-source=metrics.js --extra-source=processes.js --extra-source=processList.js --extra-source=groups.js --extra-source=stylesheet-light.css --extra-source=stylesheet-dark.css --extra-source=ubuntu-light.css --out-dir=dist .
test:
	gjs -m tests/metrics.js
	gjs -m tests/groups.js
	gjs -m tests/processes.js
install: pack
	gnome-extensions install --force dist/$(UUID).shell-extension.zip
