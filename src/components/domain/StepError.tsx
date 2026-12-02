import { Text } from "react-native";

// Why a step failed (the time was taken...), shown at the top of the steps where it is seen without scrolling, until the user changes something.
export function StepError({ message, testID }: { message: string | null; testID: string }) {
  if (!message) return null;

  return <Text accessibilityRole="alert" className="rounded-2xl bg-danger-500 p-4 text-sm font-sans-medium text-white" testID={testID}>{message}</Text>;
}
