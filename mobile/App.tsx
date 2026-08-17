import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Location from "expo-location";
import {
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
  Image,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import MapView, { Marker, Region } from "react-native-maps";
import { io } from "socket.io-client";
import {
  AuthSession,
  FareEstimate,
  AdminSummary,
  KycDriver,
  PricingConfig,
  VehicleFlag,
  KycVerificationResult,
  Place,
  Point,
  RideNavigation,
  RideRequest,
  RiderTracking,
  SortMode,
  VehicleType,
  createApiClient
} from "./src/services/api";

const fallbackPickup: Place = { label: "Exact GPS pickup: 17.440100, 78.348900", lat: 17.4401, lng: 78.3489 };
const fallbackDrop: Place = { label: "Charminar, Hyderabad", lat: 17.3616, lng: 78.4747 };
const defaultBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? (Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://localhost:3000");

type Mode = "rider" | "driver" | "admin" | "settings";

export default function App() {
  const [mode, setMode] = useState<Mode>("rider");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loginPhone, setLoginPhone] = useState("+910000000001");
  const [apiBaseUrl, setApiBaseUrl] = useState(defaultBaseUrl);
  const [status, setStatus] = useState("Ready");
  const [loading, setLoading] = useState(false);
  const [vehicleType, setVehicleType] = useState<VehicleType>("auto");
  const [pickup, setPickup] = useState<Place>(fallbackPickup);
  const [pickupDraft, setPickupDraft] = useState<Point>(fallbackPickup);
  const [dropDraft, setDropDraft] = useState<Point>(fallbackDrop);
  const [pickupMapOpen, setPickupMapOpen] = useState(false);
  const [dropMapOpen, setDropMapOpen] = useState(false);
  const [pickupAccuracy, setPickupAccuracy] = useState<number | null>(null);
  const [drop, setDrop] = useState<Place>(fallbackDrop);
  const [dropQuery, setDropQuery] = useState(fallbackDrop.label);
  const [dropResults, setDropResults] = useState<Place[]>([]);
  const dropSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fare, setFare] = useState<FareEstimate | null>(null);
  const [offeredFare, setOfferedFare] = useState("");
  const [riderRide, setRiderRide] = useState<RideRequest | null>(null);
  const [riderTracking, setRiderTracking] = useState<RiderTracking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [driverKycStatus, setDriverKycStatus] = useState("pending");
  const [kycChecks, setKycChecks] = useState<KycVerificationResult["checks"]>([]);
  const [board, setBoard] = useState<RideRequest[]>([]);
  const [sort, setSort] = useState<SortMode>("distance");
  const [driverRide, setDriverRide] = useState<RideRequest | null>(null);
  const [navigation, setNavigation] = useState<RideNavigation | null>(null);
  const [pickupCode, setPickupCode] = useState("");
  const [driverLocation, setDriverLocation] = useState<Point>({ lat: 17.4521, lng: 78.3609 });
  const [kycQueue, setKycQueue] = useState<KycDriver[]>([]);
  const [adminSummary, setAdminSummary] = useState<AdminSummary | null>(null);
  const [liveRides, setLiveRides] = useState<RideRequest[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingConfig[]>([]);
  const [vehicleFlags, setVehicleFlags] = useState<VehicleFlag[]>([]);
  const [bikeEnabled, setBikeEnabled] = useState(true);

  const api = useMemo(() => createApiClient(apiBaseUrl, session?.access_token), [apiBaseUrl, session?.access_token]);

  useEffect(() => {
    if (!session) return;
    const socket = io(api.realtimeUrl, { transports: ["websocket"], auth: { token: session.access_token } });
    if (["driver", "admin"].includes(session.user.mode)) {
      socket.emit("board:subscribe", { region_code: "hyd", vehicle_type: "auto" });
      socket.emit("board:subscribe", { region_code: "hyd", vehicle_type: "bike" });
    }
    socket.on("ride_posted", (ride: RideRequest) => setBoard((current) => [ride, ...current.filter((item) => item.id !== ride.id)]));
    socket.on("ride_taken", ({ ride_id }: { ride_id: string }) => setBoard((current) => current.filter((ride) => ride.id !== ride_id)));
    socket.on("ride_location", (event: any) => setStatus(`Location update ${Number(event.lat ?? 0).toFixed(4)}, ${Number(event.lng ?? 0).toFixed(4)}`));
    return () => {
      socket.disconnect();
    };
  }, [api.realtimeUrl, session?.access_token, session?.user.mode]);

  useEffect(() => {
    if (mode !== "driver") return;
    void safeRun(() => refreshDriverVerification(), "Driver verification loaded", false);
    void safeRun(() => loadBoard(), "Board loaded", false);
  }, [api, mode, vehicleType, sort, driverLocation.lat, driverLocation.lng]);

  useEffect(() => {
    if (!riderRide?.driver_id || !["accepted", "in_progress"].includes(riderRide.status)) return;
    const timer = setInterval(() => void safeRun(() => refreshRiderTracking(riderRide.id), "Tracking updated"), 8000);
    return () => clearInterval(timer);
  }, [api, riderRide?.id, riderRide?.driver_id, riderRide?.status]);

  async function safeRun<T>(task: () => Promise<T>, success?: string, showAlert = true) {
    setLoading(true);
    try {
      const result = await task();
      if (success) setStatus(success);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      setStatus(message);
      if (showAlert) Alert.alert("Action failed", message);
      return undefined;
    } finally {
      setLoading(false);
    }
  }

  async function loginAs(nextMode: "rider" | "driver" | "admin") {
    const phone = nextMode === "admin" ? "+919999999999" : loginPhone;
    await api.startOtp(phone);
    const result = await api.verifyOtp({ phone, code: "123456", mode: nextMode, display_name: nextMode === "admin" ? "Ops Admin" : nextMode === "driver" ? "Prototype Driver" : "Prototype Rider" });
    setSession(result);
    setMode(nextMode === "admin" ? "admin" : nextMode);
    setStatus(`Signed in as ${nextMode}`);
  }

  async function useExactGpsPickup() {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      setStatus("GPS permission was not granted");
      return;
    }
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
    const point = { lat: position.coords.latitude, lng: position.coords.longitude };
    const label = await api.reverseGeocode(point);
    setPickup({ ...point, label });
    setPickupDraft(point);
    setPickupAccuracy(position.coords.accuracy ?? null);
    setFare(null);
    setPickupMapOpen(false);
    setStatus(`Pickup set within ${Math.round(position.coords.accuracy ?? 0)} m`);
  }

  async function searchDrop(query: string) {
    const term = query.trim();
    if (term.length < 2) {
      setDropResults([]);
      return;
    }
    const places = await api.geocode(term, pickup);
    setDropResults(places.slice(0, 6));
    if (places.length === 0) setStatus("No Telangana matching locations found yet");
  }

  function queueDropSearch(query: string) {
    setDropQuery(query);
    if (dropSearchTimer.current) clearTimeout(dropSearchTimer.current);
    if (query.trim().length < 2) {
      setDropResults([]);
      return;
    }
    dropSearchTimer.current = setTimeout(() => {
      void safeRun(() => searchDrop(query), undefined, false);
    }, 450);
  }

  async function estimateTrip(nextVehicle = vehicleType) {
    setVehicleType(nextVehicle);
    if (!validateTrip()) return;
    const result = await api.estimateFare({ pickup, destination: drop, vehicle_type: nextVehicle, region_code: "hyd" });
    setFare(result);
    setOfferedFare(String(result.suggested_min_fare));
  }

  async function postTrip() {
    if (!validateTrip()) return;
    const currentFare = fare ?? await api.estimateFare({ pickup, destination: drop, vehicle_type: vehicleType, region_code: "hyd" });
    const ride = await api.postRide({
      rider_id: session?.user.id ?? "",
      pickup,
      destination: drop,
      pickup_address: pickup.label,
      destination_address: drop.label,
      vehicle_type: vehicleType,
      offered_fare: Number(offeredFare || currentFare.suggested_min_fare),
      region_code: "hyd"
    });
    setRiderRide(ride);
    setRiderTracking(null);
    setStatus(`Ride posted at Rs ${ride.offered_fare}`);
  }

  async function refreshRiderTracking(rideId = riderRide?.id) {
    if (!rideId) return;
    const ride = await api.fetchRiderRide(rideId, session?.user.id ?? "");
    const tracking = await api.fetchRiderTracking(rideId, session?.user.id ?? "");
    setRiderRide(ride);
    setRiderTracking(tracking);
  }

  async function cancelRiderRide() {
    if (!riderRide) return;
    const ride = await api.cancelRide(riderRide.id, session?.user.id ?? "", cancelReason);
    setRiderRide(ride);
    setRiderTracking(null);
    setCancelReason("");
  }

  async function submitDriverKyc() {
    await api.upsertProfile({
      phone: session?.user.phone ?? "+910000000002",
      display_name: session?.user.display_name ?? "Prototype Driver",
      mode: "driver",
      vehicle_type: vehicleType,
      vehicle_number: vehicleType === "auto" ? "TS09 AB 1234" : "TS09 BK 4321",
      linked_upi_id: "demo-driver@upi"
    });
    const docs = vehicleType === "auto" ? ["driving_license", "permit", "insurance"] : ["driving_license", "government_id"];
    for (const document_type of docs) {
      await api.uploadKycDocument({ document_type, storage_url: `demo://${document_type}.jpg` });
    }
    const result = await api.verifyDriverDocuments(session?.user.id ?? "");
    setDriverKycStatus(result.kyc_status);
    setKycChecks(result.checks);
  }

  async function refreshDriverVerification() {
    const result = await api.getDriverVerification(session?.user.id ?? "");
    setDriverKycStatus(result.kyc_status ?? "pending");
  }

  async function loadBoard() {
    const rides = await api.fetchBoard({ lat: driverLocation.lat, lng: driverLocation.lng, vehicle_type: vehicleType, region_code: "hyd", sort });
    setBoard(rides);
  }

  async function acceptOpenRide(ride: RideRequest) {
    const result = await api.acceptRide(ride.id, session?.user.id ?? "");
    if ("conflict" in result) {
      await loadBoard();
      setStatus("Another driver already accepted this ride");
      return;
    }
    setDriverRide(result);
    const riderView = await api.fetchRiderRide(result.id, session?.user.id ?? "");
    setRiderRide(riderView);
    await sendDriverLocation(result.id);
    await loadNavigation(result.id);
  }

  async function loadNavigation(rideId = driverRide?.id) {
    if (!rideId) return;
    const nav = await api.fetchNavigation(rideId, driverLocation.lat, driverLocation.lng);
    setNavigation(nav);
  }

  async function sendDriverLocation(rideId = driverRide?.id) {
    if (!rideId) return;
    const target = driverRide?.status === "in_progress" ? drop : pickup;
    const next = moveToward(driverLocation, target, 0.28);
    setDriverLocation(next);
    await api.sendLocation(rideId, session?.user.id ?? "", next);
    if (riderRide?.id === rideId) await refreshRiderTracking(rideId);
  }

  async function confirmPickup() {
    if (!driverRide) return;
    const ride = await api.confirmPickup(driverRide.id, session?.user.id ?? "", pickupCode.trim());
    setDriverRide(ride);
    const riderView = await api.fetchRiderRide(ride.id, session?.user.id ?? "");
    setRiderRide(riderView);
    setPickupCode("");
    await loadNavigation(ride.id);
    await refreshRiderTracking(ride.id);
  }

  async function finishPaymentAndRating() {
    const ride = riderRide ?? driverRide;
    if (!ride) return;
    const payment = await api.createUpiIntent({ ride_id: ride.id, amount: Number(ride.offered_fare) });
    if (payment.upi_uri) {
      void Linking.openURL(payment.upi_uri).catch(() => undefined);
    }
    await api.confirmPayment(payment.id);
    if (ride.driver_id) {
      await api.createRating({ ride_id: ride.id, reviewee_id: ride.driver_id, stars: 5, comment: "Good ride" });
    }
    await refreshRiderTracking(ride.id);
  }

  async function loadKycQueue() {
    const queue = await api.fetchKycQueue();
    setKycQueue(queue);
  }

  async function loadAdminDashboard() {
    const [summary, queue, flags, pricing, rides] = await Promise.all([
      api.fetchAdminSummary(),
      api.fetchKycQueue(),
      api.fetchVehicleFlags(),
      api.fetchPricingConfig(),
      api.fetchBoard({ lat: driverLocation.lat, lng: driverLocation.lng, vehicle_type: vehicleType, region_code: "hyd", sort: "recency" })
    ]);
    setAdminSummary(summary);
    setKycQueue(queue);
    setVehicleFlags(flags);
    setPricingConfig(pricing);
    setLiveRides(rides);
    setBikeEnabled(Boolean(flags.find((flag) => flag.region_code === "hyd" && flag.vehicle_type === "bike")?.enabled ?? bikeEnabled));
  }

  async function toggleBike() {
    const next = !bikeEnabled;
    await api.updateVehicleFlag({ region_code: "hyd", vehicle_type: "bike", enabled: next, board_radius_km: 5 });
    setBikeEnabled(next);
    await loadAdminDashboard();
  }

  async function saveDefaultPricing() {
    await api.updatePricing({ region_code: "hyd", vehicle_type: "auto", base_fare: 25, per_km_rate: 13, per_min_rate: 1, platform_fee: 5 });
    await api.updatePricing({ region_code: "hyd", vehicle_type: "bike", base_fare: 15, per_km_rate: 6, per_min_rate: 0.5, platform_fee: 5 });
    await loadAdminDashboard();
  }

  function validateTrip() {
    if (!Number.isFinite(pickup.lat) || !Number.isFinite(pickup.lng) || !Number.isFinite(drop.lat) || !Number.isFinite(drop.lng)) {
      setStatus("Pickup and drop coordinates are required");
      return false;
    }
    return true;
  }

  if (!session) {
    return <LoginScreen apiBaseUrl={apiBaseUrl} setApiBaseUrl={setApiBaseUrl} phone={loginPhone} setPhone={setLoginPhone} loginAs={(nextMode) => void safeRun(() => loginAs(nextMode), "Signed in")} testHealth={() => void safeRun(() => api.health(), "Backend is reachable")} />;
  }

  const visibleModes: Mode[] = session.user.mode === "admin" ? ["admin", "settings"] : [session.user.mode, "settings"];

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <View style={styles.brand}>
          <Image source={require("./assets/logo.png")} style={styles.logo} />
          <View>
            <Text style={styles.eyebrow}>Hyderabad rides</Text>
            <Text style={styles.title}>HyRide</Text>
          </View>
        </View>
        {loading ? <ActivityIndicator /> : <Text style={styles.status}>{status}</Text>}
      </View>
      <View style={styles.tabs}>
        {visibleModes.map((item) => (
          <TouchableOpacity key={item} style={[styles.tab, mode === item && styles.activeTab]} onPress={() => setMode(item)}>
            <Text style={[styles.tabText, mode === item && styles.activeTabText]}>{item}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {mode === "rider" && (
        <RiderScreen
          pickup={pickup}
          pickupAccuracy={pickupAccuracy}
          pickupDraft={pickupDraft}
          dropDraft={dropDraft}
          pickupMapOpen={pickupMapOpen}
          dropMapOpen={dropMapOpen}
          drop={drop}
          dropQuery={dropQuery}
          dropResults={dropResults}
          vehicleType={vehicleType}
          fare={fare}
          offeredFare={offeredFare}
          riderRide={riderRide}
          tracking={riderTracking}
          cancelReason={cancelReason}
          setVehicleType={setVehicleType}
          setOfferedFare={setOfferedFare}
          setCancelReason={setCancelReason}
          useExactGpsPickup={() => void safeRun(useExactGpsPickup)}
          updatePickup={(point) => {
            setPickupDraft(point);
            setPickup({ ...point, label: `Exact pickup: ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` });
            setPickupAccuracy(null);
            setFare(null);
          }}
          updatePickupDraft={setPickupDraft}
          updateDropDraft={setDropDraft}
          openPickupMap={() => {
            setPickupDraft(pickup);
            setPickupMapOpen(true);
          }}
          closePickupMap={() => setPickupMapOpen(false)}
          openDropMap={() => {
            setDropDraft(drop);
            setDropMapOpen(true);
          }}
          closeDropMap={() => setDropMapOpen(false)}
          confirmMapPickup={() => {
            void safeRun(async () => {
              const label = await api.reverseGeocode(pickupDraft);
              setPickup({ ...pickupDraft, label });
              setPickupAccuracy(null);
              setFare(null);
              setPickupMapOpen(false);
            }, "Pickup location selected from map");
          }}
          confirmMapDrop={() => {
            void safeRun(async () => {
              const label = await api.reverseGeocode(dropDraft);
              const place = { ...dropDraft, label };
              setDrop(place);
              setDropQuery(label);
              setDropResults([]);
              setFare(null);
              setDropMapOpen(false);
            }, "Drop location selected from map");
          }}
          searchDrop={queueDropSearch}
          selectDrop={(place) => {
            setDrop(place);
            setDropQuery(place.label);
            setDropResults([]);
            setFare(null);
          }}
          estimateTrip={(type) => void safeRun(() => estimateTrip(type), "Fare estimated")}
          postTrip={() => void safeRun(postTrip)}
          cancelRide={() => void safeRun(cancelRiderRide, "Ride cancelled")}
          refreshTracking={() => void safeRun(() => refreshRiderTracking(), "Tracking refreshed")}
          completePayment={() => void safeRun(finishPaymentAndRating, "Sandbox payment confirmed and rating recorded")}
        />
      )}
      {mode === "driver" && (
        <DriverScreen
          vehicleType={vehicleType}
          sort={sort}
          kycStatus={driverKycStatus}
          kycChecks={kycChecks}
          board={board}
          activeRide={driverRide}
          navigation={navigation}
          pickupCode={pickupCode}
          setVehicleType={setVehicleType}
          setSort={setSort}
          setPickupCode={setPickupCode}
          submitKyc={() => void safeRun(submitDriverKyc, "Driver verified")}
          refreshBoard={() => void safeRun(loadBoard, "Board refreshed")}
          acceptRide={(ride) => void safeRun(() => acceptOpenRide(ride), "Ride accepted")}
          sendLocation={() => void safeRun(() => sendDriverLocation(), "Driver location sent")}
          loadNavigation={() => void safeRun(() => loadNavigation(), "Route refreshed")}
          confirmPickup={() => void safeRun(confirmPickup, "Pickup confirmed")}
          openRoute={() => navigation?.maps_url && Linking.openURL(navigation.maps_url)}
        />
      )}
      {mode === "admin" && (
        <AdminScreen
          kycQueue={kycQueue}
          bikeEnabled={bikeEnabled}
          summary={adminSummary}
          liveRides={liveRides}
          pricingConfig={pricingConfig}
          vehicleFlags={vehicleFlags}
          loadDashboard={() => void safeRun(loadAdminDashboard, "Admin dashboard loaded")}
          toggleBike={() => void safeRun(toggleBike, `Bike ${bikeEnabled ? "disabled" : "enabled"}`)}
          saveDefaultPricing={() => void safeRun(saveDefaultPricing, "Default pricing saved")}
          autoVerify={(driver) => void safeRun(async () => {
            await api.verifyDriverDocuments(driver.user_id);
            await loadAdminDashboard();
          }, "Driver auto verified")}
          reviewKyc={(driver, next) => void safeRun(async () => {
            await api.reviewKyc(driver.user_id, next);
            await loadAdminDashboard();
          }, `Driver ${next}`)}
        />
      )}
      {mode === "settings" && <SettingsScreen session={session} logout={() => setSession(null)} apiBaseUrl={apiBaseUrl} setApiBaseUrl={setApiBaseUrl} testHealth={() => void safeRun(() => api.health(), "Backend is reachable")} />}
    </SafeAreaView>
  );
}

function LoginScreen(props: {
  apiBaseUrl: string;
  setApiBaseUrl: (value: string) => void;
  phone: string;
  setPhone: (value: string) => void;
  loginAs: (mode: "rider" | "driver" | "admin") => void;
  testHealth: () => void;
}) {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.loginBrand}>
          <Image source={require("./assets/logo.png")} style={styles.loginLogo} />
          <Text style={styles.title}>HyRide</Text>
          <Text style={styles.small}>Your Ride, Our City</Text>
        </View>
        <Section title="Sign In">
          <Text style={styles.body}>Prototype OTP uses code 123456. Use admin mode only for operations testing.</Text>
          <TextInput style={styles.input} autoCapitalize="none" keyboardType="phone-pad" value={props.phone} onChangeText={props.setPhone} placeholder="Phone number" />
          <View style={styles.grid2}>
            <TouchableOpacity style={styles.primaryButton} onPress={() => props.loginAs("rider")}><Text style={styles.primaryText}>Rider Login</Text></TouchableOpacity>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => props.loginAs("driver")}><Text style={styles.secondaryText}>Driver Login</Text></TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => props.loginAs("admin")}><Text style={styles.secondaryText}>Admin Login</Text></TouchableOpacity>
        </Section>
        <Section title="Backend">
          <TextInput style={styles.input} autoCapitalize="none" value={props.apiBaseUrl} onChangeText={props.setApiBaseUrl} />
          <TouchableOpacity style={styles.primaryButton} onPress={props.testHealth}><Text style={styles.primaryText}>Test Backend</Text></TouchableOpacity>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function RiderScreen(props: {
  pickup: Place;
  pickupAccuracy: number | null;
  pickupDraft: Point;
  dropDraft: Point;
  pickupMapOpen: boolean;
  dropMapOpen: boolean;
  drop: Place;
  dropQuery: string;
  dropResults: Place[];
  vehicleType: VehicleType;
  fare: FareEstimate | null;
  offeredFare: string;
  riderRide: RideRequest | null;
  tracking: RiderTracking | null;
  cancelReason: string;
  setVehicleType: (type: VehicleType) => void;
  setOfferedFare: (value: string) => void;
  setCancelReason: (value: string) => void;
  useExactGpsPickup: () => void;
  updatePickup: (point: Point) => void;
  updatePickupDraft: (point: Point) => void;
  updateDropDraft: (point: Point) => void;
  openPickupMap: () => void;
  closePickupMap: () => void;
  openDropMap: () => void;
  closeDropMap: () => void;
  confirmMapPickup: () => void;
  confirmMapDrop: () => void;
  searchDrop: (query: string) => void;
  selectDrop: (place: Place) => void;
  estimateTrip: (type?: VehicleType) => void;
  postTrip: () => void;
  cancelRide: () => void;
  refreshTracking: () => void;
  completePayment: () => void;
}) {
  const ride = props.riderRide;
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <LocationMapModal visible={props.pickupMapOpen} title="Select Pickup" draft={props.pickupDraft} updateDraft={props.updatePickupDraft} confirm={props.confirmMapPickup} close={props.closePickupMap} />
      <LocationMapModal visible={props.dropMapOpen} title="Select Drop" draft={props.dropDraft} updateDraft={props.updateDropDraft} confirm={props.confirmMapDrop} close={props.closeDropMap} />
      <Section title="Pickup">
        <Metric label="Pickup locality" value={shortAddress(props.pickup.label)} />
        <Text style={styles.small}>{props.pickup.lat.toFixed(6)}, {props.pickup.lng.toFixed(6)}{props.pickupAccuracy === null ? "" : `, accuracy ${Math.round(props.pickupAccuracy)} m`}</Text>
        <View style={styles.grid2}>
          <TouchableOpacity style={styles.primaryButton} onPress={props.useExactGpsPickup}><Text style={styles.primaryText}>Use Current GPS</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondaryButton} onPress={props.openPickupMap}><Text style={styles.secondaryText}>Select on Map</Text></TouchableOpacity>
        </View>
      </Section>
      <Section title="Drop">
        <Metric label="Selected drop" value={shortAddress(props.drop.label)} />
        <View style={styles.grid2}>
          <TextInput style={[styles.input, styles.flexInput]} value={props.dropQuery} onChangeText={props.searchDrop} placeholder="Search drop near pickup" />
          <TouchableOpacity style={styles.secondaryButton} onPress={props.openDropMap}><Text style={styles.secondaryText}>Select on Map</Text></TouchableOpacity>
        </View>
        {props.dropResults.map((place) => (
          <TouchableOpacity key={`${place.lat}-${place.lng}-${place.label}`} style={styles.result} onPress={() => props.selectDrop(place)}>
            <Text style={styles.resultTitle}>{shortAddress(place.label)}</Text>
            <Text style={styles.small}>{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</Text>
          </TouchableOpacity>
        ))}
      </Section>
      <Section title="Fare & Offer">
        <Segmented options={["auto", "bike"]} selected={props.vehicleType} onSelect={(type) => {
          props.setVehicleType(type as VehicleType);
          props.estimateTrip(type as VehicleType);
        }} />
        <TouchableOpacity style={styles.primaryButton} onPress={() => props.estimateTrip()}><Text style={styles.primaryText}>Estimate Fare</Text></TouchableOpacity>
        {props.fare && (
          <View style={styles.successBox}>
            <Metric label="Suggested minimum" value={`Rs ${props.fare.suggested_min_fare}`} />
            <Text style={styles.small}>{props.fare.distance_km} km, {props.fare.duration_min} min, weather {props.fare.pricing_breakdown?.weather_factor ?? 1}x</Text>
          </View>
        )}
        <TextInput style={styles.input} keyboardType="numeric" value={props.offeredFare} onChangeText={props.setOfferedFare} placeholder="Offered fare" />
        <View style={styles.grid2}>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => props.setOfferedFare(String(Number(props.offeredFare || 0) + 5))}><Text style={styles.secondaryText}>+ Rs 5</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => props.setOfferedFare(String(Number(props.offeredFare || 0) + 10))}><Text style={styles.secondaryText}>+ Rs 10</Text></TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.primaryButton} onPress={props.postTrip}><Text style={styles.primaryText}>Post Ride</Text></TouchableOpacity>
      </Section>
      {ride && (
        <Section title="Your Ride">
          <Metric label="Status" value={ride.status} />
          <Metric label="Offer" value={`Rs ${ride.offered_fare}`} />
          {ride.pickup_code && ride.status === "accepted" && <View style={styles.warningBox}><Text style={styles.helper}>Share pickup code with driver</Text><Text style={styles.code}>{ride.pickup_code}</Text></View>}
          {props.tracking && <TrackingCard tracking={props.tracking} />}
          {ride.driver_id && ride.status !== "cancelled" && <TouchableOpacity style={styles.secondaryButton} onPress={props.refreshTracking}><Text style={styles.secondaryText}>Refresh Tracking</Text></TouchableOpacity>}
          {["open", "accepted"].includes(ride.status) && (
            <>
              <TextInput style={styles.input} value={props.cancelReason} onChangeText={props.setCancelReason} placeholder="Cancellation reason" />
              <TouchableOpacity style={styles.dangerButton} disabled={!props.cancelReason.trim()} onPress={props.cancelRide}><Text style={styles.primaryText}>Cancel Ride</Text></TouchableOpacity>
            </>
          )}
          {ride.status === "in_progress" && <TouchableOpacity style={styles.primaryButton} onPress={props.completePayment}><Text style={styles.primaryText}>Create UPI Payment + Rate</Text></TouchableOpacity>}
        </Section>
      )}
    </ScrollView>
  );
}

