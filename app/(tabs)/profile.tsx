import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { colors } from "@/theme/tokens";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const PROFILE_NAME_KEY = "cardvault.profile.name.v1";

export default function ProfileScreen() {
  const [name, setName] = useState("Collector");
  const [draft, setDraft] = useState("Collector");
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    AsyncStorage.getItem(PROFILE_NAME_KEY).then((value) => {
      if (value) { setName(value); setDraft(value); }
    }).catch(() => undefined);

    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthMessage(nextSession ? "You're signed in. Your catalog-backed collection can sync." : "");
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function saveProfile() {
    const next = draft.trim() || "Collector";
    await AsyncStorage.setItem(PROFILE_NAME_KEY, next);
    setName(next);
    setDraft(next);
    setEditing(false);
    setSaved(true);
  }

  async function submitAuth() {
    if (!supabase) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setAuthError("Enter your email and password.");
      return;
    }
    if (password.length < 8) {
      setAuthError("Use a password with at least 8 characters.");
      return;
    }
    setAuthBusy(true);
    setAuthError("");
    setAuthMessage("");
    try {
      const result = authMode === "signup"
        ? await supabase.auth.signUp({ email: cleanEmail, password })
        : await supabase.auth.signInWithPassword({ email: cleanEmail, password });
      if (result.error) {
        setAuthError(result.error.message);
      } else if (authMode === "signup" && !result.data.session) {
        setAuthMessage("Account created. Check your email to confirm your address, then sign in.");
        setPassword("");
      } else {
        setSession(result.data.session);
        setAuthMessage("You're signed in.");
        setPassword("");
      }
    } catch {
      setAuthError("Could not reach CardVault. Check your connection and try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setAuthBusy(true);
    const { error } = await supabase.auth.signOut();
    setAuthBusy(false);
    if (error) setAuthError(error.message);
    else {
      setSession(null);
      setAuthMessage("Signed out.");
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.kicker}>ACCOUNT & PREFERENCES</Text>
      <Text style={styles.title}>Profile</Text>

      <View style={styles.profileCard}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{name.trim().charAt(0).toUpperCase() || "C"}</Text></View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.member}>{session ? "CARDVAULT MEMBER" : "CARDVAULT COLLECTOR · LOCAL PREVIEW"}</Text>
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

      <Text style={styles.sectionTitle}>CARDVAULT ACCOUNT</Text>
      <View style={styles.authCard}>
        {!isSupabaseConfigured ? (
          <Text style={styles.helper}>Account service is not configured in this build. Add the public Supabase URL and publishable/anon key to the app environment before enabling sign-in.</Text>
        ) : session ? (
          <>
            <Text style={styles.authHeading}>SIGNED IN</Text>
            <Text style={styles.accountEmail}>{session.user.email ?? "CardVault member"}</Text>
            <Text style={styles.helper}>Your account is connected. Catalog-backed collection entries can sync across devices.</Text>
            <Pressable style={styles.primaryButton} onPress={signOut} disabled={authBusy}>
              <Text style={styles.primaryText}>{authBusy ? "PLEASE WAIT…" : "SIGN OUT"}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={styles.authHeading}>{authMode === "signin" ? "WELCOME BACK" : "CREATE YOUR ACCOUNT"}</Text>
            <View style={styles.modeRow}>
              <Pressable style={[styles.modeButton, authMode === "signin" && styles.modeActive]} onPress={() => { setAuthMode("signin"); setAuthError(""); setAuthMessage(""); }}>
                <Text style={[styles.modeText, authMode === "signin" && styles.modeTextActive]}>SIGN IN</Text>
              </Pressable>
              <Pressable style={[styles.modeButton, authMode === "signup" && styles.modeActive]} onPress={() => { setAuthMode("signup"); setAuthError(""); setAuthMessage(""); }}>
                <Text style={[styles.modeText, authMode === "signup" && styles.modeTextActive]}>CREATE ACCOUNT</Text>
              </Pressable>
            </View>
            <Text style={styles.fieldLabel}>EMAIL</Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={styles.input} />
            <Text style={styles.fieldLabel}>PASSWORD</Text>
            <TextInput value={password} onChangeText={setPassword} placeholder="At least 8 characters" placeholderTextColor={colors.muted} secureTextEntry autoCapitalize="none" autoComplete={authMode === "signup" ? "new-password" : "current-password"} style={styles.input} />
            {!!authError && <Text style={styles.error}>{authError}</Text>}
            {!!authMessage && <Text style={styles.saved}>{authMessage}</Text>}
            <Pressable style={styles.primaryButton} onPress={submitAuth} disabled={authBusy}>
              <Text style={styles.primaryText}>{authBusy ? "PLEASE WAIT…" : authMode === "signin" ? "SIGN IN" : "CREATE ACCOUNT"}</Text>
            </Pressable>
            <Text style={styles.helper}>Your password is sent directly to Supabase Auth. CardVault never stores it in the app's local collection.</Text>
          </>
        )}
        {!!authError && session && <Text style={styles.error}>{authError}</Text>}
        {!!authMessage && session && <Text style={styles.saved}>{authMessage}</Text>}
      </View>

      <Text style={styles.sectionTitle}>APP STATUS</Text>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Version</Text><Text style={styles.infoValue}>0.1.0 · Early preview</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Collection</Text><Text style={styles.infoValue}>{session ? "Cloud + local entries" : "Stored on this device"}</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Account sync</Text><Text style={styles.infoValue}>{session ? "Connected" : "Not signed in"}</Text></View>
      <View style={styles.infoRow}><Text style={styles.infoLabel}>Marketplace</Text><Text style={styles.infoValue}>Preview only</Text></View>
      <Text style={styles.footer}>Catalog-matched cards can sync to your account. Freeform entries remain on this device until they are matched to a CardVault catalog card.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 22, paddingTop: 54, paddingBottom: 42 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 7 },
  profileCard: { marginTop: 24, padding: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, alignItems: "center" },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.gold, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.gold, fontSize: 30, fontWeight: "900" },
  name: { color: colors.text, fontSize: 20, fontWeight: "900", marginTop: 13 },
  member: { color: colors.muted, fontSize: 8, letterSpacing: 1.3, fontWeight: "800", marginTop: 6, marginBottom: 18 },
  authCard: { marginTop: 8, padding: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 15, gap: 11 },
  authHeading: { color: colors.champagne, fontSize: 12, fontWeight: "900", letterSpacing: 1.4 },
  accountEmail: { color: colors.text, fontSize: 13, fontWeight: "700" },
  modeRow: { flexDirection: "row", gap: 8 },
  modeButton: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 9, padding: 11, alignItems: "center" },
  modeActive: { borderColor: colors.gold, backgroundColor: "#C8A96B18" },
  modeText: { color: colors.muted, fontSize: 9, fontWeight: "800" },
  modeTextActive: { color: colors.champagne },
  fieldLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginTop: 3 },
  input: { width: "100%", borderWidth: 1, borderColor: colors.border, borderRadius: 9, padding: 12, color: colors.text, backgroundColor: colors.background, fontSize: 13 },
  actions: { flexDirection: "row", gap: 9, width: "100%", marginTop: 10 },
  primaryButton: { backgroundColor: colors.gold, borderRadius: 10, padding: 13, alignItems: "center", width: "100%" },
  primaryText: { color: colors.background, fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 13, alignItems: "center" },
  secondaryText: { color: colors.champagne, fontSize: 10, fontWeight: "800" },
  saved: { color: colors.success, fontSize: 10, lineHeight: 15 },
  error: { color: colors.danger, fontSize: 10, lineHeight: 15 },
  helper: { color: colors.muted, fontSize: 10, lineHeight: 16 },
  sectionTitle: { color: colors.champagne, fontSize: 11, letterSpacing: 1.6, fontWeight: "900", marginTop: 28, marginBottom: 10 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { color: colors.muted, fontSize: 11 },
  infoValue: { color: colors.text, fontSize: 11, fontWeight: "700" },
  footer: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 20, textAlign: "center" },
});
