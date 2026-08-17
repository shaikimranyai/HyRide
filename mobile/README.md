# Hyderabad Ride Marketplace Mobile

Deployable Expo mobile app for the rider/driver marketplace backend.

## Local test

Start backend first from the repo root:

```bash
docker compose up -d
cd backend
npm run build
node dist/src/main.js
```

Then run the mobile app:

```bash
cd mobile
npm install
EXPO_PUBLIC_API_BASE_URL=http://YOUR_COMPUTER_LAN_IP:3000 npm run start
```

Use `http://10.0.2.2:3000` for Android emulator. Use your Mac/Linux LAN IP for a physical phone.

## Demo flow

1. Settings: set backend URL and tap `Test Backend`.
2. Driver: tap `Submit & Auto Verify Docs`.
3. Rider: tap `Use Exact GPS Pickup`, search a Hyderabad drop, estimate fare, post ride.
4. Driver: refresh board, accept ride, send driver location.
5. Rider: copy pickup code.
6. Driver: enter pickup code, start trip, open route.
7. Rider: track ETA to destination, then create payment intent and rating.

## Build

```bash
cd mobile
npm run typecheck
npx eas build --profile preview --platform android
```

Authoritative DL/RC checks require APISetu/DigiLocker credentials on the backend. Without those credentials the backend uses local document sanity checks for demos.
