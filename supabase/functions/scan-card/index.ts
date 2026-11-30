import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function cleanText(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, 160) : "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const inferenceUrl = Deno.env.get("CARDVAULT_INFERENCE_URL");
  const inferenceSecret = Deno.env.get("CARDVAULT_INFERENCE_SECRET");
  if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration incomplete" }, 500);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign-in required" }, 401);

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
  const userId = authData.user.id;

  let sessionId = "";
  try {
    const body = await req.json();
    sessionId = typeof body.session_id === "string" ? body.session_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return json({ error: "A valid session_id is required" }, 400);
    }
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: session, error: sessionError } = await admin
    .from("scan_sessions")
    .select("id,user_id,status")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (sessionError) return json({ error: "Could not load scan session" }, 500);
  if (!session) return json({ error: "Scan session not found" }, 404);
  if (session.status !== "pending" && session.status !== "failed") {
    return json({ error: "Scan session is not awaiting processing", status: session.status }, 409);
  }

  const { data: images, error: imageRowsError } = await admin
    .from("scan_images")
    .select("id,side,storage_path")
    .eq("session_id", sessionId)
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (imageRowsError) return json({ error: "Could not load scan images" }, 500);
  const front = (images ?? []).find((item) => item.side === "front");
  if (!front?.storage_path) return json({ error: "Upload a front image before scanning" }, 400);

  if (!inferenceUrl || !inferenceSecret) {
    return json({
      error: "Recognition service is not connected yet",
      required_secrets: ["CARDVAULT_INFERENCE_URL", "CARDVAULT_INFERENCE_SECRET"],
      expected_contract: {
        request: "POST JSON { image_base64, content_type, model } with Authorization: Bearer <secret>",
        response: "{ embedding: number[768], ocr?: { text?, card_number?, subject_name?, set_name?, year? } }",
      },
    }, 503);
  }

  if (!inferenceUrl.startsWith("https://")) {
    return json({ error: "Recognition service URL must use HTTPS" }, 500);
  }

  try {
    const { data: claimedSession, error: claimError } = await admin
      .from("scan_sessions")
      .update({ status: "processing", processing_error: null })
      .eq("id", sessionId)
      .eq("user_id", userId)
      .in("status", ["pending", "failed"])
      .select("id")
      .maybeSingle();

    if (claimError) throw new Error("Could not claim scan session");
    if (!claimedSession) return json({ error: "Scan session is already being processed" }, 409);

    const { data: imageBlob, error: downloadError } = await admin.storage
      .from("card-scans")
      .download(front.storage_path);
    if (downloadError || !imageBlob) throw new Error("Could not retrieve uploaded scan image");

    if (imageBlob.size > 10 * 1024 * 1024) throw new Error("Image exceeds the 10 MB scan limit");
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    const contentType = (imageBlob.type || "").toLowerCase().split(";")[0].trim();
    if (!allowedTypes.has(contentType)) throw new Error("Unsupported image type. Use JPEG, PNG, or WebP.");

    const bytes = new Uint8Array(await imageBlob.arrayBuffer());
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isWebp = bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
    if (!(contentType === "image/jpeg" && isJpeg) &&
        !(contentType === "image/png" && isPng) &&
        !(contentType === "image/webp" && isWebp)) {
      throw new Error("Image content does not match its declared file type");
    }

    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const imageBase64 = btoa(binary);

    const inferResponse = await fetch(inferenceUrl, {
      method: "POST",
      headers: { "Authorization": `Bearer ${inferenceSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        image_base64: imageBase64,
        content_type: contentType,
        model: "open_clip:ViT-B-16-SigLIP/webli",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(55000),
    });
    if (!inferResponse.ok) {
      const detail = (await inferResponse.text()).slice(0, 500);
      throw new Error(`Recognition service returned ${inferResponse.status}: ${detail}`);
    }

    const inference = await inferResponse.json();
    const embedding = inference?.embedding;
    if (!Array.isArray(embedding) || embedding.length !== 768 || embedding.some((n: unknown) => typeof n !== "number" || !Number.isFinite(n))) {
      throw new Error("Recognition service must return a finite 768-value embedding");
    }

    const ocr = inference?.ocr && typeof inference.ocr === "object" ? inference.ocr : {};
    const ocrText = cleanText(ocr.text);
    const ocrFields = {
      card_number: cleanText(ocr.card_number),
      subject_name: cleanText(ocr.subject_name),
      set_name: cleanText(ocr.set_name),
      year: cleanText(ocr.year),
    };

    const { data: matches, error: matchError } = await admin.rpc("match_cards", {
      p_embedding: `[${embedding.join(",")}]`,
      p_set_ids: null,
    });
    if (matchError) throw new Error(`Vector matching failed: ${matchError.message}`);

    const matchRows = Array.isArray(matches) ? matches.slice(0, 3) : [];
    const ids = matchRows.map((m: any) => m.card_id).filter((id: unknown) => typeof id === "string");
    const { data: cardRows, error: cardsError } = ids.length
      ? await admin.from("cards").select("id,card_number,subject_name,set_name,year,manufacturer,name").in("id", ids)
      : { data: [], error: null };
    if (cardsError) throw new Error("Could not load candidate card details");

    const cardsById = new Map((cardRows ?? []).map((c: any) => [c.id, c]));
    const candidates = matchRows.map((m: any) => {
      const card: any = cardsById.get(m.card_id) ?? {};
      const checks = [
        [ocrFields.card_number, cleanText(card.card_number), 0.55],
        [ocrFields.subject_name, cleanText(card.subject_name), 0.30],
        [ocrFields.set_name, cleanText(card.set_name), 0.15],
      ].filter(([a, b]) => a && b);
      const normalized = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
      let ocrScore = 0;
      let ocrWeight = 0;
      for (const [a, b, weight] of checks as [string, string, number][]) {
        ocrWeight += weight;
        ocrScore += (normalized(a) === normalized(b) ? 1 : (normalized(b).includes(normalized(a)) || normalized(a).includes(normalized(b)) ? 0.65 : 0)) * weight;
      }
      const ocrAgreement = ocrWeight ? ocrScore / ocrWeight : null;
      const imageScore = Number(m.similarity) || 0;
      const combined = ocrAgreement === null ? imageScore : imageScore * 0.78 + ocrAgreement * 0.22;
      return {
        card_id: m.card_id,
        card_number: card.card_number ?? m.card_number ?? null,
        subject_name: card.subject_name ?? m.subject_name ?? null,
        set_name: card.set_name ?? null,
        year: card.year ?? null,
        manufacturer: card.manufacturer ?? null,
        image_similarity: imageScore,
        ocr_agreement: ocrAgreement,
        confidence: combined,
      };
    }).sort((a: any, b: any) => b.confidence - a.confidence);

    const top = candidates[0] ?? null;
    const second = candidates[1] ?? null;
    const margin = top && second ? top.confidence - second.confidence : null;
    const safeToAutoIdentify = !!top && top.confidence >= 0.86 && (margin === null || margin >= 0.035);
    const { error: updateError } = await admin.from("scan_sessions").update({
      status: "done",
      identified_card_id: safeToAutoIdentify ? top.card_id : null,
      confidence: top ? Number(top.confidence.toFixed(4)) : null,
      candidates,
      ocr_text: ocrText || null,
      ocr_fields: ocrFields,
      ocr_verified: false,
      match_margin: margin === null ? null : Number(margin.toFixed(4)),
      model_version: "open_clip:ViT-B-16-SigLIP/webli",
      processing_error: null,
      completed_at: new Date().toISOString(),
    }).eq("id", sessionId).eq("user_id", userId);
    if (updateError) throw new Error("Could not save scan results");

    return json({
      session_id: sessionId,
      status: "done",
      identified: safeToAutoIdentify,
      needs_user_confirmation: !safeToAutoIdentify,
      top_candidate: top,
      candidates,
      ocr: { text: ocrText, ...ocrFields },
      confidence: top?.confidence ?? null,
      margin,
      note: "Visual identification only. This does not authenticate the physical card or certify its condition.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown scan processing error";
    await admin.from("scan_sessions").update({
      status: "failed",
      processing_error: message.slice(0, 500),
    }).eq("id", sessionId).eq("user_id", userId);
    return json({ error: message }, 502);
  }
});
