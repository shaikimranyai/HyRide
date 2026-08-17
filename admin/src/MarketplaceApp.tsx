import React, { useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import {
  API_BASE_URL,
  AuthSession,
  DEMO_DRIVER_ID,
  DEMO_RIDER_ID,
  FareEstimate,
  Point,
  REALTIME_URL,
  RideRequest,
  SortMode,
  VehicleType,
  acceptRide,
  estimateFare,
  fetchBoard,
  postRide,
  sendLocation,
  sendMessage,
  fetchNavigation,
  confirmPickup,
  fetchRiderRide,
  cancelRide,
  fetchRiderTracking,
  RiderTracking,
  RideNavigation,
  KycVerificationResult,
  verifyDriverDocuments,
  updatePricing,
  updateVehicleFlag,
  loginDemo,
  setAuthToken
} from "./api";
import logoUrl from "./assets/logo.png";
import "./marketplace.css";

interface Place {
  label: string;
  lat: number;
  lng: number;
}

interface KycDriver {
  user_id: string;
  display_name: string;
  phone: string;
  vehicle_type: VehicleType;
  vehicle_number: string;
  linked_upi_id: string;
  kyc_status: string;
  documents: Array<{ id: string; document_type: string; storage_url: string; status: string }>;
}

const HYDERABAD_BOUNDS = { south: 17.18, west: 78.18, north: 17.62, east: 78.68 };
const fallbackPickup = { label: "HITEC City, Hyderabad", lat: 17.4401, lng: 78.3489 };
const fallbackDrop = { label: "Charminar, Hyderabad", lat: 17.3616, lng: 78.4747 };
const popularHyderabadPlaces: Place[] = [
  fallbackPickup,
  fallbackDrop,
  { label: "Secunderabad Railway Station, Hyderabad", lat: 17.4344, lng: 78.5011 },
  { label: "Rajiv Gandhi International Airport, Hyderabad", lat: 17.2403, lng: 78.4294 },
  { label: "Gachibowli, Hyderabad", lat: 17.4401, lng: 78.3489 },
  { label: "Madhapur, Hyderabad", lat: 17.4483, lng: 78.3915 },
  { label: "Banjara Hills, Hyderabad", lat: 17.4126, lng: 78.4483 },
  { label: "Kukatpally, Hyderabad", lat: 17.4948, lng: 78.3996 },
  { label: "LB Nagar, Hyderabad", lat: 17.3457, lng: 78.5522 },
  { label: "Ameerpet, Hyderabad", lat: 17.4375, lng: 78.4483 }
];

export function MarketplaceApp() {
  const [activeTab, setActiveTabState] = useState<"rider" | "driver" | "admin">("rider");
  const [sessions, setSessions] = useState<Record<"rider" | "driver" | "admin", AuthSession> | null>(null);
  const [vehicleType, setVehicleType] = useState<VehicleType>("auto");
  const [sort, setSort] = useState<SortMode>("distance");
  const [pickup, setPickup] = useState<Place>(fallbackPickup);
  const [drop, setDrop] = useState<Place>(fallbackDrop);
  const [pickupQuery, setPickupQuery] = useState(fallbackPickup.label);
  const [dropQuery, setDropQuery] = useState(fallbackDrop.label);
  const [pickupResults, setPickupResults] = useState<Place[]>([]);
  const [dropResults, setDropResults] = useState<Place[]>([]);
  const [pickupAccuracyMeters, setPickupAccuracyMeters] = useState<number | null>(null);
  const [gpsWatchId, setGpsWatchId] = useState<number | null>(null);
  const [estimate, setEstimate] = useState<FareEstimate | null>(null);
  const [offeredFare, setOfferedFare] = useState(0);
  const [board, setBoard] = useState<RideRequest[]>([]);
  const [acceptedRide, setAcceptedRide] = useState<RideRequest | null>(null);
  const [navigation, setNavigation] = useState<RideNavigation | null>(null);
  const [driverPingStep, setDriverPingStep] = useState(0);
  const [pickupCodeInput, setPickupCodeInput] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [riderTracking, setRiderTracking] = useState<RiderTracking | null>(null);
  const [kycQueue, setKycQueue] = useState<KycDriver[]>([]);
  const [driverKycStatus, setDriverKycStatus] = useState("pending");
  const [kycChecks, setKycChecks] = useState<KycVerificationResult["checks"]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [chatText, setChatText] = useState("I am near the pickup point.");
  const [bikeEnabled, setBikeEnabled] = useState(true);
  const [status, setStatus] = useState("Ready");

  const socket = useMemo(() => io(REALTIME_URL, { autoConnect: false, auth: {} }), []);

  useEffect(() => {
    Promise.all([loginDemo("rider"), loginDemo("driver"), loginDemo("admin")])
      .then(([rider, driver, admin]) => {
        const next = { rider, driver, admin };
        setSessions(next);
        setAuthToken(rider.access_token);
        socket.auth = { token: driver.access_token };
        setStatus("Prototype sessions ready");
      })
      .catch((error) => setStatus(error instanceof Error ? error.message : "Login failed"));
  }, [socket, sessions]);

  function setActiveTab(tab: "rider" | "driver" | "admin") {
    setActiveTabState(tab);
    const token = sessions?.[tab]?.access_token;
    if (token) setAuthToken(token);
  }

  useEffect(() => {
    if (!sessions) return;
    socket.auth = { token: sessions.driver.access_token };
    socket.connect();
    socket.emit("board:subscribe", { region_code: "hyd", vehicle_type: "auto" });
    socket.emit("board:subscribe", { region_code: "hyd", vehicle_type: "bike" });
    socket.on("ride_posted", (ride: RideRequest) => {
      setBoard((current) => [ride, ...current.filter((item) => item.id !== ride.id)]);
      setStatus(`New ${ride.vehicle_type} ride posted`);
    });
    socket.on("ride_taken", ({ ride_id }: { ride_id: string }) => {
      setBoard((current) => current.filter((ride) => ride.id !== ride_id));
      setStatus("Ride removed from board after accept");
    });
    socket.on("ride_location", (event) => setStatus(`Location ping: ${Number(event.lat).toFixed(4)}, ${Number(event.lng).toFixed(4)}`));
    socket.on("ride_message", (message) => setMessages((current) => [`${message.sender_id.slice(0, 8)}: ${message.body}`, ...current]));
    return () => {
      socket.disconnect();
    };
  }, [socket]);

  useEffect(() => {
    void refreshBoard();
  }, [sort, vehicleType, pickup.lat, pickup.lng]);

  useEffect(() => {
    void refreshKycQueue();
    void refreshDriverVerification();
  }, []);

  useEffect(() => {
    if (!acceptedRide?.driver_id || !["accepted", "in_progress"].includes(acceptedRide.status)) return;
    const interval = window.setInterval(() => void refreshRiderTracking(acceptedRide.id), 8000);
    return () => window.clearInterval(interval);
  }, [acceptedRide?.id, acceptedRide?.driver_id, acceptedRide?.status]);

  useEffect(() => {
    return () => {
      if (gpsWatchId !== null) navigator.geolocation.clearWatch(gpsWatchId);
    };
  }, [gpsWatchId]);

  async function geocode(query: string, setter: (places: Place[]) => void) {
    const term = query.trim();
    if (term.length < 2) {
      setter(popularHyderabadPlaces);
      return;
    }
    const localMatches = popularHyderabadPlaces.filter((place) => place.label.toLowerCase().includes(term.toLowerCase()));
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "8");
    url.searchParams.set("countrycodes", "in");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("bounded", "1");
    url.searchParams.set("viewbox", `${HYDERABAD_BOUNDS.west},${HYDERABAD_BOUNDS.north},${HYDERABAD_BOUNDS.east},${HYDERABAD_BOUNDS.south}`);
    url.searchParams.set("q", `${term}, Hyderabad, Telangana`);
    const response = await fetch(url.toString());
    const data = await response.json();
    const remotePlaces = data
      .map((item: any) => ({ label: item.display_name, lat: Number(item.lat), lng: Number(item.lon) }))
      .filter((place: Place) => isInHyderabadServiceArea(place));
    setter(dedupePlaces([...localMatches, ...remotePlaces]).slice(0, 6));
  }

  async function reverseGeocode(point: Point) {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(point.lat));
    url.searchParams.set("lon", String(point.lng));
    const response = await fetch(url.toString());
    const data = await response.json();
    return data.display_name ?? `${point.lat}, ${point.lng}`;
  }

  async function applyExactPickup(point: Point, accuracyMeters: number | null) {
    if (!isInHyderabadServiceArea(point)) {
      setStatus("Your GPS point is outside the Hyderabad service area.");
      return;
    }
    const label = `Exact GPS pickup: ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`;
    setPickup({ label, ...point });
    setPickupQuery(label);
    setPickupAccuracyMeters(accuracyMeters);
    setEstimate(null);
    setStatus(accuracyMeters === null ? "Pickup point updated from coordinates" : `Exact pickup GPS set within ${Math.round(accuracyMeters)} m`);
  }

  function useCurrentLocation() {
    setStatus("Finding exact Hyderabad GPS pickup...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void applyExactPickup({ lat: position.coords.latitude, lng: position.coords.longitude }, position.coords.accuracy);
      },
      () => setStatus("Browser location permission was not granted"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function toggleLivePickupGps() {
    if (gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      setGpsWatchId(null);
      setStatus("Live pickup GPS stopped");
      return;
    }
    setStatus("Watching live pickup GPS...");
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        void applyExactPickup({ lat: position.coords.latitude, lng: position.coords.longitude }, position.coords.accuracy);
      },
      () => setStatus("Live GPS permission was not granted"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
    setGpsWatchId(watchId);
  }

  function updatePickupCoordinate(axis: "lat" | "lng", value: number) {
    const next = { ...pickup, [axis]: value };
    void applyExactPickup({ lat: next.lat, lng: next.lng }, null);
  }

  function ensureHyderabadTrip() {
    if (!isInHyderabadServiceArea(pickup) || !isInHyderabadServiceArea(drop)) {
      setStatus("Choose pickup and drop inside Hyderabad service area.");
      return false;
    }
    return true;
  }

  async function runEstimate(nextVehicle = vehicleType) {
    setVehicleType(nextVehicle);
    if (!ensureHyderabadTrip()) return;
    setStatus("Estimating fare...");
    const result = await estimateFare({ pickup, destination: drop, vehicle_type: nextVehicle, region_code: "hyd" });
    setEstimate(result);
    setOfferedFare(result.suggested_min_fare);
    setStatus(`Suggested minimum is Rs ${result.suggested_min_fare}`);
  }

  async function createRide() {
    if (!ensureHyderabadTrip()) return;
    const currentEstimate = estimate ?? (await estimateFare({ pickup, destination: drop, vehicle_type: vehicleType, region_code: "hyd" }));
    const ride = await postRide({
      rider_id: DEMO_RIDER_ID,
      pickup,
      destination: drop,
      pickup_address: pickup.label,
      destination_address: drop.label,
      vehicle_type: vehicleType,
      offered_fare: offeredFare || currentEstimate.suggested_min_fare,
      region_code: "hyd"
    });
    setAcceptedRide(ride);
    setRiderTracking(null);
    setNavigation(null);
    setBoard((current) => [ride, ...current.filter((item) => item.id !== ride.id)]);
    setStatus(`Ride posted at Rs ${ride.offered_fare}`);
  }

  async function refreshRiderTracking(rideId = acceptedRide?.id) {
    if (!rideId) return;
    const tracking = await fetchRiderTracking(rideId, DEMO_RIDER_ID);
    setRiderTracking(tracking);
    setStatus(tracking.message);
  }

  async function cancelCurrentRide() {
    if (!acceptedRide) return;
    const ride = await cancelRide(acceptedRide.id, DEMO_RIDER_ID, cancelReason);
    setAcceptedRide(ride);
    setRiderTracking(null);
    setNavigation(null);
    setBoard((current) => current.filter((item) => item.id !== ride.id));
    setCancelReason("");
    setStatus(`Ride cancelled: ${ride.cancel_reason ?? "No reason"}`);
  }

  async function refreshBoard() {
    const rides = await fetchBoard({ lat: pickup.lat, lng: pickup.lng, vehicle_type: vehicleType, region_code: "hyd", sort });
    setBoard(rides);
  }

  async function takeRide(ride: RideRequest) {
    const result = await acceptRide(ride.id, DEMO_DRIVER_ID);
    if ("conflict" in result) {
      setStatus("Another driver already accepted this ride");
      await refreshBoard();
      return;
    }
    const riderRide = await fetchRiderRide(result.id, DEMO_RIDER_ID);
    setAcceptedRide(riderRide);
    setDriverPingStep(0);
    await refreshRiderTracking(result.id);
    const nav = await fetchNavigation(result.id, pickup.lat + 0.002, pickup.lng + 0.002);
    setNavigation(nav);
    socket.emit("ride:join", { ride_id: result.id });
    setStatus("Ride accepted. First navigate to rider pickup and verify code.");
  }

  async function submitDriverVerification() {
    await api("/v1/users/profile", {
      method: "POST",
      body: JSON.stringify({
        id: DEMO_DRIVER_ID,
        phone: "+910000000002",
        display_name: "Demo Driver",
        mode: "driver",
        vehicle_type: vehicleType,
        vehicle_number: vehicleType === "auto" ? "TS09 AB 1234" : "TS09 BK 4321",
        linked_upi_id: "demo-driver@upi"
      })
    });
    const docs = vehicleType === "auto" ? ["driving_license", "permit", "insurance"] : ["driving_license", "government_id"];
    await Promise.all(
      docs.map((document_type) =>
        api("/v1/users/kyc/documents", {
          method: "POST",
          body: JSON.stringify({ user_id: DEMO_DRIVER_ID, document_type, storage_url: `demo://${document_type}.jpg` })
        })
      )
    );
    setDriverKycStatus("pending");
    setStatus("Driver verification submitted");
    await autoVerifyKyc(DEMO_DRIVER_ID);
  }

  async function refreshDriverVerification() {
    const verification = await api<any>(`/v1/users/drivers/${DEMO_DRIVER_ID}/verification`);
    setDriverKycStatus(verification.kyc_status ?? "pending");
  }

  async function refreshKycQueue() {
    const queue = await api<KycDriver[]>("/v1/admin/kyc");
    setKycQueue(queue);
  }

  async function autoVerifyKyc(userId = DEMO_DRIVER_ID) {
    const result = await verifyDriverDocuments(userId);
    setDriverKycStatus(result.kyc_status);
    setKycChecks(result.checks);
    setStatus(`Auto verification ${result.kyc_status}`);
    await refreshKycQueue();
  }

  async function reviewKyc(userId: string, nextStatus: "approved" | "rejected") {
    await api("/v1/admin/kyc/review", { method: "PATCH", body: JSON.stringify({ user_id: userId, status: nextStatus }) });
    setStatus(`Driver ${nextStatus}`);
    await refreshKycQueue();
    await refreshDriverVerification();
  }

  async function loadNavigation() {
    if (!acceptedRide) return;
    const nav = await fetchNavigation(acceptedRide.id, pickup.lat + 0.002, pickup.lng + 0.002);
    setNavigation(nav);
    setStatus(nav.instruction);
  }

  async function confirmPickupCode() {
    if (!acceptedRide) return;
    const ride = await confirmPickup(acceptedRide.id, DEMO_DRIVER_ID, pickupCodeInput);
    setAcceptedRide(ride);
    setPickupCodeInput("");
    const riderRide = await fetchRiderRide(ride.id, DEMO_RIDER_ID);
    setAcceptedRide(riderRide);
    await refreshRiderTracking(ride.id);
    const nav = await fetchNavigation(ride.id, pickup.lat + 0.002, pickup.lng + 0.002);
    setNavigation(nav);
    setStatus("Pickup confirmed. Rider can now track destination route.");
  }

  async function pingLocation() {
    if (!acceptedRide) return;
    const nextStep = driverPingStep + 1;
    const nextLocation =
      acceptedRide.status === "in_progress"
        ? interpolate(pickup, drop, Math.min(0.95, nextStep / 8))
        : interpolate({ lat: pickup.lat + 0.012, lng: pickup.lng + 0.012 }, pickup, Math.min(0.95, nextStep / 6));
    setDriverPingStep(nextStep);
    await sendLocation(acceptedRide.id, DEMO_DRIVER_ID, nextLocation);
    await refreshRiderTracking(acceptedRide.id);
  }

  async function submitMessage() {
    if (!acceptedRide || !chatText.trim()) return;
    await sendMessage(acceptedRide.id, DEMO_DRIVER_ID, chatText.trim());
    setChatText("");
  }

  async function markPaidAndRated() {
    if (!acceptedRide || !sessions) return;
    const payment = await api<{ id: string; upi_uri?: string }>("/v1/payments/upi-intents", {
      method: "POST",
      headers: { Authorization: `Bearer ${sessions.rider.access_token}` },
      body: JSON.stringify({ ride_id: acceptedRide.id, amount: Number(acceptedRide.offered_fare) })
    });
    await api(`/v1/payments/${payment.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sessions.rider.access_token}` }
    });
    await api("/v1/ratings", {
      method: "POST",
      headers: { Authorization: `Bearer ${sessions.rider.access_token}` },
      body: JSON.stringify({ ride_id: acceptedRide.id, reviewee_id: sessions.driver.user.id, stars: 5, comment: "Smooth ride" })
    });
    setStatus(payment.upi_uri ? "Sandbox UPI payment confirmed and rating recorded" : "Sandbox payment confirmed and rating recorded");
  }

  async function toggleBike() {
    const next = !bikeEnabled;
    await updateVehicleFlag({ region_code: "hyd", vehicle_type: "bike", enabled: next, board_radius_km: 5 });
    setBikeEnabled(next);
    setStatus(`Bike ${next ? "enabled" : "disabled"} in Hyderabad`);
  }

  async function saveAutoPricing() {
    await updatePricing({ region_code: "hyd", vehicle_type: "auto", base_fare: 25, per_km_rate: 13, per_min_rate: 1, platform_fee: 5 });
    setStatus("Auto pricing saved");
  }

  if (!sessions) {
    return <main className="app-shell"><section className="panel"><h2>Signing in demo sessions</h2><p>{status}</p></section></main>;
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <img src={logoUrl} alt="HyRide logo" />
          <div>
            <p className="eyebrow">Hyderabad rides</p>
            <h1>HyRide</h1>
          </div>
        </div>
        <div className="status-pill">{status}</div>
      </header>
      <nav className="tabs">
        {(["rider", "driver", "admin"] as const).map((tab) => (
          <button key={tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>
        ))}
      </nav>

      {activeTab === "rider" && (
        <section className="workspace rider-workspace">
          <aside className="panel">
            <div className="panel-heading"><h2>Pickup & Drop</h2><button onClick={useCurrentLocation}>Use Exact GPS</button></div>
            <div className="service-note">Pickup is set by exact GPS coordinates inside Hyderabad. Use area search only for drop selection.</div>
            <ExactPickupControl pickup={pickup} accuracyMeters={pickupAccuracyMeters} live={gpsWatchId !== null} useGps={useCurrentLocation} toggleLiveGps={toggleLivePickupGps} updateCoordinate={updatePickupCoordinate} />
            <PlacePicker label="Drop" query={dropQuery} setQuery={setDropQuery} results={dropResults} search={(query) => geocode(query, setDropResults)} select={(place) => { setDrop(place); setDropQuery(place.label); setDropResults([]); }} />
            <div className="mini-map"><div><strong>Exact Pickup</strong><span>{pickup.lat.toFixed(6)}, {pickup.lng.toFixed(6)}</span></div><div><strong>Drop</strong><span>{drop.lat.toFixed(4)}, {drop.lng.toFixed(4)}</span></div></div>
            <div className="quick-actions"><button onClick={() => { setDrop(fallbackDrop); setDropQuery(fallbackDrop.label); }}>Charminar Drop</button><button onClick={() => { setDrop(popularHyderabadPlaces[2]); setDropQuery(popularHyderabadPlaces[2].label); }}>Secunderabad Drop</button></div>
          </aside>
          <aside className="panel">
            <div className="panel-heading"><h2>Fare</h2><span>Server-enforced floor</span></div>
            <VehicleToggle selected={vehicleType} onChange={(type) => void runEstimate(type)} />
            <button className="primary" onClick={() => void runEstimate()}>Estimate Fare</button>
            <div className="fare-card"><span>Suggested minimum</span><strong>{estimate ? `Rs ${estimate.suggested_min_fare}` : "Not estimated"}</strong><small>{estimate ? `${estimate.distance_km} km, ${estimate.duration_min} min` : "Select pickup/drop and estimate"}</small>{estimate && <PricingBreakdown estimate={estimate} />}</div>
            <label className="field">Offered fare<input type="number" value={offeredFare || ""} onChange={(event) => setOfferedFare(Number(event.target.value))} /></label>
            <div className="quick-actions"><button onClick={() => setOfferedFare((value) => value + 5)}>+ Rs 5</button><button onClick={() => setOfferedFare((value) => value + 10)}>+ Rs 10</button></div>
            <button className="primary" onClick={() => void createRide()}>Post Ride</button>
            {acceptedRide?.pickup_code && acceptedRide.status === "accepted" && (
              <div className="rider-code-card">
                <span>Share this pickup code with driver</span>
                <strong>{acceptedRide.pickup_code}</strong>
                <small>The driver must enter this code before the trip can start.</small>
              </div>
            )}
          </aside>
          <RiderRidePanel ride={acceptedRide} navigation={navigation} tracking={riderTracking} refreshTracking={refreshRiderTracking} cancelReason={cancelReason} setCancelReason={setCancelReason} cancelRide={cancelCurrentRide} />
        </section>
      )}

      {activeTab === "driver" && (
        <section className="workspace driver-workspace">
          <aside className="panel">
            <div className="panel-heading"><h2>Driver Verification</h2><span>{driverKycStatus}</span></div>
            <VehicleToggle selected={vehicleType} onChange={setVehicleType} />
            <div className="route-box"><div><label>Name</label><strong>Demo Driver</strong></div><div><label>Vehicle</label><strong>{vehicleType === "auto" ? "TS09 AB 1234" : "TS09 BK 4321"}</strong></div><div><label>UPI</label><strong>demo-driver@upi</strong></div></div>
            <button className="primary" onClick={() => void submitDriverVerification()}>Submit KYC Documents</button>
            <button onClick={() => void autoVerifyKyc()}>Auto Verify Documents</button>
            <button onClick={() => void refreshDriverVerification()}>Refresh Verification</button>
            {kycChecks.length > 0 && <KycCheckList checks={kycChecks} />}
          </aside>
          <RideBoard board={board} sort={sort} setSort={setSort} refreshBoard={refreshBoard} takeRide={takeRide} />
          <RideTools ride={acceptedRide} navigation={navigation} pickupCodeInput={pickupCodeInput} setPickupCodeInput={setPickupCodeInput} loadNavigation={loadNavigation} confirmPickupCode={confirmPickupCode} messages={messages} chatText={chatText} setChatText={setChatText} pingLocation={pingLocation} submitMessage={submitMessage} markPaidAndRated={markPaidAndRated} />
        </section>
      )}

      {activeTab === "admin" && (
        <section className="workspace admin-workspace">
          <aside className="panel">
            <div className="panel-heading"><h2>Controls</h2><span>Hyderabad</span></div>
            <button onClick={() => void toggleBike()}>{bikeEnabled ? "Disable Bike" : "Enable Bike"}</button>
            <button onClick={() => void saveAutoPricing()}>Save Auto Pricing</button>
            <button onClick={() => void refreshKycQueue()}>Refresh KYC Queue</button>
          </aside>
          <section className="panel wide-panel">
            <div className="panel-heading"><h2>Driver KYC Queue</h2><span>{kycQueue.length} drivers</span></div>
            <div className="ride-list">
              {kycQueue.map((driver) => (
                <article className="ride-card" key={driver.user_id}>
                  <div><span className="vehicle">{driver.kyc_status}</span><h3>{driver.display_name}</h3><p>{driver.vehicle_type} {driver.vehicle_number}</p><small>{driver.documents.map((doc) => `${doc.document_type}: ${doc.status}`).join(" | ") || "No documents"}</small></div>
                  <div className="card-actions"><button className="accept" onClick={() => void autoVerifyKyc(driver.user_id)}>Auto Verify</button><button onClick={() => void reviewKyc(driver.user_id, "approved")}>Approve</button><button onClick={() => void reviewKyc(driver.user_id, "rejected")}>Reject</button></div>
                </article>
              ))}
            </div>
          </section>
        </section>
      )}
    </main>
  );
}

