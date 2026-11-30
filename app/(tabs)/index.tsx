import { ScrollView, StyleSheet, Text, View } from "react-native";
import { colors, spacing } from "@/theme/tokens";
import { isSupabaseConfigured } from "@/lib/supabase";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

export default function HomeScreen() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>THE COLLECTOR'S ECOSYSTEM</Text>
          <Text style={styles.wordmark}>CARD<Text style={styles.gold}>VAULT</Text></Text>
        </View>
        <View style={styles.status}><View style={styles.statusDot} /><Text style={styles.statusText}>BETA</Text></View>
      </View>

      <View style={styles.hero}>
        <Text style={styles.heroEyebrow}>YOUR COLLECTION. YOUR MARKET.</Text>
        <Text style={styles.heroTitle}>Every card has a story.</Text>
        <Text style={styles.heroBody}>Identify it. Track it. Trade it.</Text>
        <View style={styles.heroRule} />
        <Text style={styles.heroFoot}>SCAN IT. KNOW IT. TRADE IT.</Text>
      </View>

      <Text style={styles.sectionTitle}>YOUR VAULT</Text>
      <View style={styles.metrics}>
        <Metric label="Cards collected" value="—" />
        <Metric label="Collection value" value="—" />
      </View>

      <Text style={styles.sectionTitle}>QUICK ACCESS</Text>
      <View style={styles.quickCard}>
        <Text style={styles.quickTitle}>01  CARD SCANNER</Text>
        <Text style={styles.quickBody}>Identify sports cards and TCG collectibles with image recognition.</Text>
      </View>
      <View style={styles.quickCard}>
        <Text style={styles.quickTitle}>02  THE MARKETPLACE</Text>
        <Text style={styles.quickBody}>Discover cards, compare verified sales and trade with confidence.</Text>
      </View>

      <Text style={styles.connection}>
        {isSupabaseConfigured ? "Backend configuration detected" : "Development preview · backend credentials not configured"}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: 58, paddingBottom: 36 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 28 },
  eyebrow: { color: colors.muted, fontSize: 9, letterSpacing: 2.2, fontWeight: "700" },
  wordmark: { color: colors.text, fontSize: 27, fontWeight: "900", letterSpacing: 1.8, marginTop: 5 },
  gold: { color: colors.gold },
  status: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  statusText: { color: colors.champagne, fontSize: 9, letterSpacing: 1.5, fontWeight: "800" },
  hero: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: 18, padding: 22, minHeight: 220, justifyContent: "center" },
  heroEyebrow: { color: colors.gold, fontSize: 9, letterSpacing: 2, fontWeight: "800" },
  heroTitle: { color: colors.text, fontSize: 29, fontWeight: "800", marginTop: 15, letterSpacing: -0.8 },
  heroBody: { color: colors.muted, fontSize: 14, marginTop: 7 },
  heroRule: { height: 1, backgroundColor: colors.border, marginTop: 25, marginBottom: 13 },
  heroFoot: { color: colors.champagne, fontSize: 9, letterSpacing: 2.1, fontWeight: "800" },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 2, fontWeight: "800", marginTop: 28, marginBottom: 12 },
  metrics: { flexDirection: "row", gap: 12 },
  metric: { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 17 },
  metricValue: { color: colors.gold, fontSize: 25, fontWeight: "800" },
  metricLabel: { color: colors.muted, fontSize: 11, marginTop: 6 },
  quickCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 17, marginBottom: 10 },
  quickTitle: { color: colors.gold, fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  quickBody: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 8 },
  connection: { color: colors.muted, fontSize: 10, textAlign: "center", marginTop: 22 },
});
