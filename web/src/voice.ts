import type { Lang } from './i18n';

export type VoiceKey = 'green' | 'yellow' | 'red' | 'refused';

/** Exact Hindi lines from the build spec (sections 11), used for the speech fallback. */
export const VOICE_TEXT: Record<Lang, Record<VoiceKey, string>> = {
  hi: {
    green: 'अभी साँस तेज़ नहीं है। कुछ बदले तो फिर गिनें।',
    yellow: 'साँस थोड़ी तेज़ है। बच्चे को शांत करें और पाँच मिनट बाद फिर गिनें।',
    red: 'साँस तेज़ है। अभी स्वास्थ्य केंद्र जाएँ। आशा दीदी को ख़बर भेजी जा रही है।',
    refused: 'मैं ठीक से गिन नहीं पाई। फ़ोन को टिकाकर रखें और फिर कोशिश करें।',
  },
  en: {
    green: 'Breathing is not fast right now. Count again if anything changes.',
    yellow: 'Breathing is a little fast. Calm the baby and count again in five minutes.',
    red: 'Breathing is fast. Go to the health centre now. ASHA didi is being told.',
    refused: 'I could not count clearly. Prop the phone and try again.',
  },
};

let currentAudio: HTMLAudioElement | null = null;

function audioUrl(lang: Lang, key: VoiceKey): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}audio/${lang}-${key}.mp3`.replace(/\/{2,}/g, '/');
}

/** Call inside a user gesture so the result voice line can autoplay later. */
export function unlockAudio(): void {
  try {
    if (typeof Audio === 'undefined') return;
    const a = new Audio(audioUrl('hi', 'green'));
    a.muted = true;
    a.volume = 0;
    const p = a.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        a.pause();
        a.currentTime = 0;
      }).catch(() => undefined);
    }
    if (typeof speechSynthesis !== 'undefined') {
      try {
        speechSynthesis.getVoices();
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}

export function stopVoice(): void {
  try {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

function speakFallback(lang: Lang, key: VoiceKey): void {
  try {
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(VOICE_TEXT[lang][key]);
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    u.rate = 0.92;
    speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}

/**
 * Play the cached voice clip (generated at build time), falling back to the
 * device's speech synthesiser when an audio file cannot be played.
 */
export function playVoice(key: VoiceKey, lang: Lang): void {
  stopVoice();
  try {
    if (typeof Audio === 'undefined') {
      speakFallback(lang, key);
      return;
    }
    const a = new Audio(audioUrl(lang, key));
    currentAudio = a;
    const p = a.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => speakFallback(lang, key));
    }
  } catch {
    speakFallback(lang, key);
  }
}
