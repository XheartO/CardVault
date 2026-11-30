import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors } from "@/theme/tokens";

const PROFILE_NAME_KEY = "cardvault.profile.name.v1";

export default function ProfileScreen() {
  const [name, setName] = useState("Collector");
  const [draft, setDraft] = useState("Collector");
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(PROFILE_NAME_KEY).then((value) => {
      if (value) { setName(value); setDraft(value); }
    }).catch(() => undefined);
  }, []);

  async function saveProfile() {
    const next = draft.trim() || "Collector";
    await AsyncStorage.setItem(PROFILE_NAME_KEY, next);
    setName(next);
    setDraft(next);
    setEditing(false);
    setSaved(true);
  }

  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>ACCOUNT & PREFERENCES</Text>
      <Text style={styles.title}>Profile</Text>
      <View style={styles.profileCard}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{name.trim().charAt(0).toUpperCase() || "C"}</Text></View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.member}>CARDVAULT COLLECTOR · LOCAL PREVIEW</Text>
        {editing ? (
          <>
            <TextInput value={draft} onChangeText={setDraft} placeholder="Your display name" placeholderTextColor={colors.muted} maxLength={32} style={styles.input} />
            <View style={styles.actions}>
              <Pressable style={styles.secondaryButton} onPress={() => { setDraft(name); setEditing(false); }}><Text style={styles.secondaryText}>CANCEL</Text></Pressable>
              <Pressable style={styles.primaryButton} onPress={saveProfile}><Text style={styles.primaryText}>SAVE NAME</Text></Pressable>
            </View>
          </>
        ) : (
          <Pressable style={styles.primaryButton} onPress={() => { setDraft(name); setEditing(true); }}>
            <Text style={styles.primaryText}>EDIT DISPLAY NAME</Text>
          </Pressable>
        )}
        {saved && <Text style={styles.saved}>Display name saved on this device.</Text>}
      </View>
      <Text style={styles.sectionTitle}>APP STATUS</Text>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Version</Text><Text style={styles.infoValue}>0.1.0 · Early preview</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Collection</Text><Text style={styles.infoValue}>Stored on this device</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Account sync</Text><Text style={styles.infoValue}>Not connected</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Marketplace</Text><Text style={styles.infoValue}>Preview only</Text></View>
      <Text style={styles.footer}>Your collection and display name stay on this device in this prototype. Sign-in and cloud sync are planned for a later build.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 22, paddingTop: 54 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 7 },
  profileCard: { marginTop: 24, padding: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, alignItems: "center" },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.gold, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.gold, fontSize: 30, fontWeight: "900" },
  name: { color: colors.text, fontSize: 20, fontWeight: "900", marginTop: 13 },
  member: { color: colors.muted, fontSize: 8, letterSpacing: 1.3, fontWeight: "800", marginTop: 6, marginBottom: 18 },
  input: { width: "100%", borderWidth: 1, borderColor: colors.border, borderRadius: 9, padding: 12, color: colors.text, backgroundColor: colors.background, fontSize: 13 },
  actions: { flexDirection: "row", gap: 9, width: "100%", marginTop: 10 },
  primaryButton: { backgroundColor: colors.gold, borderRadius: 10, padding: 13, alignItems: "center", width: "100%" },
  primaryText: { color: colors.background, fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 13, alignItems: "center" },
  secondaryText: { color: colors.champagne, fontSize: 10, fontWeight: "800" },
  saved: { color: colors.success, fontSize: 10, marginTop: 12 },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 1.6, fontWeight: "900", marginTop: 28, marginBottom: 10 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { color: colors.muted, fontSize: 11 },
  infoValue: { color: colors.text, fontSize: 11, fontWeight: "700" },
  footer: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 20, textAlign: "center" },
});
