import { Button } from "@agestyles/ui-native";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

export function PaymentReceiptPreview({ paymentId }: { paymentId: string }) {
  const { adminRequest } = useAdmin();
  const theme = useBusinessTheme();
  const [image, setImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function showReceipt() {
    setError(false);
    setLoading(true);
    try {
      const receipt = await adminRequest<{ image_base64: string }>(
        `/admin/manual-payments/${encodeURIComponent(paymentId)}/receipt`,
      );
      setImage(`data:image/jpeg;base64,${receipt.image_base64}`);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.preview}>
      <Button
        title={image ? "Cerrar comprobante" : "Ver comprobante"}
        variant="secondary"
        loading={loading}
        onPress={image ? () => setImage(null) : () => void showReceipt()}
      />
      {error ? (
        <Text accessibilityRole="alert" style={{ color: theme.error }}>
          No se pudo abrir el comprobante. Inténtalo de nuevo.
        </Text>
      ) : null}
      {image ? (
        <Image
          accessibilityLabel="Imagen del comprobante de pago"
          resizeMode="contain"
          source={{ uri: image }}
          style={styles.image}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { alignSelf: "stretch", gap: 8 },
  image: { width: "100%", height: 360 },
});
