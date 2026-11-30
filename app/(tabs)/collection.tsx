import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme/tokens";

export default function CollectionScreen() {
  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>YOUR PERSONAL INVENTORY</Text>
      <Text style={styles.title}>My Collection</Text>
      <Text style={styles.body}>Your cards, grades, notes, photos and collection history will live here, synced to your CardVault account.</Text>
      <View style={styles.empty}><Text style={styles.emptyTitle}>YOUR VAULT STARTS HERE</Text><Text style={styles.body}>No collection items are loaded in this app shell yet.</Text></View>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 22, paddingTop: 70 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 8 },
  body: { color: colors.muted, lineHeight: 22, marginTop: 14 },
  empty: { marginTop: 35, padding: 22, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  emptyTitle: { color: colors.champagne, fontWeight: "800", letterSpacing: 1.5 },
});
