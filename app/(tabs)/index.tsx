import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { colors, spacing } from "@/theme/tokens";
import { getLocalCollection } from "@/lib/local-collection";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

export default function HomeScreen() {
  const [cardCount, setCardCount] = useState("0");
  const [collectionValue, setCollectionValue] = useState("$0");

  useFocusEffect(useCallback(() => {
    let active = true;
    getLocalCollection().then((cards) => {
      if (!active) return;
      setCardCount(String(cards.length));
      const total = cards.reduce((sum, card) => sum + (card.estimatedValue ?? 0), 0);
      setCollectionValue("$" + total.toLocaleString("en-US", { maximumFractionDigits: 0 }));
    });
    return () => { active = false; };
  }, []));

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
        <Metric label="Cards collected" value={cardCount} />
        <Metric label="Est. collection value" value={collectionValue} />
      </View>

      <Text style={styles.sectionTitle}>QUICK ACCESS</Text>
      <Link href="/(tabs)/scan" asChild>
        <Pressable style={styles.quickCard}>
          <Text style={styles.quickTitle}>01  CARD SCANNER  ›</Text>
          <Text style={styles.quickBody}>Open the camera and capture both sides of a card.</Text>
        </Pressable>
      </Link>
      <Link href="/(tabs)/collection" asChild>
        <Pressable style={styles.quickCard}>
          <Text style={styles.quickTitle}>02  YOUR COLLECTION  ›</Text>
          <Text style={styles.quickBody}>Add cards, record details, and organize your vault.</Text>
        </Pressable>
      </Link>

      <Text style={styles.connection}>Early preview · Collection is saved locally on this device</Text>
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