function KycCheckList(props: { checks: KycVerificationResult["checks"] }) {
  return (
    <div className="kyc-check-list">
      {props.checks.map((check) => (
        <div className={`kyc-check ${check.status}`} key={`${check.source}-${check.name}`}>
          <span>{check.status}</span>
          <strong>{check.name.replaceAll("_", " ")}</strong>
          <small>{check.message}</small>
        </div>
      ))}
    </div>
  );
}

function PricingBreakdown(props: { estimate: FareEstimate }) {
  const breakdown = props.estimate.pricing_breakdown;
  if (!breakdown) return null;
  return <div className="price-breakdown"><div><span>Route</span><strong>{breakdown.route_source}</strong></div><div><span>Base</span><strong>Rs {breakdown.base_fare}</strong></div><div><span>Distance</span><strong>Rs {breakdown.distance_fare}</strong></div><div><span>Time</span><strong>Rs {breakdown.duration_fare}</strong></div><div><span>Traffic</span><strong>{breakdown.traffic_factor}x</strong></div><div><span>Weather</span><strong>{breakdown.weather_factor}x</strong></div><div><span>Demand</span><strong>{breakdown.demand_factor}x</strong></div><div><span>Time of day</span><strong>{breakdown.time_of_day_factor}x</strong></div><div><span>Applied</span><strong>{breakdown.applied_multiplier}x</strong></div><p>{breakdown.weather.label}; {breakdown.demand.open_ride_count} open rides nearby.</p>{breakdown.notes.map((note) => <p key={note}>{note}</p>)}</div>;
}

