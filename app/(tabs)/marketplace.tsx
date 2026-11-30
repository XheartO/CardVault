import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme/tokens";

const filters = ["All", "Sports", "Pokémon", "TCG"] as const;
const previewListings = [
  { id: "1", name: "Michael Jordan", detail: "1986 Fleer · #57 · Raw", category: "Sports", price: "$1,250", tag: "ICONIC ROOKIE" },
  { id: "2", name: "Charizard", detail: "Base Set · Holo · Unlimited", category: "Pokémon", price: "$420", tag: "POKÉMON" },
  { id: "3", name: "Black Lotus", detail: "Magic: The Gathering · Collector preview", category: "TCG", price: "—", tag: "TCG CLASSIC" },
];

export default function MarketplaceScreen() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [saved, setSaved] = useState<string[]>([]);
  const visible = useMemo(() => filter === "All" ? previewListings : previewListings.filter((item) => item.category === filter), [filter]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.kicker}>DISCOVER · BUY · SELL</Text>
      <Text style={styles.title}>Marketplace</Text>
      <Text style={styles.subtitle}>A first look at the trading floor.</Text>
      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>MARKETPLACE PREVIEW</Text>
        <Text style={styles.noticeBody}>These are sample cards to demonstrate the experience. Live seller listings, payments, and checkout are not active yet.</Text>
      </View>
      <View style={styles.filters}>
        {filters.map((item) => (
          <Pressable key={item} onPress={() => setFilter(item)} style={[styles.filter, filter === item && styles.filterActive]}>
            <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.sectionRow}>
        <Text style={styles.sectionTitle}>FEATURED CARDS</Text>
        <Text style={styles.count}>{visible.length} PREVIEWS</Text>
      </View>
      {visible.map((item) => (
        <View key={item.id} style={styles.listing}>
          <View style={styles.cardArt}>
            <Text style={styles.cardArtMark}>CV</Text>
            <Text style={styles.cardArtLabel}>{item.category.toUpperCase()}</Text>
          </View>
          <View style={styles.listingInfo}>
            <Text style={styles.tag}>{item.tag}</Text>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.detail}>{item.detail}</Text>
            <View style={styles.listingBottom}>
              <Text style={styles.price}>{item.price}</Text>
              <Pressable onPress={() => setSaved((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])} style={styles.saveButton}>
                <Text style={styles.saveText}>{saved.includes(item.id) ? "SAVED ✓" : "♡ SAVE"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ))}
      <Text style={styles.footer}>Saved previews are temporary and reset when you close the app. Real listings will replace these examples when marketplace services are connected.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 54, paddingBottom: 42 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 7 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 7 },
  notice: { marginTop: 20, padding: 16, borderRadius: 13, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  noticeTitle: { color: colors.gold, fontSize: 10, letterSpacing: 1.5, fontWeight: "900" },
  noticeBody: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 7 },
  filters: { flexDirection: "row", gap: 8, marginTop: 20, flexWrap: "wrap" },
  filter: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  filterActive: { borderColor: colors.gold, backgroundColor: "#C8A96B18" },
  filterText: { color: colors.muted, fontSize: 10, fontWeight: "800" },
  filterTextActive: { color: colors.champagne },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 26, marginBottom: 11 },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 1.5, fontWeight: "900" },
  count: { color: colors.muted, fontSize: 9, letterSpacing: 1 },
  listing: { flexDirection: "row", gap: 13, padding: 13, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, marginBottom: 10 },
  cardArt: { width: 86, minHeight: 116, borderRadius: 9, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.gold, alignItems: "center", justifyContent: "center" },
  cardArtMark: { color: colors.gold, fontSize: 24, fontWeight: "900", letterSpacing: 2 },
  cardArtLabel: { color: colors.muted, fontSize: 7, letterSpacing: 1, marginTop: 8, fontWeight: "800" },
  listingInfo: { flex: 1, justifyContent: "center" },
  tag: { color: colors.gold, fontSize: 8, letterSpacing: 1.2, fontWeight: "900" },
  name: { color: colors.text, fontSize: 14, fontWeight: "800", marginTop: 6 },
  detail: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  listingBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12 },
  price: { color: colors.champagne, fontSize: 14, fontWeight: "900" },
  saveButton: { paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  saveText: { color: colors.gold, fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  footer: { color: colors.muted, fontSize: 9, lineHeight: 15, textAlign: "center", marginTop: 18 },
});