function LocationMapModal(props: { visible: boolean; title: string; draft: Point; updateDraft: (point: Point) => void; confirm: () => void; close: () => void }) {
  const region: Region = {
    latitude: props.draft.lat,
    longitude: props.draft.lng,
    latitudeDelta: 0.015,
    longitudeDelta: 0.015
  };
  return (
    <Modal visible={props.visible} animationType="slide" onRequestClose={props.close}>
      <SafeAreaView style={styles.modalRoot}>
        <View style={styles.modalHeader}>
          <Text style={styles.sectionTitle}>{props.title}</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={props.close}><Text style={styles.secondaryText}>Close</Text></TouchableOpacity>
        </View>
        <MapView
          style={styles.fullMap}
          initialRegion={region}
          region={region}
          showsUserLocation
          showsMyLocationButton
          onPress={(event) => props.updateDraft({ lat: event.nativeEvent.coordinate.latitude, lng: event.nativeEvent.coordinate.longitude })}
        >
          <Marker
            draggable
            coordinate={{ latitude: props.draft.lat, longitude: props.draft.lng }}
            title={props.title}
            description="Drag or tap the map, then confirm"
            onDragEnd={(event) => props.updateDraft({ lat: event.nativeEvent.coordinate.latitude, lng: event.nativeEvent.coordinate.longitude })}
          />
        </MapView>
        <View style={styles.modalFooter}>
          <Text style={styles.helper}>Selected point</Text>
          <Text style={styles.body}>{props.draft.lat.toFixed(6)}, {props.draft.lng.toFixed(6)}</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={props.confirm}><Text style={styles.primaryText}>Confirm Location</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function DriverScreen(props: {
  vehicleType: VehicleType;
  sort: SortMode;
  kycStatus: string;
  kycChecks: KycVerificationResult["checks"];
  board: RideRequest[];
  activeRide: RideRequest | null;
  navigation: RideNavigation | null;
  pickupCode: string;
  setVehicleType: (type: VehicleType) => void;
  setSort: (sort: SortMode) => void;
  setPickupCode: (code: string) => void;
  submitKyc: () => void;
  refreshBoard: () => void;
  acceptRide: (ride: RideRequest) => void;
  sendLocation: () => void;
  loadNavigation: () => void;
  confirmPickup: () => void;
  openRoute: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Section title="Driver Verification">
        <Metric label="KYC status" value={props.kycStatus} />
        <Segmented options={["auto", "bike"]} selected={props.vehicleType} onSelect={(type) => props.setVehicleType(type as VehicleType)} />
        <TouchableOpacity style={styles.primaryButton} onPress={props.submitKyc}><Text style={styles.primaryText}>Submit & Auto Verify Docs</Text></TouchableOpacity>
        {props.kycChecks.map((check) => <CheckRow key={`${check.source}-${check.name}`} check={check} />)}
      </Section>
      <Section title="Open Ride Board">
        <Segmented options={["distance", "fare", "recency"]} selected={props.sort} onSelect={(sort) => props.setSort(sort as SortMode)} />
        <TouchableOpacity style={styles.secondaryButton} onPress={props.refreshBoard}><Text style={styles.secondaryText}>Refresh Board</Text></TouchableOpacity>
        {props.board.map((ride) => (
          <View style={styles.card} key={ride.id}>
            <Metric label={`${ride.vehicle_type} offer`} value={`Rs ${ride.offered_fare}`} />
            <Text style={styles.body}>{shortAddress(ride.pickup_address)} to {shortAddress(ride.destination_address)}</Text>
            <Text style={styles.small}>{Number(ride.distance_km).toFixed(1)} km trip{ride.distance_from_driver_km ? `, ${Number(ride.distance_from_driver_km).toFixed(1)} km away` : ""}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => props.acceptRide(ride)}><Text style={styles.primaryText}>Accept</Text></TouchableOpacity>
          </View>
        ))}
        {props.board.length === 0 && <Text style={styles.empty}>No open rides nearby.</Text>}
      </Section>
      {props.activeRide && (
        <Section title="Active Ride">
          <Metric label="Status" value={props.activeRide.status} />
          {props.navigation && (
            <View style={styles.infoBox}>
              <Text style={styles.helper}>{props.navigation.phase === "to_pickup" ? "Route to rider" : "Route to drop"}</Text>
              <Text style={styles.body}>{shortAddress(props.navigation.destination.address)}</Text>
              <Text style={styles.small}>{props.navigation.distance_km} km, {props.navigation.duration_min} min via {props.navigation.route_source}</Text>
            </View>
          )}
          <View style={styles.grid2}>
            <TouchableOpacity style={styles.secondaryButton} onPress={props.loadNavigation}><Text style={styles.secondaryText}>Refresh Route</Text></TouchableOpacity>
            <TouchableOpacity style={styles.secondaryButton} onPress={props.openRoute}><Text style={styles.secondaryText}>Open Maps</Text></TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.secondaryButton} onPress={props.sendLocation}><Text style={styles.secondaryText}>Send Driver Location</Text></TouchableOpacity>
          {props.activeRide.status === "accepted" && (
            <>
              <TextInput style={styles.input} value={props.pickupCode} onChangeText={props.setPickupCode} placeholder="Enter rider pickup code" />
              <TouchableOpacity style={styles.primaryButton} onPress={props.confirmPickup}><Text style={styles.primaryText}>Confirm Pickup & Start Trip</Text></TouchableOpacity>
            </>
          )}
        </Section>
      )}
    </ScrollView>
  );
}

