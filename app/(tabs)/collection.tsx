import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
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
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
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
  const [notice, setNotice] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogResults, setCatalogResults] = useState<any[]>([]);
  const [selectedCatalogCardId, setSelectedCatalogCardId] = useState<string | null>(null);
  const [searchingCatalog, setSearchingCatalog] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    const loadCollection = async () => {
      setLoading(true);
      if (supabase) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const { data, error: cloudError } = await supabase
            .from("collection_items")
            .select("id,card_id,grade,created_at,cards(name,subject_name,category,set_name,card_number)")
            .order("created_at", { ascending: false });
          if (!cloudError && data) {
            const cloudCards: CollectionCard[] = data.map((row: any) => {
              const catalog = Array.isArray(row.cards) ? row.cards[0] : row.cards;
              return {
                id: row.id,
                name: catalog?.subject_name || catalog?.name || "Catalog card",
                category: catalog?.category || "Other",
                setName: catalog?.set_name || "",
                cardNumber: catalog?.card_number || "",
                grade: row.grade || "Raw",
                estimatedValue: null,
                addedAt: row.created_at,
                catalogCardId: row.card_id,
                cloudBacked: true,
              };
            });
            const localCards = await getLocalCollection();
            if (active) {
              setCards([...cloudCards, ...localCards.filter((card) => !card.cloudBacked)]);
              setLoading(false);
            }
            return;
          }
          if (cloudError && active) setError("Cloud collection could not load. Showing this device's saved cards.");
        }
      }
      const saved = await getLocalCollection();
      if (active) {
        setCards(saved.filter((card) => !card.cloudBacked));
        setLoading(false);
      }
    };

    void loadCollection();
    return () => {
      active = false;
    };
  }, []));

  async function searchCatalog() {
    if (!supabase || !isSupabaseConfigured) {
      setError("Catalog search needs the Supabase connection configured in this build.");
      return;
    }
    const query = catalogQuery.trim().replace(/[^a-zA-Z0-9# -]/g, " ").replace(/\\s+/g, " ");
    if (query.length < 2) {
      setError("Enter at least two characters to search the card catalog.");
      return;
    }
    setSearchingCatalog(true);
    setError("");
    const { data, error: searchError } = await supabase
      .from("cards")
      .select("id,name,subject_name,category,set_name,card_number")
      .or(`name.ilike.%${query}%,subject_name.ilike.%${query}%,card_number.ilike.%${query}%`)
      .limit(12);
    setSearchingCatalog(false);
    if (searchError) {
      setError("Catalog search failed. Please try again.");
      return;
    }
    setCatalogResults(data ?? []);
    if (!data?.length) setNotice("No exact catalog match found. You can still save this entry on this device.");
  }

  function selectCatalogCard(card: any) {
    setSelectedCatalogCardId(card.id);
    setCardName(card.subject_name || card.name || "");
    setCategory(card.category || "Other");
    setSetName(card.set_name || "");
    setCardNumber(card.card_number || "");
    setCatalogResults([]);
    setNotice("Catalog card selected. Sign in to sync this entry to your account.");
    setError("");
  }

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
    const newCard = createCollectionCard({
      name: name.trim(),
      category,
      setName: setName.trim(),
      cardNumber: cardNumber.trim(),
      grade: grade.trim() || "Raw",
      estimatedValue: parsedValue,
      catalogCardId: selectedCatalogCardId ?? undefined,
      cloudBacked: false,
    });
    const { data: { session } } = supabase
      ? await supabase.auth.getSession()
      : { data: { session: null } };

    if (session?.user && selectedCatalogCardId && supabase) {
      const { data: inserted, error: insertError } = await supabase
        .from("collection_items")
        .insert({ card_id: selectedCatalogCardId, grade: grade.trim() || null })
        .select("id")
        .single();
      if (insertError || !inserted) {
        setError("Card could not sync to your account. Your entry was not saved yet.");
        return;
      }
      const cloudCard = { ...newCard, id: inserted.id, estimatedValue: null, cloudBacked: true };
      setCards((current) => [cloudCard, ...current]);
      setNotice(parsedValue !== null
        ? "Saved to your account. The estimated value is not synced yet, so keep it as a local note for now."
        : "Saved to your CardVault account.");
    } else {
      const localCards = [newCard, ...cards.filter((card) => !card.cloudBacked)];
      await saveLocalCollection(localCards);
      setCards((current) => [newCard, ...current]);
      setNotice(session?.user
        ? "Saved on this device. Select a catalog match to sync a card to your account."
        : "Saved on this device. Sign in and select a catalog match to sync it.");
    }
    setCardName("");
    setSetName("");
    setCardNumber("");
    setGrade("Raw");
    setValue("");
    setCatalogQuery("");
    setCatalogResults([]);
    setSelectedCatalogCardId(null);
    setError("");
    setShowForm(false);
  }

  async function removeCard(id: string) {
    const target = cards.find((card) => card.id === id);
    if (target?.cloudBacked && supabase) {
      const { error: deleteError } = await supabase.from("collection_items").delete().eq("id", id);
      if (deleteError) {
        setError("Could not remove this card from your account. Please try again.");
        return;
      }
    }
    const localCards = (await getLocalCollection()).filter((card) => card.id !== id && !card.cloudBacked);
    await saveLocalCollection(localCards);
    setCards((current) => current.filter((card) => card.id !== id));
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
          <Text style={styles.fieldLabel}>FIND A CARD IN THE CATALOG</Text>
          <TextInput value={catalogQuery} onChangeText={setCatalogQuery} placeholder="Search player, character, set or card #" placeholderTextColor={colors.muted} style={styles.input} />
          <Pressable style={styles.catalogSearchButton} onPress={searchCatalog} disabled={searchingCatalog}>
            <Text style={styles.catalogSearchText}>{searchingCatalog ? "SEARCHING…" : "SEARCH CARD CATALOG"}</Text>
          </Pressable>
          {catalogResults.map((result) => (
            <Pressable key={result.id} style={styles.catalogResult} onPress={() => selectCatalogCard(result)}>
              <Text style={styles.catalogResultName}>{result.subject_name || result.name || "Card"}</Text>
              <Text style={styles.catalogResultMeta}>{[result.category, result.set_name, result.card_number && "#" + result.card_number].filter(Boolean).join(" · ")}</Text>
            </Pressable>
          ))}
          {!!selectedCatalogCardId && <Text style={styles.selectedNote}>✓ Matched to a CardVault catalog record</Text>}
          <Text style={styles.fieldLabel}>CARD NAME *</Text>
          <TextInput value={name} onChangeText={(text) => { setCardName(text); setSelectedCatalogCardId(null); }} placeholder="e.g. Michael Jordan #57" placeholderTextColor={colors.muted} style={styles.input} />
          <Text style={styles.fieldLabel}>CATEGORY</Text>
          <View style={styles.chips}>
            {categories.map((item) => (
              <Pressable key={item} onPress={() => { setCategory(item); setSelectedCatalogCardId(null); }} style={[styles.chip, category === item && styles.chipActive]}>
                <Text style={[styles.chipText, category === item && styles.chipTextActive]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>SET / PRODUCT</Text>
          <TextInput value={setName} onChangeText={(text) => { setSetName(text); setSelectedCatalogCardId(null); }} placeholder="e.g. 1986 Fleer" placeholderTextColor={colors.muted} style={styles.input} />
          <View style={styles.twoFields}>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>CARD #</Text>
              <TextInput value={cardNumber} onChangeText={(text) => { setCardNumber(text); setSelectedCatalogCardId(null); }} placeholder="#57" placeholderTextColor={colors.muted} style={styles.input} />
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
          <Text style={styles.localNote}>Signed-in catalog matches sync to your account. Freeform entries stay on this device.</Text>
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
            <View style={styles.cardMark}><Text style={styles.cardMarkText}>{card.category === "Pokémon" ? "PK" : ["Sports", "Basketball", "Baseball", "Football", "Hockey", "Soccer"].includes(card.category) ? "SP" : "TCG"}</Text></View>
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
      {!!notice && <Text style={styles.localNote}>{notice}</Text>}
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.footerNote}>Catalog-matched entries sync when you are signed in. Freeform entries remain local until matched.</Text>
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
  catalogSearchButton: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.gold, borderRadius: 9, padding: 12, alignItems: "center" },
  catalogSearchText: { color: colors.champagne, fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  catalogResult: { padding: 11, borderRadius: 9, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  catalogResultName: { color: colors.text, fontSize: 11, fontWeight: "800" },
  catalogResultMeta: { color: colors.muted, fontSize: 9, marginTop: 4 },
  selectedNote: { color: colors.success, fontSize: 10, fontWeight: "700" },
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
