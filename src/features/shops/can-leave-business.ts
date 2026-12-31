import { Platform } from "react-native";

// Native apps still hold one fixed business, so leaving to the hub is web-only.
export const canLeaveBusiness = () => Platform.OS === "web";
