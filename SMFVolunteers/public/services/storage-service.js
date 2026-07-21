// ============================================================
// Storage Service
// Uploads the volunteer's "mission complete" verification photo.
//
// Order of attempts:
//   1. Cloudinary (unsigned upload) — PRIMARY. Configure in
//      firebase/firebase-config.js -> cloudinaryConfig.
//   2. Supabase Storage — secondary fallback, same pattern the
//      foundation's admin panel uses for event/tutorial/quiz images.
//   3. Compressed inline data: URL stored straight in the Realtime
//      Database — last-resort fallback (flaky connection, neither
//      provider configured yet, etc.) so the mission flow always has
//      something to finish with.
//
// Whichever path succeeds, the returned `url` is always what gets
// persisted by mission-flow.js (via completeGroupMission -> photoUrl),
// so the photo's URL is never lost even when a fallback kicks in.
// ============================================================
import { supabaseConfig, cloudinaryConfig } from "../firebase/firebase-config.js";

const BUCKET = "mission-photos";
let supabaseClientPromise = null;

function isCloudinaryConfigured() {
  return (
    !!cloudinaryConfig?.cloudName &&
    !!cloudinaryConfig?.uploadPreset &&
    !cloudinaryConfig.cloudName.startsWith("YOUR_") &&
    !cloudinaryConfig.uploadPreset.startsWith("YOUR_")
  );
}

function isSupabaseConfigured() {
  return (
    !!supabaseConfig?.url &&
    !!supabaseConfig?.anonKey &&
    !supabaseConfig.url.startsWith("YOUR_") &&
    !supabaseConfig.anonKey.startsWith("YOUR_")
  );
}

async function getSupabaseClient() {
  if (!supabaseClientPromise) {
    supabaseClientPromise = import("https://esm.sh/@supabase/supabase-js@2").then(({ createClient }) =>
      createClient(supabaseConfig.url, supabaseConfig.anonKey)
    );
  }
  return supabaseClientPromise;
}

/**
 * Upload one mission-completion (verification) photo for a user+group.
 * Tries Cloudinary first, then Supabase Storage, then falls back to a
 * compressed inline data URL — always resolving to the same shape so
 * the caller can persist `url` regardless of which path was used.
 * @param {string} uid
 * @param {string} groupId
 * @param {File|Blob} file
 * @returns {Promise<{url: string, isFallback: boolean, provider: "cloudinary"|"supabase"|"inline"}>}
 */
export async function uploadMissionPhoto(uid, groupId, file) {
  if (isCloudinaryConfigured()) {
    try {
      const url = await uploadToCloudinary(uid, groupId, file);
      return { url, isFallback: false, provider: "cloudinary" };
    } catch (err) {
      console.warn("Cloudinary upload failed, trying next fallback:", err);
    }
  }

  if (isSupabaseConfigured()) {
    try {
      const supabase = await getSupabaseClient();
      const ext = (file.type && file.type.split("/")[1]) || "jpg";
      const path = `missions/${groupId}/${uid}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
        contentType: file.type || "image/jpeg",
        upsert: true,
      });
      if (error) throw error;
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      return { url: data.publicUrl, isFallback: false, provider: "supabase" };
    } catch (err) {
      console.warn("Supabase upload failed, falling back to inline photo:", err);
    }
  }

  const dataUrl = await compressToDataUrl(file);
  return { url: dataUrl, isFallback: true, provider: "inline" };
}

/** Upload straight to Cloudinary using an unsigned upload preset. */
async function uploadToCloudinary(uid, groupId, file) {
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", cloudinaryConfig.uploadPreset);
  form.append("public_id", `missions/${groupId}/${uid}-${Date.now()}`);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryConfig.cloudName}/image/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Cloudinary upload failed (${res.status}): ${errText}`);
  }
  const data = await res.json();
  if (!data.secure_url) throw new Error("Cloudinary response missing secure_url");
  return data.secure_url; // this is the url we keep/persist
}

/** Downscale + JPEG-compress a photo so it's small enough to store inline. */
function compressToDataUrl(file, maxDimension = 720, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(objectUrl);
      reject(e);
    };
    img.src = objectUrl;
  });
}
