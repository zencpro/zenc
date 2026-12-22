import { useRouter } from "expo-router";

import { CustomerProfileMenu } from "../../../src/features/account/CustomerProfileMenu";

export default function HubAccountScreen() {
  const router = useRouter();

  return <CustomerProfileMenu onClose={() => router.replace("/")} showHeader />;
}
