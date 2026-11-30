import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";

export default function OwnerPackageBookScreen() {
  const { choices, error, isLoading } = useOwnerBookingChoices();

  return <PackageBookScreen choices={choices} choicesError={error} choicesLoading={isLoading} detailPath="/package-detail" />;
}
