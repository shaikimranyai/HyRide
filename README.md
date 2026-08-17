# Auto & Bike Ride-Sharing Marketplace

Modular MVP scaffold for a two-sided ride marketplace where riders post a ride with an offered fare and nearby drivers accept from an open real-time board.

## What Is Included

- `backend/`: NestJS modular monolith scaffold for auth, users/KYC, pricing, rides, realtime, payments, ratings, and admin.
- `mobile/`: React Native app shell with rider posting and driver board screens.
- `admin/`: React admin shell for pricing, KYC, rides, and region feature flags.
- `db/schema.sql`: PostgreSQL/PostGIS schema with pricing config, region vehicle flags, ride requests, KYC, payments, and ratings.
- `docker-compose.yml`: PostgreSQL + PostGIS and Redis services.

## Core Non-Negotiables Implemented In Scaffold

- Pricing config is stored in the database, not hardcoded into request logic.
- Offered fare is validated server-side on ride posting by recomputing the fare estimate.
- Driver accept uses an atomic conditional update: only one driver can win an open ride.
- Open ride board events are modeled over Socket.io rooms keyed by city/geohash zone.
- Bike is feature-flagged per region and its pricing is treated as a cost-share estimate.
- Payments are modeled as aggregator-mediated UPI transfers, without platform wallet custody.

## Suggested Local Startup

```bash
docker compose up -d postgres redis
cd backend
npm install
npm run start:dev
```

Backend HTTP API defaults to `http://localhost:3000`.

## Key API Surfaces

- `POST /v1/fare/estimate`
- `POST /v1/rides`
- `GET /v1/rides/board`
- `POST /v1/rides/:id/accept`
- `POST /v1/rides/:id/location`
- `POST /v1/rides/:id/messages`
- `POST /v1/payments/upi-intents`
- `POST /v1/ratings`

## Milestone Order

1. Auth + KYC
2. Fare engine
3. Ride posting
4. Ride board real-time events
5. Atomic accept + race tests
6. Live tracking + chat
7. Payments
8. Ratings + admin
9. SOS + region controls
