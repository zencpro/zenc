import { Stack } from "expo-router";

// A screen opened from outside this stack (finishing a plan lands on Planos) always has the profile under it.
export const unstable_settings = { initialRouteName: "index" };

export default function ProfessionalProfileLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
