import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme/tokens";

export default function MarketplaceScreen() {
  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>DISCOVER · BUY · SELL</Text>
      <Text style={styles.title}>Marketplace</Text>
      <Text style={styles.body}>A collector-first marketplace with transparent pricing, protected transactions and evidence-based dispute handling.</Text>
      <View style={styles.panel}><Text style={styles.panelTitle}>BUILT FOR COLLECTORS</Text><Text style={styles.body}>Listings and transactions will connect after the app's data and payment flows are implemented.</Text></View>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 22, paddingTop: 70 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 8 },
  body: { color: colors.muted, lineHeight: 22, marginTop: 14 },
  panel: { marginTop: 30, padding: 22, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  panelTitle: { color: colors.champagne, fontWeight: "800", letterSpacing: 1.5 },
});
