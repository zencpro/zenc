import { PackageBookScreen } from "../../../src/features/packages/PackageBookScreen";
import { useCustomerBookingChoices } from "../../../src/features/packages/customer/use-customer-booking-choices";
import { SelfBookingGate } from "../../../src/features/shops/SelfBookingOff";

export default function CustomerPackageBookRoute() {
  const choices = useCustomerBookingChoices();

  return (
    <SelfBookingGate>
      <PackageBookScreen choices={choices.data ?? []} choicesError={choices.error} choicesLoading={choices.isLoading} detailPath="/me/package" hideCustomer />
    </SelfBookingGate>
  );
}