function AdminScreen(props: {
  kycQueue: KycDriver[];
  summary: AdminSummary | null;
  liveRides: RideRequest[];
  pricingConfig: PricingConfig[];
  vehicleFlags: VehicleFlag[];
  bikeEnabled: boolean;
  loadDashboard: () => void;
  toggleBike: () => void;
  saveDefaultPricing: () => void;
  autoVerify: (driver: KycDriver) => void;
  reviewKyc: (driver: KycDriver, status: "approved" | "rejected") => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Section title="Operations">
        <TouchableOpacity style={styles.primaryButton} onPress={props.loadDashboard}><Text style={styles.primaryText}>Refresh Admin Dashboard</Text></TouchableOpacity>
        <View style={styles.grid2}>
          <TouchableOpacity style={styles.secondaryButton} onPress={props.toggleBike}><Text style={styles.secondaryText}>{props.bikeEnabled ? "Disable Bike" : "Enable Bike"}</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondaryButton} onPress={props.saveDefaultPricing}><Text style={styles.secondaryText}>Save Default Pricing</Text></TouchableOpacity>
        </View>
      </Section>
      {props.summary && (
        <Section title="Marketplace Summary">
          <View style={styles.grid2}><Metric label="Pending KYC" value={String(props.summary.pending_kyc)} /><Metric label="Approved drivers" value={String(props.summary.approved_drivers)} /></View>
          <View style={styles.grid2}><Metric label="Open rides" value={String(props.summary.open_rides)} /><Metric label="Active rides" value={String(props.summary.active_rides)} /></View>
          <Metric label="Rides in 24h" value={String(props.summary.rides_24h)} />
        </Section>
      )}
      <Section title="Driver KYC Queue">
        {props.kycQueue.map((driver) => (
          <View style={styles.card} key={driver.user_id}>
            <Metric label={driver.display_name} value={driver.kyc_status} />
            <Text style={styles.body}>{driver.vehicle_type} {driver.vehicle_number}</Text>
            <Text style={styles.small}>{driver.documents.map((doc) => `${doc.document_type}: ${doc.status}`).join(" | ") || "No documents"}</Text>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => props.autoVerify(driver)}><Text style={styles.secondaryText}>Auto Verify</Text></TouchableOpacity>
            <View style={styles.grid2}>
              <TouchableOpacity style={styles.primaryButton} onPress={() => props.reviewKyc(driver, "approved")}><Text style={styles.primaryText}>Approve</Text></TouchableOpacity>
              <TouchableOpacity style={styles.dangerButton} onPress={() => props.reviewKyc(driver, "rejected")}><Text style={styles.primaryText}>Reject</Text></TouchableOpacity>
            </View>
          </View>
        ))}
        {props.kycQueue.length === 0 && <Text style={styles.empty}>No pending KYC records.</Text>}
      </Section>
      <Section title="Pricing">
        {props.pricingConfig.map((row) => <Text style={styles.body} key={`${row.region_code}-${row.vehicle_type}`}>{row.region_code} {row.vehicle_type}: base Rs {row.base_fare}, km Rs {row.per_km_rate}, min Rs {row.per_min_rate}, fee Rs {row.platform_fee}</Text>)}
      </Section>
      <Section title="Vehicle Flags">
        {props.vehicleFlags.map((flag) => <Text style={styles.body} key={`${flag.region_code}-${flag.vehicle_type}`}>{flag.region_code} {flag.vehicle_type}: {flag.enabled ? "enabled" : "disabled"}, radius {flag.board_radius_km} km</Text>)}
      </Section>
      <Section title="Open Ride Monitor">
        {props.liveRides.map((ride) => <Text style={styles.body} key={ride.id}>{ride.status} {ride.vehicle_type} Rs {ride.offered_fare}: {shortAddress(ride.pickup_address)} to {shortAddress(ride.destination_address)}</Text>)}
        {props.liveRides.length === 0 && <Text style={styles.empty}>No open rides loaded.</Text>}
      </Section>
    </ScrollView>
  );
}

