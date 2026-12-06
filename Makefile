.PHONY: up down test demo logs e2e

up:
	docker compose up --build

down:
	docker compose down

test:
	pnpm test

e2e:
	pnpm test:e2e

demo:
	docker compose up --build

logs:
	docker compose logs -f --tail=100
