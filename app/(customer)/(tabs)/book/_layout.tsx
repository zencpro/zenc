import { Stack } from "expo-router";

import { SelfBookingGate } from "../../../../src/features/shops/SelfBookingOff";

export default function BookLayout() {
  return (
    <SelfBookingGate>
      <Stack screenOptions={{ headerShown: false }} />
    </SelfBookingGate>
  );
}
