export function isPosQaModeEnabled(nodeEnvironment: string | undefined, qaFlag: string | undefined): boolean {
  return nodeEnvironment === "development" || qaFlag === "1";
}

/** This flag reveals only an in-memory self-test panel; it never activates a POS feature or bypasses a gate. */
export const POS_QA_MODE_ENABLED = isPosQaModeEnabled(
  process.env.NODE_ENV,
  process.env.EXPO_PUBLIC_POS_QA_MODE,
);
