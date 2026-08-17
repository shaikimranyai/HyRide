DELETE FROM driver_profiles WHERE user_id IN ('00000000-0000-0000-0000-000000000002', '22222222-2222-4222-8222-222222222222');
DELETE FROM users WHERE id IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');

INSERT INTO users (id, phone, display_name, mode)
VALUES
  ('11111111-1111-4111-8111-111111111111', '+910000000001', 'Demo Rider', 'rider'),
  ('22222222-2222-4222-8222-222222222222', '+910000000002', 'Demo Driver', 'driver')
ON CONFLICT (id) DO NOTHING;

INSERT INTO driver_profiles (user_id, vehicle_type, vehicle_number, linked_upi_id, kyc_status, is_online)
VALUES
  ('22222222-2222-4222-8222-222222222222', 'auto', 'TS09 AB 1234', 'demo-driver@upi', 'approved', true)
ON CONFLICT (user_id) DO NOTHING;
