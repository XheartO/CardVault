import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { colors } from "@/theme/tokens";
import { getLocalCollection } from "@/lib/local-collection";

const featured = [
  { id: "1", initials: "MJ", name: "Michael Jordan", detail: "1986 Fleer · #57", category: "SPORTS", accent: "#B99A63" },
  { id: "2", initials: "CH", name: "Charizard", detail: "Base Set · Holo", category: "POKÉMON", accent: "#C8784C" },
  { id: "3", initials: "BL", name: "Black Lotus", detail: "Magic: The Gathering", category: "MTG", accent: "#8D9C85" },
];

function SectionHeading({ title, action }: { title: string; action?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? <Text style={styles.sectionAction}>{action}</Text> : null}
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.wordmark}>CARD<Text style={styles.gold}>VAULT</Text></Text>
          <Text style={styles.tagline}>THE COLLECTOR'S COMMUNITY</Text>
        </View>
        <Link href="/(tabs)/profile" asChild>
          <Pressable style={styles.avatar}><Text style={styles.avatarText}>CV</Text></Pressable>
        </Link>
      </View>

      <Text style={styles.greeting}>Your next great find starts here.</Text>
      <Text style={styles.subGreeting}>Discover cards. Grow your collection. Connect with collectors.</Text>

      <Link href="/(tabs)/scan" asChild>
        <Pressable style={styles.scanBanner}>
          <View style={styles.scanIcon}><Text style={styles.scanIconText}>⌗</Text></View>
          <View style={styles.scanCopy}>
            <Text style={styles.scanTitle}>SCAN A CARD</Text>
            <Text style={styles.scanBody}>Identify a card and add it to your vault</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      </Link>

      <SectionHeading title="YOUR COLLECTION" action="MY VAULT  ›" />
      <Link href="/(tabs)/collection" asChild>
        <Pressable style={styles.collectionPanel}>
          <View style={styles.collectionMetric}>
            <Text style={styles.metricValue}>{cardCount}</Text>
            <Text style={styles.metricLabel}>CARDS</Text>
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.collectionMetric}>
            <Text style={styles.metricValue}>{collectionValue}</Text>
            <Text style={styles.metricLabel}>EST. VALUE</Text>
          </View>
          <Text style={styles.panelArrow}>›</Text>
        </Pressable>
      </Link>

      <SectionHeading title="EXPLORE THE MARKET" action="SEE ALL  ›" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredRow}>
        {featured.map((card) => (
          <View key={card.id} style={styles.featureCard}>
            <View style={[styles.cardArtwork, { borderColor: card.accent }]}>
              <Text style={[styles.cardInitials, { color: card.accent }]}>{card.initials}</Text>
              <Text style={styles.cardCategory}>{card.category}</Text>
              <View style={[styles.artLine, { backgroundColor: card.accent }]} />
              <Text style={styles.cardVaultMark}>CARDVAULT</Text>
            </View>
            <Text style={styles.featureName}>{card.name}</Text>
            <Text style={styles.featureDetail}>{card.detail}</Text>
            <Text style={styles.previewTag}>FEATURED PREVIEW</Text>
          </View>
        ))}
      </ScrollView>
      <Link href="/(tabs)/marketplace" asChild>
        <Pressable style={styles.marketButton}><Text style={styles.marketButtonText}>EXPLORE MARKETPLACE  ›</Text></Pressable>
      </Link>

      <SectionHeading title="QUICK LINKS" />
      <View style={styles.quickGrid}>
        <Link href="/(tabs)/collection" asChild>
          <Pressable style={styles.quickTile}><Text style={styles.quickIcon}>▤</Text><Text style={styles.quickTitle}>My collection</Text><Text style={styles.quickSub}>Manage your cards</Text></Pressable>
        </Link>
        <Link href="/(tabs)/profile" asChild>
          <Pressable style={styles.quickTile}><Text style={styles.quickIcon}>◎</Text><Text style={styles.quickTitle}>My profile</Text><Text style={styles.quickSub}>Your collector space</Text></Pressable>
        </Link>
      </View>

      <Text style={styles.disclaimer}>CardVault preview · Featured cards are examples, not live listings.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 18, paddingTop: 54, paddingBottom: 34 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24 },
  wordmark: { color: colors.text, fontSize: 23, fontWeight: "900", letterSpacing: 1.5 },
  gold: { color: colors.gold },
  tagline: { color: colors.muted, fontSize: 8, letterSpacing: 1.8, fontWeight: "800", marginTop: 3 },
  avatar: { width: 39, height: 39, borderRadius: 20, borderWidth: 1, borderColor: colors.gold, backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.champagne, fontSize: 11, fontWeight: "900" },
  greeting: { color: colors.text, fontSize: 23, fontWeight: "800", letterSpacing: -0.5 },
  subGreeting: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 6, marginBottom: 18 },
  scanBanner: { flexDirection: "row", alignItems: "center", padding: 15, borderRadius: 14, backgroundColor: colors.gold, gap: 12 },
  scanIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: "#09090922", alignItems: "center", justifyContent: "center" },
  scanIconText: { color: colors.background, fontSize: 27, fontWeight: "700" },
  scanCopy: { flex: 1 },
  scanTitle: { color: colors.background, fontSize: 12, fontWeight: "900", letterSpacing: 1.2 },
  scanBody: { color: "#292319", fontSize: 10, marginTop: 4 },
  arrow: { color: colors.background, fontSize: 28, fontWeight: "400" },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 27, marginBottom: 12 },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 1.4, fontWeight: "900" },
  sectionAction: { color: colors.gold, fontSize: 9, letterSpacing: 1, fontWeight: "800" },
  collectionPanel: { flexDirection: "row", alignItems: "center", padding: 17, borderRadius: 13, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  collectionMetric: { flex: 1 },
  metricValue: { color: colors.text, fontSize: 23, fontWeight: "800" },
  metricLabel: { color: colors.muted, fontSize: 8, letterSpacing: 1.5, fontWeight: "800", marginTop: 5 },
  metricDivider: { width: 1, height: 37, backgroundColor: colors.border, marginHorizontal: 13 },
  panelArrow: { color: colors.gold, fontSize: 24, marginLeft: 5 },
  featuredRow: { gap: 11, paddingRight: 4 },
  featureCard: { width: 142, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cardArtwork: { height: 145, borderRadius: 8, borderWidth: 1, backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  cardInitials: { fontSize: 37, fontWeight: "900", letterSpacing: 2 },
  cardCategory: { color: colors.muted, fontSize: 8, fontWeight: "900", letterSpacing: 1.4, marginTop: 7 },
  artLine: { width: 47, height: 1, marginTop: 11, opacity: 0.7 },
  cardVaultMark: { color: colors.muted, fontSize: 6, letterSpacing: 2, position: "absolute", bottom: 10 },
  featureName: { color: colors.text, fontSize: 11, fontWeight: "800", marginTop: 10 },
  featureDetail: { color: colors.muted, fontSize: 9, marginTop: 4 },
  previewTag: { color: colors.gold, fontSize: 7, fontWeight: "900", letterSpacing: 1, marginTop: 9 },
  marketButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 13, alignItems: "center", marginTop: 12, backgroundColor: colors.surface },
  marketButtonText: { color: colors.champagne, fontSize: 9, letterSpacing: 1.2, fontWeight: "900" },
  quickGrid: { flexDirection: "row", gap: 10 },
  quickTile: { flex: 1, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  quickIcon: { color: colors.gold, fontSize: 22, marginBottom: 8 },
  quickTitle: { color: colors.text, fontSize: 11, fontWeight: "800" },
  quickSub: { color: colors.muted, fontSize: 9, marginTop: 4 },
  disclaimer: { color: colors.muted, fontSize: 9, textAlign: "center", marginTop: 22 },
});
