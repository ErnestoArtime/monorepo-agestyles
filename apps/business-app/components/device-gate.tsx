import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, Modal, Text, View } from "react-native";
import { Button } from "@agestyles/ui-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  forgetAccess,
  native,
  needsUnlock,
  restoreAccess,
  unlockAccess,
} from "../context/device-access";
import { buyerSdk } from "../context/buyer-actor";

/** Do not mount any authenticated provider until the device has released its credentials. */
export function DeviceGate({ children }: { children: ReactNode }) {
  const theme = useBusinessTheme();
  const [started, setStarted] = useState(!native);
  const [covered, setCovered] = useState(false);
  const [busy, setBusy] = useState(native);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const background = useRef<number | null>(null);
  async function unlock(initial: boolean) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      if (initial) await restoreAccess();
      else await unlockAccess();
      setStarted(true);
      setFailed(false);
      setCovered(false);
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!native) return;
    void unlock(true);
    const listener = AppState.addEventListener("change", (state) => {
      if (running.current || !needsUnlock()) return;
      if (state === "background") {
        background.current = Date.now();
        setCovered(true);
      } else if (state === "active" && background.current !== null) {
        const idle = Date.now() - background.current;
        background.current = null;
        if (idle < 60000) setCovered(false);
        else void unlock(false);
      }
    });
    return () => listener.remove();
  }, []);
  async function reset() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setStarted(false);
    try {
      await forgetAccess();
      await buyerSdk.client.clearToken();
      setFailed(false);
      setCovered(false);
      setStarted(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      running.current = false;
    }
  }
  const screen = (
    <View
      style={{
        flex: 1,
        padding: 28,
        gap: 18,
        justifyContent: "center",
        backgroundColor: theme.background,
      }}
    >
      <Text style={{ fontWeight: "700", color: theme.text, fontSize: 24 }}>AgeStyles Negocio</Text>
      {busy || !failed ? (
        <ActivityIndicator color={theme.action} />
      ) : (
        <>
          <Text style={{ color: theme.muted, fontSize: 16 }}>
            No se pudo desbloquear el acceso guardado.
          </Text>
          <Button title="Volver a intentar" onPress={() => void unlock(!started)} />
          <Button
            title="Olvidar acceso y entrar con contraseña"
            variant="secondary"
            onPress={() => void reset()}
          />
        </>
      )}
    </View>
  );
  if (!started) return screen;
  return (
    <>
      {children}
      {covered || failed ? (
        <Modal visible animationType="none" onRequestClose={() => {}}>
          {screen}
        </Modal>
      ) : null}
    </>
  );
}
