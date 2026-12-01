import { PackageBookScreen } from "../../../src/features/packages/PackageBookScreen";
import { useCustomerBookingChoices } from "../../../src/features/packages/customer/use-customer-booking-choices";

export default function CustomerPackageBookRoute() {
  const choices = useCustomerBookingChoices();

  return <PackageBookScreen choices={choices.data ?? []} choicesError={choices.error} choicesLoading={choices.isLoading} detailPath="/me/package" hideCustomer />;
}
