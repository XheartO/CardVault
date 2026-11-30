import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { CameraView, useCameraPermissions, type CameraCapturedPicture } from "expo-camera";
import { colors } from "@/theme/tokens";

type CardSide = "front" | "back";

export default function ScanScreen() {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [side, setSide] = useState<CardSide>("front");
  const [photo, setPhoto] = useState<CameraCapturedPicture | null>(null);
  const [frontPhoto, setFrontPhoto] = useState<CameraCapturedPicture | null>(null);
  const [backPhoto, setBackPhoto] = useState<CameraCapturedPicture | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  async function capture() {
    if (!cameraRef.current || capturing || !cameraReady) return;
    setCapturing(true);
    try {
      const result = await cameraRef.current.takePictureAsync({
        quality: 0.92,
        exif: false,
        skipProcessing: false,
      });
      if (result) setPhoto(result);
    } finally {
      setCapturing(false);
    }
  }

  function continueToOtherSide() {
    if (photo) setFrontPhoto(photo);
    setPhoto(null);
    setCameraReady(false);
    setSide("back");
  }

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.gold} />
        <Text style={styles.helper}>Preparing camera access…</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.screen}>
        <Text style={styles.kicker}>CARD IDENTIFICATION</Text>
        <Text style={styles.title}>Let’s scan a card.</Text>
        <View style={styles.permissionCard}>
          <Text style={styles.permissionTitle}>Camera access needed</Text>
          <Text style={styles.helper}>CardVault uses your camera to capture the front and back of a trading card. Photos stay on this device until you choose to submit a scan.</Text>
          <Pressable style={styles.primaryButton} onPress={requestPermission}>
            <Text style={styles.primaryButtonText}>ENABLE CAMERA</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Text style={styles.kicker}>CARD IDENTIFICATION</Text>
      <Text style={styles.title}>Card Scanner</Text>
      <Text style={styles.subtitle}>Place one card inside the frame. Avoid glare and keep all four edges visible.</Text>

      {reviewing ? (
        <View style={styles.reviewCard}>
          <Text style={styles.permissionTitle}>Both sides captured</Text>
          <View style={styles.reviewRow}>
            {frontPhoto && <Image source={{ uri: frontPhoto.uri }} style={styles.reviewImage} resizeMode="contain" />}
            {backPhoto && <Image source={{ uri: backPhoto.uri }} style={styles.reviewImage} resizeMode="contain" />}
          </View>
          <Text style={styles.helper}>Your front and back photos are ready. Secure upload and card matching are the next integration step.</Text>
          <Pressable style={styles.secondaryButton} onPress={() => { setReviewing(false); setSide("front"); setPhoto(null); setFrontPhoto(null); setBackPhoto(null); }}>
            <Text style={styles.secondaryButtonText}>START ANOTHER SCAN</Text>
          </Pressable>
        </View>
      ) : <>
      <View style={styles.cameraShell}>
        {photo ? (
          <Image source={{ uri: photo.uri }} style={styles.preview} resizeMode="contain" />
        ) : (
          <CameraView
            ref={cameraRef}
            style={styles.camera}
            facing="back"
            mode="picture"
            onCameraReady={() => setCameraReady(true)}
          />
        )}
        {!photo && <View pointerEvents="none" style={styles.guideFrame} />}
        {!photo && !cameraReady && (
          <View style={styles.cameraLoading}>
            <ActivityIndicator color={colors.gold} />
            <Text style={styles.helper}>Starting camera…</Text>
          </View>
        )}
      </View>

      <View style={styles.sideRow}>
        <View style={[styles.sidePill, side === "front" && styles.sidePillActive]}>
          <Text style={[styles.sideText, side === "front" && styles.sideTextActive]}>01  FRONT</Text>
        </View>
        <View style={[styles.sidePill, side === "back" && styles.sidePillActive]}>
          <Text style={[styles.sideText, side === "back" && styles.sideTextActive]}>02  BACK</Text>
        </View>
      </View>

      {photo ? (
        <View style={styles.actions}>
          <Pressable style={styles.secondaryButton} onPress={() => { setPhoto(null); setCameraReady(false); }}>
            <Text style={styles.secondaryButtonText}>RETAKE</Text>
          </Pressable>
          {side === "front" ? (
            <Pressable style={styles.primaryButton} onPress={continueToOtherSide}>
              <Text style={styles.primaryButtonText}>CAPTURE BACK</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.primaryButton} onPress={() => { if (photo) setBackPhoto(photo); setReviewing(true); }}>
              <Text style={styles.primaryButtonText}>FINISH CAPTURE</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Pressable
          style={[styles.shutter, (!cameraReady || capturing) && styles.disabled]}
          onPress={capture}
          disabled={!cameraReady || capturing}
        >
          {capturing ? <ActivityIndicator color={colors.background} /> : <View style={styles.shutterInner} />}
        </Pressable>
      )}

      </>}
      <Text style={styles.disclaimer}>
        Capture is live. Card matching and upload will activate when your secure scan service is connected. Identification is not authentication or grading.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 20, paddingTop: 54 },
  center: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 2, fontWeight: "800" },
  title: { color: colors.text, fontSize: 30, fontWeight: "800", marginTop: 7 },
  subtitle: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 9, marginBottom: 17 },
  cameraShell: { height: 340, overflow: "hidden", borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: "#000", justifyContent: "center" },
  camera: { flex: 1 },
  preview: { width: "100%", height: "100%" },
  guideFrame: { position: "absolute", left: "12%", right: "12%", top: "13%", bottom: "13%", borderWidth: 2, borderColor: colors.gold, borderRadius: 12, backgroundColor: "transparent" },
  cameraLoading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: "#00000088" },
  sideRow: { flexDirection: "row", gap: 10, justifyContent: "center", marginTop: 18 },
  sidePill: { borderWidth: 1, borderColor: colors.border, borderRadius: 30, paddingHorizontal: 18, paddingVertical: 9 },
  sidePillActive: { borderColor: colors.gold, backgroundColor: "#C8A96B18" },
  sideText: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  sideTextActive: { color: colors.champagne },
  shutter: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, borderWidth: 3, borderColor: colors.gold, alignItems: "center", justifyContent: "center", marginTop: 20 },
  shutterInner: { width: 54, height: 54, borderRadius: 27, backgroundColor: colors.champagne },
  disabled: { opacity: 0.45 },
  actions: { flexDirection: "row", gap: 10, marginTop: 20 },
  primaryButton: { flex: 1, backgroundColor: colors.gold, borderRadius: 12, padding: 16, alignItems: "center", justifyContent: "center" },
  primaryButtonText: { color: colors.background, fontWeight: "900", fontSize: 11, letterSpacing: 1 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 16, alignItems: "center", justifyContent: "center" },
  secondaryButtonText: { color: colors.champagne, fontWeight: "800", fontSize: 11, letterSpacing: 1 },
  disclaimer: { color: colors.muted, fontSize: 10, lineHeight: 16, textAlign: "center", marginTop: 18 },
  reviewCard: { marginTop: 18, padding: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, gap: 14 },
  reviewRow: { flexDirection: "row", gap: 10 },
  reviewImage: { flex: 1, height: 210, backgroundColor: "#000", borderRadius: 10 },
  permissionCard: { marginTop: 28, padding: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, gap: 16 },
  permissionTitle: { color: colors.champagne, fontSize: 17, fontWeight: "800" },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 19, textAlign: "center" },
});