function SettingsScreen(props: { session: AuthSession; logout: () => void; apiBaseUrl: string; setApiBaseUrl: (value: string) => void; testHealth: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Section title="Backend">
        <Text style={styles.helper}>Use your computer LAN IP when testing on a real phone, for example http://192.168.1.28:3000.</Text>
        <TextInput style={styles.input} autoCapitalize="none" value={props.apiBaseUrl} onChangeText={props.setApiBaseUrl} />
        <TouchableOpacity style={styles.primaryButton} onPress={props.testHealth}><Text style={styles.primaryText}>Test Backend</Text></TouchableOpacity>
      </Section>
      <Section title="Deploy Readiness">
        <Text style={styles.body}>Expo app, backend API contract, Socket.io live board, GPS pickup, KYC verification, fare estimate, accept, pickup code, tracking, payment intent, rating, and admin controls are wired.</Text>
      </Section>
    </ScrollView>
  );
}

function Section(props: { title: string; children: React.ReactNode }) {
  return <View style={styles.section}><Text style={styles.sectionTitle}>{props.title}</Text>{props.children}</View>;
}

function Metric(props: { label: string; value: string }) {
  return <View style={styles.metric}><Text style={styles.metricLabel}>{props.label}</Text><Text style={styles.metricValue}>{props.value}</Text></View>;
}

