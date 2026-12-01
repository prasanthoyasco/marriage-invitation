import { weddingConfig } from '../config/wedding';

export type AttendanceStatus = 'Joyfully Attending' | 'Regretfully Declining';

export interface RSVPFormData {
  familyName: string; // Eg. Ramu and Family
  whatsapp: string;
  attendance: AttendanceStatus;
  guestCount: string; // Eg. "3"
  notes?: string;
}

export interface RSVPResponse {
  success: boolean;
  message: string;
  whatsappDirectUrl?: string;
}

function getCoupleDisplayNames() {
  const { groom, bride } = weddingConfig.couple;
  const cleanInitial = (name: string) => name.replace(/\s+[A-Za-z]\.?$/, '').trim();

  const groomEn = cleanInitial(groom.name);
  const brideEn = cleanInitial(bride.name);
  const groomTa = cleanInitial(groom.nameTransliteration || 'மதுபிரசாத்');
  const brideTa = cleanInitial(bride.nameTransliteration || 'பிரியதர்ஷினி');

  return { groomEn, brideEn, groomTa, brideTa };
}

/**
 * Creates a formatted, pre-filled WhatsApp RSVP message URL
 */
export function createWhatsAppRsvpUrl(targetPhone: string, data: RSVPFormData): string {
  const cleanTarget = targetPhone.replace(/[^0-9]/g, '');
  const { groomEn, brideEn, groomTa, brideTa } = getCoupleDisplayNames();
  const weddingDate = weddingConfig.dates.displayWeddingDate;
  const venue = weddingConfig.venues[0]?.address || weddingConfig.venues[0]?.name || '';

  const isAttending = data.attendance === 'Joyfully Attending';
  const count = data.guestCount || '1';
  const guestLabel = count === '1' ? '1 Person (1 நபர்)' : `${count} People (${count} நபர்கள்)`;
  const familyName = data.familyName.trim() || 'Family';
  const phone = data.whatsapp.trim();
  const notes = data.notes?.trim();

  const lines: string[] = [
    `✨ *WEDDING RSVP CONFIRMATION* ✨`,
    `_திருமண வருகை உறுதி_`,
    `━━━━━━━━━━━━━━━━━━━`,
    ``,
    `💍 *${groomEn} & ${brideEn}*`,
    `_${groomTa} ❤️ ${brideTa}_`,
    `📅 ${weddingDate}`,
  ];

  if (venue) {
    lines.push(`📍 ${venue}`);
  }

  lines.push(
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `*Guest Details:*`,
    `👤 *Family / Guest:* ${familyName}`
  );

  if (phone && phone !== '-') {
    lines.push(`📱 *WhatsApp:* ${phone}`);
  }

  if (isAttending) {
    lines.push(
      `✅ *Status:* Joyfully Attending`,
      `   _(மகிழ்ச்சியுடன் கலந்து கொள்கிறோம்)_`,
      `👥 *Guests:* ${guestLabel}`
    );
  } else {
    lines.push(
      `💐 *Status:* Regretfully Declining`,
      `   _(வாழ்த்துகளுடன் கலந்து கொள்ள இயலாமைக்கு வருந்துகிறோம்)_`
    );
  }

  if (notes) {
    lines.push(`💌 *Wishes:* _${notes}_`);
  }

  lines.push(
    `━━━━━━━━━━━━━━━━━━━`,
    ``,
    `🌸 Wishing *${groomEn} & ${brideEn}* a lifetime of love, joy, and togetherness!`,
    `_${groomTa} & ${brideTa} திருமண விழாவிற்கு எங்கள் மனமார்ந்த நல்வாழ்த்துகள்!_ 💐✨`
  );

  const message = lines.join('\n');

  return `https://wa.me/${cleanTarget}?text=${encodeURIComponent(message)}`;
}

export function validateRSVP(data: RSVPFormData): string | null {
  if (!data.familyName || data.familyName.trim().length < 2) {
    return "தயவுசெய்து உங்கள் குடும்பப் பெயரை உள்ளிடவும் (Please enter family name).";
  }

  const cleanPhone = data.whatsapp.replace(/[^0-9+]/g, '');
  if (cleanPhone.length < 8) {
    return "தயவுசெய்து சரியான வாட்ஸ்அப் எண்ணை உள்ளிடவும் (Please enter valid WhatsApp number).";
  }

  return null;
}

export async function submitRSVP(data: RSVPFormData, targetWhatsApp?: string): Promise<RSVPResponse> {
  // 1. Validation in Tamil/English
  const validationError = validateRSVP(data);
  if (validationError) {
    throw new Error(validationError);
  }

  const payload = {
    familyName: data.familyName.trim(),
    whatsapp: data.whatsapp.trim(),
    attendance: data.attendance,
    guestCount: data.attendance === 'Joyfully Attending' ? (data.guestCount || '1') : '0',
    notes: data.notes?.trim() || ''
  };

  // Prefix values starting with =, +, -, or @ with an apostrophe so Google Sheets
  // stores them as plain text instead of trying to evaluate them as formulas (e.g. "+91 ..." -> #ERROR!)
  const escapeForSheet = (value: string) =>
    /^[=+\-@]/.test(value) ? `'${value}` : value;

  const sheetsPayload = {
    familyName: escapeForSheet(payload.familyName),
    whatsapp: escapeForSheet(payload.whatsapp),
    attendance: payload.attendance,
    guestCount: payload.guestCount,
    notes: escapeForSheet(payload.notes)
  };

  // 2. Submit to Google Sheets Web App (if configured)
  const sheetsUrl = weddingConfig.rsvp.googleSheetsUrl;
  if (sheetsUrl) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(sheetsUrl, {
        method: 'POST',
        headers: {
          // text/plain avoids CORS preflight OPTIONS while still sending JSON to Apps Script
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(sheetsPayload),
        redirect: 'follow',
        keepalive: true,
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      let result: { success?: boolean; error?: string } | null = null;
      try {
        result = await response.json();
      } catch {
        // Ignore non-JSON body if Apps Script returned an HTML/text response on 200 OK
      }

      if (result && result.success === false) {
        throw new Error(result.error || 'Sheet write failed');
      }
    } catch (err) {
      console.error("Google Sheets RSVP submission failed:", err);
      throw new Error(
        "பதிவு செய்ய முடியவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது கீழேயுள்ள WhatsApp மூலம் அனுப்பவும். (Could not save RSVP. Please try again or send via WhatsApp below.)"
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
  } else {
    // Fallback simulated delay if no webhook URL is configured
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  // 3. Store locally in browser storage as backup
  try {
    const existingRaw = localStorage.getItem('wedding_rsvps');
    const existing = existingRaw ? JSON.parse(existingRaw) : [];
    existing.push({
      ...payload,
      submittedAt: new Date().toISOString()
    });
    localStorage.setItem('wedding_rsvps', JSON.stringify(existing));
  } catch (e) {
    console.warn("Could not save RSVP to localStorage:", e);
  }

  const whatsappDirectUrl = targetWhatsApp ? createWhatsAppRsvpUrl(targetWhatsApp, data) : undefined;

  return {
    success: true,
    whatsappDirectUrl,
    message: data.attendance === 'Joyfully Attending'
      ? `மிக்க நன்றி, ${payload.familyName}! உங்கள் வருகையை ஆவலுடன் எதிர்நோக்குகிறோம்! (Thank you, we eagerly await your joyful presence!)`
      : `தங்கள் நல்வாழ்த்துகளுக்கு மனமார்ந்த நன்றி, ${payload.familyName}! (Thank you for your warm wishes and blessings!)`
  };
}