function ExactPickupControl(props: {
  pickup: Place;
  accuracyMeters: number | null;
  live: boolean;
  useGps: () => void;
  toggleLiveGps: () => void;
  updateCoordinate: (axis: "lat" | "lng", value: number) => void;
}) {
  return (
    <div className="exact-pickup">
      <div className="exact-pickup-header">
        <div><span>Current pickup point</span><strong>{props.pickup.lat.toFixed(6)}, {props.pickup.lng.toFixed(6)}</strong></div>
        <small>{props.accuracyMeters === null ? "Manual point" : `GPS accuracy ${Math.round(props.accuracyMeters)} m`}</small>
      </div>
      <div className="coordinate-grid">
        <label className="field">Latitude<input type="number" step="0.000001" value={props.pickup.lat} onChange={(event) => props.updateCoordinate("lat", Number(event.target.value))} /></label>
        <label className="field">Longitude<input type="number" step="0.000001" value={props.pickup.lng} onChange={(event) => props.updateCoordinate("lng", Number(event.target.value))} /></label>
      </div>
      <div className="quick-actions"><button onClick={props.useGps}>Refresh GPS</button><button className={props.live ? "selected" : ""} onClick={props.toggleLiveGps}>{props.live ? "Stop Live GPS" : "Live GPS"}</button></div>
      <a className="map-link" href={`https://www.google.com/maps?q=${props.pickup.lat},${props.pickup.lng}`} target="_blank" rel="noreferrer">Open pickup on map</a>
    </div>
  );
}