function Segmented(props: { options: string[]; selected: string; onSelect: (value: string) => void }) {
  return <View style={styles.segmented}>{props.options.map((option) => <TouchableOpacity key={option} style={[styles.segment, props.selected === option && styles.segmentActive]} onPress={() => props.onSelect(option)}><Text style={[styles.segmentText, props.selected === option && styles.segmentActiveText]}>{option}</Text></TouchableOpacity>)}</View>;
}

function CheckRow(props: { check: KycVerificationResult["checks"][number] }) {
  const passed = props.check.status === "passed";
  const failed = props.check.status === "failed";
  return <View style={[styles.checkRow, passed && styles.checkPassed, failed && styles.checkFailed]}><Text style={styles.checkStatus}>{props.check.status}</Text><Text style={styles.body}>{props.check.name.replace(/_/g, " ")}</Text><Text style={styles.small}>{props.check.message}</Text></View>;
}

function TrackingCard(props: { tracking: RiderTracking }) {
  return (
    <View style={styles.successBox}>
      <Metric label={props.tracking.phase === "to_pickup" ? "Driver to pickup" : "Trip to drop"} value={props.tracking.eta_min === undefined ? "ETA pending" : `${props.tracking.eta_min} min`} />
      <Text style={styles.small}>{props.tracking.distance_km ?? "-"} km, traffic {props.tracking.traffic_factor ?? 1}x, weather {props.tracking.weather_factor ?? 1}x</Text>
      <Text style={styles.small}>{props.tracking.weather?.label ?? props.tracking.message}</Text>
    </View>
  );
}

