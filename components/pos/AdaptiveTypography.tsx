import React, { createContext, forwardRef, useContext } from "react";
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  useWindowDimensions,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";

type TypographyScaleContextValue = { scale: number };
const TypographyScaleContext = createContext<TypographyScaleContextValue>({ scale: 1 });

/** Scales all app UI text on large POS displays while leaving compact layouts unchanged. */
export function AdaptiveTypographyProvider({ children }: { children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  const scale = width >= 1024 ? 1.34 : 1;
  return <TypographyScaleContext.Provider value={{ scale }}>{children}</TypographyScaleContext.Provider>;
}

type AdaptiveProps = { largeScreenScale?: boolean };

function scaledTextStyle(style: TextProps["style"] | TextInputProps["style"], scale: number, enabled: boolean) {
  if (!enabled || scale === 1) return style;
  const flat = StyleSheet.flatten(style as never) as TextStyle | undefined;
  if (!flat) return style;
  const overrides: Record<string, unknown> = {};
  if (typeof flat.fontSize === "number") overrides.fontSize = Math.round(flat.fontSize * scale);
  if (typeof flat.lineHeight === "number") overrides.lineHeight = Math.round(flat.lineHeight * scale);
  return [style, overrides as TextStyle];
}

export const AdaptiveText = forwardRef<React.ElementRef<typeof NativeText>, TextProps & AdaptiveProps>(function AdaptiveText(
  { largeScreenScale = true, style, ...props },
  ref,
) {
  const { scale } = useContext(TypographyScaleContext);
  const fitLongLabel = largeScreenScale && scale > 1 && typeof props.numberOfLines === "number";
  return <NativeText ref={ref} adjustsFontSizeToFit={props.adjustsFontSizeToFit ?? fitLongLabel} {...props} style={scaledTextStyle(style, scale, largeScreenScale)} />;
});

export const AdaptiveTextInput = forwardRef<React.ElementRef<typeof NativeTextInput>, TextInputProps & AdaptiveProps>(function AdaptiveTextInput(
  { largeScreenScale = true, style, ...props },
  ref,
) {
  const { scale } = useContext(TypographyScaleContext);
  return <NativeTextInput ref={ref} {...props} style={scaledTextStyle(style, scale, largeScreenScale)} />;
});