function PlacePicker(props: { label: string; query: string; setQuery: (value: string) => void; results: Place[]; search: (query: string) => void; select: (place: Place) => void }) {
  return <div className="place-picker"><label className="field">{props.label}<input value={props.query} onChange={(event) => { props.setQuery(event.target.value); void props.search(event.target.value); }} /></label>{props.results.length > 0 && <div className="suggestions">{props.results.map((place) => <button key={`${place.lat}-${place.lng}-${place.label}`} onClick={() => props.select(place)}>{place.label}</button>)}</div>}</div>;
}

function VehicleToggle(props: { selected: VehicleType; onChange: (value: VehicleType) => void }) {
  return <div className="segmented">{(["auto", "bike"] as const).map((type) => <button key={type} className={props.selected === type ? "selected" : ""} onClick={() => props.onChange(type)}>{type}</button>)}</div>;
}


function RiderRidePanel(props: {
  ride: RideRequest | null;
  navigation: RideNavigation | null;
  tracking: RiderTracking | null;
  refreshTracking: () => Promise<void>;
  cancelReason: string;
  setCancelReason: (reason: string) => void;
  cancelRide: () => Promise<void>;
}) {
  const canCancel = props.ride?.status === "open" || props.ride?.status === "accepted";
  return (
    <section className="panel board-panel">
      <div className="panel-heading">
        <h2>Your Ride</h2>
        <span>{props.ride ? props.ride.status : "none"}</span>
      </div>
      {!props.ride && <div className="empty">Post a ride to see rider controls here.</div>}
      {props.ride && (
        <div className="rider-ride-card">
          <span className="vehicle">{props.ride.vehicle_type}</span>
          <h3>Rs {props.ride.offered_fare}</h3>
          <p>{shortAddress(props.ride.pickup_address)} to {shortAddress(props.ride.destination_address)}</p>
          <small>{Number(props.ride.distance_km).toFixed(1)} km trip</small>
          {(props.ride.status === "accepted" || props.ride.status === "in_progress") && props.tracking && <RiderTrackingCard tracking={props.tracking} />}
          {props.ride.status === "accepted" && props.ride.pickup_code && (
            <div className="rider-code-card">
              <span>Share this pickup code with driver</span>
              <strong>{props.ride.pickup_code}</strong>
              <small>The driver must enter this code before the trip can start.</small>
            </div>
          )}
          {props.ride.status === "in_progress" && (
            <div className="route-stage">
              <span>Tracking Destination</span>
              <strong>{props.ride.destination_address}</strong>
              <small>{props.navigation?.phase === "to_drop" ? `${props.navigation.distance_km} km, ${props.navigation.duration_min} min remaining` : "Driver is on the way to drop location."}</small>
              {props.navigation?.maps_url && <a href={props.navigation.maps_url} target="_blank" rel="noreferrer">Open Destination Route</a>}
            </div>
          )}
          {props.ride.status === "cancelled" && (
            <div className="cancelled-box">
              <strong>Ride cancelled</strong>
              <small>{props.ride.cancel_reason}</small>
            </div>
          )}
          {props.ride.driver_id && props.ride.status !== "cancelled" && <button onClick={() => void props.refreshTracking()}>Refresh Tracking</button>}
          {canCancel && (
            <div className="cancel-box">
              <label className="field">Cancellation reason<input value={props.cancelReason} onChange={(event) => props.setCancelReason(event.target.value)} placeholder="Driver too far, wrong pickup, changed plans..." /></label>
              <button disabled={!props.cancelReason.trim()} onClick={() => void props.cancelRide()}>Cancel Ride</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}


function RiderTrackingCard(props: { tracking: RiderTracking }) {
  return (
    <div className="tracking-card">
      <span>{props.tracking.phase === "to_pickup" ? "Driver to pickup" : props.tracking.phase === "to_drop" ? "Tracking destination" : "Waiting"}</span>
      <strong>{props.tracking.eta_min !== undefined ? `${props.tracking.eta_min} min ETA` : "ETA pending"}</strong>
      <small>{props.tracking.distance_km !== undefined ? `${props.tracking.distance_km} km away` : props.tracking.message}</small>
      {props.tracking.driver && <small>Driver location: {props.tracking.driver.lat.toFixed(4)}, {props.tracking.driver.lng.toFixed(4)}</small>}
      {props.tracking.target && <small>Target: {shortAddress(props.tracking.target.address)}</small>}
      <div className="tracking-factors">
        <div><span>Traffic</span><strong>{props.tracking.traffic_factor ?? 1}x</strong></div>
        <div><span>Weather</span><strong>{props.tracking.weather_factor ?? 1}x</strong></div>
      </div>
      {props.tracking.weather && <small>{props.tracking.weather.label}</small>}
    </div>
  );
}

function RideBoard(props: { board: RideRequest[]; sort: SortMode; setSort: (sort: SortMode) => void; refreshBoard: () => Promise<void>; takeRide: (ride: RideRequest) => Promise<void> }) {
  return <section className="panel board-panel"><div className="panel-heading"><h2>Open Ride Board</h2><button onClick={() => void props.refreshBoard()}>Refresh</button></div><div className="toolbar">{(["distance", "fare", "recency"] as const).map((option) => <button key={option} className={props.sort === option ? "selected" : ""} onClick={() => props.setSort(option)}>{option}</button>)}</div><div className="ride-list">{props.board.length === 0 && <div className="empty">No open rides in range.</div>}{props.board.map((ride) => <article className="ride-card" key={ride.id}><div><span className="vehicle">{ride.vehicle_type}</span><h3>Rs {ride.offered_fare}</h3><p>{shortAddress(ride.pickup_address)} to {shortAddress(ride.destination_address)}</p><small>{Number(ride.distance_km).toFixed(1)} km trip{ride.distance_from_driver_km ? `, ${Number(ride.distance_from_driver_km).toFixed(1)} km away` : ""}</small></div><button className="accept" onClick={() => void props.takeRide(ride)}>Accept</button></article>)}</div></section>;
}

function RideTools(props: {
  ride: RideRequest | null;
  navigation: RideNavigation | null;
  pickupCodeInput: string;
  setPickupCodeInput: (code: string) => void;
  loadNavigation: () => Promise<void>;
  confirmPickupCode: () => Promise<void>;
  messages: string[];
  chatText: string;
  setChatText: (text: string) => void;
  pingLocation: () => Promise<void>;
  submitMessage: () => Promise<void>;
  markPaidAndRated: () => Promise<void>;
}) {
  const canConfirmPickup = props.ride?.status === "accepted";
  const canFinish = props.ride?.status === "in_progress";
  return (
    <aside className="panel">
      <div className="panel-heading">
        <h2>Active Ride</h2>
        <span>{props.ride ? props.ride.status : "none"}</span>
      </div>
      <div className="active-ride">
        <label>Ride ID</label>
        <strong>{props.ride ? props.ride.id.slice(0, 8) : "Accept a ride"}</strong>
        <small>
          {props.ride
            ? `${shortAddress(props.ride.pickup_address)} to ${shortAddress(props.ride.destination_address)}`
            : "After accepting, navigate to pickup first. Drop route unlocks after pickup code confirmation."}
        </small>
      </div>
      {props.navigation && (
        <div className="route-stage">
          <span>{props.navigation.phase === "to_pickup" ? "Stage 1: Route to Rider" : "Stage 2: Route to Drop"}</span>
          <strong>{props.navigation.destination.address}</strong>
          <small>{props.navigation.distance_km} km, {props.navigation.duration_min} min via {props.navigation.route_source}</small>
          <a href={props.navigation.maps_url} target="_blank" rel="noreferrer">Open Route</a>
          {props.navigation.pickup_code_required && (
            <div className="pickup-code">
              <label>Pickup verification</label>
              <strong>Ask rider for code</strong>
            </div>
          )}
        </div>
      )}
      <button disabled={!props.ride} onClick={() => void props.loadNavigation()}>Refresh Route</button>
      <label className="field">
        Enter pickup code
        <input disabled={!canConfirmPickup} value={props.pickupCodeInput} onChange={(event) => props.setPickupCodeInput(event.target.value)} />
      </label>
      <button disabled={!canConfirmPickup} className="primary" onClick={() => void props.confirmPickupCode()}>Confirm Pickup & Start Trip</button>
      <div className="quick-actions">
        <button disabled={!props.ride} onClick={() => void props.pingLocation()}>Send Location</button>
        <button disabled={!props.ride} onClick={() => alert("SOS sent with ride ID and live location")}>SOS</button>
      </div>
      <label className="field">
        Chat
        <input value={props.chatText} onChange={(event) => props.setChatText(event.target.value)} />
      </label>
      <button disabled={!props.ride} onClick={() => void props.submitMessage()}>Send Message</button>
      <button disabled={!canFinish} className="primary" onClick={() => void props.markPaidAndRated()}>Create UPI Payment + Rate</button>
      <div className="message-log">
        {props.messages.length === 0 ? <small>No ride messages yet.</small> : props.messages.map((message, index) => <p key={`${message}-${index}`}>{message}</p>)}
      </div>
    </aside>
  );
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function isInHyderabadServiceArea(point: Point) {
  return point.lat >= HYDERABAD_BOUNDS.south && point.lat <= HYDERABAD_BOUNDS.north && point.lng >= HYDERABAD_BOUNDS.west && point.lng <= HYDERABAD_BOUNDS.east;
}

function dedupePlaces(places: Place[]) {
  const seen = new Set<string>();
  return places.filter((place) => {
    const key = `${place.lat.toFixed(4)}:${place.lng.toFixed(4)}:${place.label.slice(0, 24)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function interpolate(start: Point, end: Point, ratio: number): Point {
  return { lat: start.lat + (end.lat - start.lat) * ratio, lng: start.lng + (end.lng - start.lng) * ratio };
}

function shortAddress(address: string) {
  return address.split(",").slice(0, 2).join(",");
}