function moveToward(start: Point, target: Point, ratio: number): Point {
  return { lat: start.lat + (target.lat - start.lat) * ratio, lng: start.lng + (target.lng - start.lng) * ratio };
}

function shortAddress(address: string) {
  return address.split(",").slice(0, 2).join(", ");
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#eef2f6" },
  header: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, flexDirection: "row", justifyContent: "space-between", gap: 12, alignItems: "center" },
  brand: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 0 },
  logo: { width: 48, height: 48, borderRadius: 8, backgroundColor: "#ffffff" },
  loginBrand: { alignItems: "center", gap: 6, paddingVertical: 10 },
  loginLogo: { width: 112, height: 112, borderRadius: 12, backgroundColor: "#ffffff" },
  eyebrow: { color: "#0f766e", fontSize: 12, fontWeight: "800", textTransform: "uppercase" },
  title: { color: "#111827", fontSize: 24, fontWeight: "900" },
  status: { flex: 1, color: "#475569", fontSize: 12, textAlign: "right" },
  tabs: { flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingBottom: 10 },
  tab: { flex: 1, borderRadius: 8, paddingVertical: 10, backgroundColor: "#ffffff", alignItems: "center", borderWidth: 1, borderColor: "#d8e0ea" },
  activeTab: { backgroundColor: "#111827", borderColor: "#111827" },
  tabText: { color: "#334155", fontSize: 12, fontWeight: "800" },
  activeTabText: { color: "#ffffff" },
  screen: { padding: 14, gap: 12, paddingBottom: 36 },
  section: { backgroundColor: "#ffffff", borderWidth: 1, borderColor: "#d8e0ea", borderRadius: 8, padding: 14, gap: 10 },
  sectionTitle: { color: "#111827", fontSize: 18, fontWeight: "900" },
  helper: { color: "#0f766e", fontSize: 13, fontWeight: "700" },
  body: { color: "#334155", fontSize: 14, lineHeight: 20 },
  small: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: "#111827", backgroundColor: "#ffffff" },
  grid2: { flexDirection: "row", gap: 8 },
  primaryButton: { flex: 1, borderRadius: 8, backgroundColor: "#111827", paddingVertical: 12, paddingHorizontal: 12, alignItems: "center" },
  secondaryButton: { flex: 1, borderRadius: 8, borderWidth: 1, borderColor: "#cbd5e1", backgroundColor: "#ffffff", paddingVertical: 12, paddingHorizontal: 12, alignItems: "center" },
  dangerButton: { flex: 1, borderRadius: 8, backgroundColor: "#b91c1c", paddingVertical: 12, paddingHorizontal: 12, alignItems: "center" },
  primaryText: { color: "#ffffff", fontWeight: "900" },
  secondaryText: { color: "#111827", fontWeight: "900" },
  segmented: { flexDirection: "row", gap: 8 },
  segment: { flex: 1, borderRadius: 8, paddingVertical: 10, backgroundColor: "#e2e8f0", alignItems: "center" },
  segmentActive: { backgroundColor: "#0f766e" },
  segmentText: { color: "#334155", fontWeight: "800" },
  segmentActiveText: { color: "#ffffff" },
  modalRoot: { flex: 1, backgroundColor: "#ffffff" },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  fullMap: { flex: 1, width: "100%" },
  modalFooter: { gap: 8, padding: 14, borderTopWidth: 1, borderTopColor: "#e2e8f0", backgroundColor: "#f8fafc" },
  flexInput: { flex: 2 },
  result: { borderRadius: 8, borderWidth: 1, borderColor: "#e2e8f0", padding: 10, gap: 3 },
  resultTitle: { color: "#111827", fontWeight: "800" },
  metric: { gap: 3 },
  metricLabel: { color: "#64748b", fontSize: 12, fontWeight: "800", textTransform: "uppercase" },
  metricValue: { color: "#111827", fontSize: 20, fontWeight: "900" },
  card: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 8, padding: 12, gap: 8 },
  infoBox: { borderWidth: 1, borderColor: "#bfdbfe", borderRadius: 8, backgroundColor: "#eff6ff", padding: 12, gap: 4 },
  successBox: { borderWidth: 1, borderColor: "#a7f3d0", borderRadius: 8, backgroundColor: "#ecfdf5", padding: 12, gap: 6 },
  warningBox: { borderWidth: 1, borderColor: "#fde68a", borderRadius: 8, backgroundColor: "#fffbeb", padding: 12, gap: 6 },
  code: { color: "#111827", fontSize: 34, fontWeight: "900", letterSpacing: 0 },
  empty: { color: "#64748b", fontSize: 14, textAlign: "center", padding: 20 },
  checkRow: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 8, padding: 10, gap: 3, backgroundColor: "#f8fafc" },
  checkPassed: { borderColor: "#a7f3d0", backgroundColor: "#ecfdf5" },
  checkFailed: { borderColor: "#fecaca", backgroundColor: "#fef2f2" },
  checkStatus: { color: "#111827", fontSize: 11, fontWeight: "900", textTransform: "uppercase" }
});
