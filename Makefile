WATCHLIST ?= $(lastword $(sort $(wildcard watchlist*.csv)))

.PHONY: start
start: .venv/bin/watchlist-uk
	.venv/bin/watchlist-uk $(WATCHLIST)

.venv/bin/watchlist-uk: pyproject.toml
	python3 -m venv .venv
	.venv/bin/pip install -e .
