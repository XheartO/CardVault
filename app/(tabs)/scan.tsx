import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme/tokens";

export default function ScanScreen() {
  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>CARD IDENTIFICATION</Text>
      <Text style={styles.title}>Scanner</Text>
      <View style={styles.frame}>
        <Text style={styles.frameTitle}>CAMERA MODULE</Text>
        <Text style={styles.body}>The camera and recognition pipeline will connect here. No scan is claimed until the inference service is live.</Text>
      </View>
      <Text style={styles.note}>Front and back capture · OCR · ranked matches · manual confirmation</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 22, paddingTop: 70 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 32, fontWeight: "800", marginTop: 8 },
  frame: { marginTop: 30, minHeight: 300, borderWidth: 1, borderColor: colors.gold, borderStyle: "dashed", borderRadius: 20, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: colors.surface },
  frameTitle: { color: colors.champagne, fontWeight: "800", letterSpacing: 2 },
  body: { color: colors.muted, textAlign: "center", lineHeight: 22, marginTop: 14 },
  note: { color: colors.muted, textAlign: "center", marginTop: 22, lineHeight: 20, fontSize: 12 },
});
