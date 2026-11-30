import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { colors } from "@/theme/tokens";
import {
  createCollectionCard,
  getLocalCollection,
  saveLocalCollection,
  type CollectionCard,
} from "@/lib/local-collection";

const categories = ["Sports", "Pokémon", "TCG", "Other"];

export default function CollectionScreen() {
  const [cards, setCards] = useState<CollectionCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [name, setCardName] = useState("");
  const [category, setCategory] = useState("Sports");
  const [setName, setSetName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [grade, setGrade] = useState("Raw");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getLocalCollection().then((saved) => {
      if (active) {
        setCards(saved);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, []);

  const filteredCards = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return cards;
    return cards.filter((card) =>
      [card.name, card.category, card.setName, card.cardNumber, card.grade]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [cards, search]);

  const totalValue = cards.reduce((sum, card) => sum + (card.estimatedValue ?? 0), 0);

  async function addCard() {
    if (!name.trim()) {
      setError("Add the card name first.");
      return;
    }
    const parsedValue = value.trim() ? Number(value.replace(/[$,]/g, "")) : null;
    if (parsedValue !== null && (!Number.isFinite(parsedValue) || parsedValue < 0)) {
      setError("Enter a valid value, or leave it blank.");
      return;
    }
    const next = [
      createCollectionCard({
        name: name.trim(),
        category,
        setName: setName.trim(),
        cardNumber: cardNumber.trim(),
        grade: grade.trim() || "Raw",
        estimatedValue: parsedValue,
      }),
      ...cards,
    ];
    await saveLocalCollection(next);
    setCards(next);
    setCardName("");
    setSetName("");
    setCardNumber("");
    setGrade("Raw");
    setValue("");
    setError("");
    setShowForm(false);
  }

  async function removeCard(id: string) {
    const next = cards.filter((card) => card.id !== id);
    await saveLocalCollection(next);
    setCards(next);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.kicker}>YOUR PERSONAL INVENTORY</Text>
      <Text style={styles.title}>My Collection</Text>
      <Text style={styles.subtitle}>Your cards, organized your way.</Text>

      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statValue}>{cards.length}</Text>
          <Text style={styles.statLabel}>CARDS</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statValue}>{"$" + totalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}</Text>
          <Text style={styles.statLabel}>EST. VALUE</Text>
        </View>
      </View>

      <Pressable style={styles.addButton} onPress={() => setShowForm((visible) => !visible)}>
        <Text style={styles.addButtonText}>{showForm ? "CLOSE FORM" : "+  ADD A CARD"}</Text>
      </Pressable>

      {showForm && (
        <View style={styles.form}>
          <Text style={styles.formTitle}>ADD TO YOUR VAULT</Text>
          <Text style={styles.fieldLabel}>CARD NAME *</Text>
          <TextInput value={name} onChangeText={setCardName} placeholder="e.g. Michael Jordan #57" placeholderTextColor={colors.muted} style={styles.input} />
          <Text style={styles.fieldLabel}>CATEGORY</Text>
          <View style={styles.chips}>
            {categories.map((item) => (
              <Pressable key={item} onPress={() => setCategory(item)} style={[styles.chip, category === item && styles.chipActive]}>
                <Text style={[styles.chipText, category === item && styles.chipTextActive]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>SET / PRODUCT</Text>
          <TextInput value={setName} onChangeText={setSetName} placeholder="e.g. 1986 Fleer" placeholderTextColor={colors.muted} style={styles.input} />
          <View style={styles.twoFields}>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>CARD #</Text>
              <TextInput value={cardNumber} onChangeText={setCardNumber} placeholder="#57" placeholderTextColor={colors.muted} style={styles.input} />
            </View>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>GRADE</Text>
              <TextInput value={grade} onChangeText={setGrade} placeholder="Raw / PSA 10" placeholderTextColor={colors.muted} style={styles.input} />
            </View>
          </View>
          <Text style={styles.fieldLabel}>ESTIMATED VALUE (USD)</Text>
          <TextInput value={value} onChangeText={setValue} placeholder="Optional" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Pressable style={styles.saveButton} onPress={addCard}>
            <Text style={styles.saveButtonText}>SAVE CARD</Text>
          </Pressable>
          <Text style={styles.localNote}>Saved on this device for now. Cloud sync will be connected with your CardVault account.</Text>
        </View>
      )}

      <View style={styles.listHeader}>
        <Text style={styles.sectionTitle}>YOUR CARDS</Text>
        <Text style={styles.count}>{cards.length} ITEMS</Text>
      </View>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search your collection…" placeholderTextColor={colors.muted} style={styles.search} />

      {loading ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 30 }} />
      ) : filteredCards.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>✦</Text>
          <Text style={styles.emptyTitle}>{cards.length ? "NO MATCHES FOUND" : "YOUR VAULT STARTS HERE"}</Text>
          <Text style={styles.emptyBody}>{cards.length ? "Try another search." : "Add your first card to start building your collection."}</Text>
        </View>
      ) : (
        filteredCards.map((card) => (
          <View key={card.id} style={styles.cardRow}>
            <View style={styles.cardMark}><Text style={styles.cardMarkText}>{card.category === "Pokémon" ? "PK" : card.category === "Sports" ? "SP" : "TCG"}</Text></View>
            <View style={styles.cardDetails}>
              <Text style={styles.cardName}>{card.name}</Text>
              <Text style={styles.cardMeta}>{[card.setName, card.cardNumber && "#" + card.cardNumber.replace(/^#/, ""), card.grade].filter(Boolean).join("  ·  ")}</Text>
              <Text style={styles.cardCategory}>{card.category.toUpperCase()}</Text>
            </View>
            <View style={styles.cardEnd}>
              {card.estimatedValue !== null && <Text style={styles.cardValue}>{"$" + card.estimatedValue.toLocaleString("en-US", { maximumFractionDigits: 2 })}</Text>}
              <Pressable onPress={() => removeCard(card.id)} hitSlop={10}><Text style={styles.remove}>REMOVE</Text></Pressable>
            </View>
          </View>
        ))
      )}
      <Text style={styles.footerNote}>Collection is stored locally on this device. Account sync is a separate upcoming step.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 54, paddingBottom: 42 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 7 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 7 },
  statsRow: { flexDirection: "row", gap: 10, marginTop: 22 },
  statCard: { flex: 1, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  statValue: { color: colors.gold, fontSize: 24, fontWeight: "800" },
  statLabel: { color: colors.muted, fontSize: 9, letterSpacing: 1.5, marginTop: 5, fontWeight: "800" },
  addButton: { backgroundColor: colors.gold, padding: 16, borderRadius: 12, alignItems: "center", marginTop: 15 },
  addButtonText: { color: colors.background, fontWeight: "900", fontSize: 11, letterSpacing: 1.5 },
  form: { marginTop: 15, padding: 17, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, gap: 9 },
  formTitle: { color: colors.champagne, fontWeight: "900", letterSpacing: 1.5, marginBottom: 6 },
  fieldLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginTop: 5 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 12, color: colors.text, backgroundColor: colors.background, fontSize: 13 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 },
  chipActive: { borderColor: colors.gold, backgroundColor: "#C8A96B18" },
  chipText: { color: colors.muted, fontSize: 10, fontWeight: "700" },
  chipTextActive: { color: colors.champagne },
  twoFields: { flexDirection: "row", gap: 9 },
  fieldHalf: { flex: 1, gap: 8 },
  error: { color: colors.danger, fontSize: 11 },
  saveButton: { backgroundColor: colors.champagne, borderRadius: 10, padding: 14, alignItems: "center", marginTop: 4 },
  saveButtonText: { color: colors.background, fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  localNote: { color: colors.muted, fontSize: 10, lineHeight: 15, textAlign: "center" },
  listHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 28 },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 1.8, fontWeight: "800" },
  count: { color: colors.muted, fontSize: 9, letterSpacing: 1 },
  search: { marginTop: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, color: colors.text, backgroundColor: colors.surface, fontSize: 12 },
  empty: { alignItems: "center", padding: 28, marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface },
  emptyIcon: { color: colors.gold, fontSize: 25 },
  emptyTitle: { color: colors.champagne, fontSize: 10, letterSpacing: 1.5, fontWeight: "900", marginTop: 10 },
  emptyBody: { color: colors.muted, fontSize: 11, textAlign: "center", lineHeight: 18, marginTop: 8 },
  cardRow: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 12, marginTop: 9 },
  cardMark: { width: 40, height: 50, borderRadius: 6, borderWidth: 1, borderColor: colors.gold, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceRaised },
  cardMarkText: { color: colors.gold, fontSize: 10, fontWeight: "900" },
  cardDetails: { flex: 1 },
  cardName: { color: colors.text, fontSize: 12, fontWeight: "800" },
  cardMeta: { color: colors.muted, fontSize: 10, marginTop: 4 },
  cardCategory: { color: colors.gold, fontSize: 8, letterSpacing: 1.3, fontWeight: "800", marginTop: 5 },
  cardEnd: { alignItems: "flex-end", gap: 8 },
  cardValue: { color: colors.champagne, fontSize: 11, fontWeight: "800" },
  remove: { color: colors.danger, fontSize: 8, letterSpacing: 1, fontWeight: "800" },
  footerNote: { color: colors.muted, fontSize: 9, lineHeight: 14, textAlign: "center", marginTop: 22 },
});
