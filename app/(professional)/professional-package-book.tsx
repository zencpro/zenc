import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { useMyBookingChoices } from "../../src/features/packages/use-my-booking-choices";

export default function ProfessionalPackageBookScreen() {
  const { choices, error, isLoading } = useMyBookingChoices();

  return <PackageBookScreen choices={choices} choicesError={error} choicesLoading={isLoading} detailPath="/professional-package-detail" />;
}
