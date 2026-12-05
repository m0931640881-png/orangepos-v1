import { Pressable as NativePressable } from "react-native";
import type { PressableProps } from "react-native";

/** Shared POS touch feedback: visible while pressed on web and Android. */
export function FeedbackPressable({ style, disabled, android_ripple, ...props }: PressableProps) {
  return (
    <NativePressable
      {...props}
      disabled={disabled}
      android_ripple={android_ripple ?? { color: "rgba(241, 90, 36, 0.24)" }}
      style={(state) => [
        typeof style === "function" ? style(state) : style,
        state.pressed && !disabled ? { opacity: 0.76, transform: [{ scale: 0.985 }] } : null,
      ]}
    />
  );
}
