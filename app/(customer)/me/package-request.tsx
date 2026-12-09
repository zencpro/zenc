import { PackageRequestScreen } from "../../../src/features/packages/customer/PackageRequestScreen";
import { SelfBookingGate } from "../../../src/features/shops/SelfBookingOff";

export default function CustomerPackageRequestRoute() {
  return (
    <SelfBookingGate>
      <PackageRequestScreen />
    </SelfBookingGate>
  );
}
