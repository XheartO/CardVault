import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme/tokens";

export default function ProfileScreen() {
  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>ACCOUNT & PREFERENCES</Text>
      <Text style={styles.title}>Profile</Text>
      <Text style={styles.body}>Authentication, collector profile, privacy controls and account settings will be wired to Supabase Auth here.</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 22, paddingTop: 70 },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 8 },
  body: { color: colors.muted, lineHeight: 22, marginTop: 14 },
});
