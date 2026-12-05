import { createContext, useContext, type ReactNode } from "react";
import type { FirebaseSharedMenu, FirebaseStoreRecord } from "@/lib/pos/firebase-realtime.web";
export type FirebaseSession = { store: FirebaseStoreRecord; menu: FirebaseSharedMenu | null; setOpen(value: boolean): Promise<void>; logout(): void };
const SessionContext = createContext<FirebaseSession | null>(null);
export const useFirebaseStoreSession = () => useContext(SessionContext);
export function FirebaseStoreGate({ children }: { children: ReactNode }) { return <>{children}</>; }
