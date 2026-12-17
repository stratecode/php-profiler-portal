.PHONY: up down logs sample e2e test vector-test
COMPOSE ?= docker compose

up:            ## build and start the stack (UI on http://127.0.0.1:8080)
	$(COMPOSE) up -d --build --wait

down:          ## stop it (keeps data); `make down ARGS=-v` also wipes the database
	$(COMPOSE) down $(ARGS)

logs:
	$(COMPOSE) logs -f --tail=100

sample:        ## send 200 synthetic requests
	python3 tools/send-sample.py

vector-test:   ## unit tests for the Vector pipeline
	docker run --rm -e CLICKHOUSE_PASSWORD=x -e INGEST_TOKEN=x -v "$(CURDIR)/vector:/v:ro" \
	  --entrypoint vector timberio/vector:0.43.1-alpine test /v/vector.yaml /v/tests.yaml

test:          ## API unit tests + type checks
	cd api && npm ci && npm run typecheck && npm test
	cd ui && npm ci && npm run typecheck

e2e:           ## full end-to-end check against the running stack
	./e2e/run.sh
