# One command rebuilds everything from nothing:  make all
.PHONY: all data load build model export check check-every-week seeds log serve

all: data load build model export check log

data:       ## generate the synthetic exports (seeded; every run is identical)
	python3 pipeline/generate.py

load:       ## load the exports and seed tables into build/warehouse.sqlite, untouched
	python3 pipeline/load.py

build:      ## run sql/*.sql: cleaning rules, core model, pacing, projection
	python3 pipeline/build.py

model:      ## fit the yield model; back-test and bias check
	python3 pipeline/model.py

export:     ## write the marts as CSV and the data file the pages read
	python3 pipeline/export.py

check:      ## accuracy checks (about 80 seconds); exits non-zero if any fail
	python3 pipeline/checks.py

check-every-week:  ## the no-hindsight check on all 59 report dates (about 10 minutes)
	python3 pipeline/checks.py --every-week

seeds:      ## repeat the back-test on 20 random seeds (about 5 minutes), then refresh the page data
	python3 pipeline/seed_study.py 20
	python3 pipeline/export.py

log:        ## rebuild QUERY_LOG.md from sql/requests and the live results
	python3 pipeline/query_log.py

serve:      ## preview the report at http://localhost:8769
	python3 -m http.server 8769 --directory docs
